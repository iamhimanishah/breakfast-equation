import { describe, expect, it } from 'vitest'
import { ACTIONS } from '../figure/actions'
import { actionFor, breakDown, EXAMPLE, STEP_ACTIONS } from './breakdown'

const texts = (text: string, title?: string) => breakDown(text, title).map((s) => s.text)
const words = (s: string) => s.match(/[a-z0-9]+/gi) ?? []

describe('actionFor', () => {
  it('has every action but wave', () => {
    expect([...STEP_ACTIONS]).toEqual(ACTIONS.filter((a) => a !== 'wave'))
  })

  it.each([
    ['chop', ['Chop the onion', 'Cut it up', 'Slice the bread', 'Dice a pepper', 'Halve the lime', 'Mince garlic', 'Peel it']],
    ['mash', ['Mash the beans', 'Smash the potatoes', 'Crush the nuts']],
    ['stir', ['Stir well', 'Mix it up', 'Combine everything', 'Simmer gently', 'Cook for 5 minutes', 'Let it rest']],
    ['pour', ['Pour in the milk', 'Drizzle with oil']],
    ['toast', ['Toast the bread', 'Grill the halloumi']],
    ['spread', ['Spread the butter', 'Smear the paste']],
    ['crack', ['Crack two into a bowl', 'Now the eggs go in']],
    ['whisk', ['Whisk until pale', 'Beat the whites']],
    ['flip', ['Flip the pancake', 'Fold it over', 'Turn once']],
    ['sprinkle', ['Sprinkle the herbs', 'Season well', 'Top with basil', 'Garnish with mint', 'Add the salt']],
    ['serve', ['Serve', 'Plate it up', 'Enjoy while warm']],
  ] as const)('maps %s sentences', (action, sentences) => {
    for (const sentence of sentences) expect([sentence, actionFor(sentence)]).toEqual([sentence, action])
  })

  it('never picks wave', () => {
    expect(actionFor('Wave at the camera')).toBe('stir')
  })
})

describe('breakDown', () => {
  it('gives the prototype steps for the example', () => {
    expect(breakDown(EXAMPLE.text)).toEqual([
      { text: 'Halve the avocado and scoop it out', action: 'chop' },
      { text: 'Mash with salt and lemon', action: 'mash' },
      { text: 'Toast the bread', action: 'toast' },
      { text: 'Spread the avocado on the toast', action: 'spread' },
      { text: 'Add chili flakes and pepper', action: 'sprinkle' },
      { text: 'Serve', action: 'serve' },
    ])
    expect(EXAMPLE.title).toBe('Avocado toast')
    expect(EXAMPLE.ingredients).toHaveLength(6)
    expect(EXAMPLE.ingredients[0]).toEqual({ name: 'ripe avocado', qty: '1', unit: 'whole' })
  })

  it('hands out copies of the example steps', () => {
    breakDown(EXAMPLE.text)[0].text = 'changed'
    expect(EXAMPLE.steps[0].text).toBe('Halve the avocado and scoop it out')
  })

  it('takes only what follows a method heading', () => {
    for (const heading of ['Method', 'Directions:', 'STEPS', 'Instructions']) {
      expect(texts(`Toast\nMy favourite.\n2 slices bread\n${heading}\n1. Toast the bread.\nStep 2: Butter it. Serve.`)).toEqual([
        'Toast the bread',
        'Butter it',
        'Serve',
      ])
    }
  })

  it('takes numbered or bulleted lines, without ingredient rows', () => {
    expect(texts('Eggs\n- 2 eggs\n- 1 tbsp butter\n- Melt the butter\n* Crack the eggs\n• Serve')).toEqual([
      'Eggs',
      'Melt the butter',
      'Crack the eggs',
      'Serve',
    ])
  })

  it('keeps a bare ingredient above a paragraph, since no line is lost', () => {
    expect(texts('- 2 eggs\n- salt\n\nBeat the eggs. Cook them.')).toEqual(['salt', 'Beat the eggs', 'Cook them'])
  })

  it('leaves out rows with an amount or to taste', () => {
    expect(texts('Ingredients\nsourdough\nsalt to taste\nToast it.')).toEqual(['sourdough', 'Toast it'])
  })

  it('keeps a sentence that starts with an amount', () => {
    expect(texts('A few minutes later flip it.\n2 minutes more and serve.')).toEqual([
      'A few minutes later flip it',
      '2 minutes more and serve',
    ])
  })

  it('merges 15 numbered steps into 8 without losing one', () => {
    const sentences = Array.from({ length: 15 }, (_, i) => `Stir pot number ${i + 1}`)
    const steps = texts(sentences.map((s, i) => `${i + 1}. ${s}.`).join('\n'))
    expect(steps).toHaveLength(8)
    expect(steps.join('; ')).toBe(sentences.join('; '))
  })

  it('gives one step per sentence of a paragraph', () => {
    expect(texts('Chop the onion. Fry it! Add stock. Simmer. Serve.')).toEqual([
      'Chop the onion',
      'Fry it',
      'Add stock',
      'Simmer',
      'Serve',
    ])
    expect(texts('Stir it. '.repeat(20))).toHaveLength(8)
  })

  it('gives one step holding the text for an ingredient list only', () => {
    const list = '2 eggs\n1 cup milk\n1 pinch salt'
    expect(breakDown(`  ${list}\n`)).toEqual([{ text: list, action: 'crack' }])
  })

  it('keeps the whole of a long ingredient list in that one step', () => {
    const list = Array.from({ length: 47 }, () => '2 cups flour').join('\n')
    expect(list.length).toBeGreaterThan(600)
    expect(texts(` ${list}\n`)).toEqual([list])
  })

  it('keeps every sentence when merging passes 200 characters', () => {
    const sentences = Array.from({ length: 15 }, (_, i) => `Stir pot ${i + 1} ${'very '.repeat(20)}well`)
    const steps = texts(sentences.map((s, i) => `${i + 1}. ${s}.`).join('\n'))
    expect(steps).toHaveLength(8)
    expect(steps.some((s) => s.length > 200)).toBe(true)
    expect(steps.join('; ')).toBe(sentences.join('; '))
  })

  it.each([
    'Serves 4',
    'serves: 4',
    'Servings: 2',
    'Makes 12',
    'Yield: 1 loaf',
    'Prep time 10 min',
    'Cook time: 5 minutes',
    'TOTAL TIME 15 mins.',
    '- Prep time: about 10 min',
  ])('skips the metadata line "%s"', (line) => {
    expect(texts(`${line}\nToast the bread.`)).toEqual(['Toast the bread'])
    expect(texts(`Method\n${line}\nToast the bread.`)).toEqual(['Toast the bread'])
  })

  it.each([
    'Make a well in the flour',
    'Serve with 4 lime wedges',
    'Cook for 5 minutes',
    'Prep the tin',
    'Makes 12. Roll them into balls',
  ])('keeps the step "%s"', (line) => {
    expect(texts(`${line}.`).join('. ')).toBe(line)
  })

  it.each([
    'Pancakes\n2 eggs\n1 cup milk',
    'Ingredients\n2 eggs\n1 cup milk\nsalt',
    '- 2 eggs\n- 1 cup milk\n- salt',
  ])('keeps an ingredient-only paste whole: %j', (paste) => {
    expect(texts(` ${paste}\n`)).toEqual([paste])
  })

  it.each([
    ['1. Mix the flour\n2. Fry in batches\nuntil golden', ['Mix the flour', 'Fry in batches until golden']],
    ['Halve the avocado and\nscoop it out.', ['Halve the avocado and scoop it out']],
    ['Pancakes\n1. Mix it\nwell\n\nEnjoy', ['Pancakes', 'Mix it well', 'Enjoy']],
  ])('joins wrapped lines: %j', (text, expected) => {
    expect(texts(text)).toEqual(expected)
  })

  it.each([
    ['Chop the onion\nFry it\nServe', ['Chop the onion', 'Fry it', 'Serve']],
    ['Pancakes\nMix the flour and eggs.', ['Pancakes', 'Mix the flour and eggs']],
    ['1. Bake for\n20 minutes\n2. Serve', ['Bake for', '20 minutes', 'Serve']],
  ])('keeps a line that does not start in lowercase on its own: %j', (text, expected) => {
    expect(texts(text)).toEqual(expected)
  })

  it('ends the method at an ingredients heading', () => {
    expect(texts('Method\nMix.\nIngredients:\n2 eggs')).toEqual(['Mix'])
  })

  it('keeps a numbered ingredient list whole', () => {
    const paste = '1. 2 eggs\n2. 1 cup milk\n3. sea salt'
    expect(texts(paste)).toEqual([paste])
  })

  it('reads every method section and nothing else', () => {
    expect(texts('Method\nMix.\nIngredients\n1 cup sugar\nMethod\nBoil it.')).toEqual(['Mix', 'Boil it'])
    expect(texts('Method\nmix\nIngredients\nsugar\nSteps\nboil it')).toEqual(['mix', 'boil it'])
  })

  it.each([
    ['Boil the pasta\nDrain it\nFry the bacon\nBake', ['Boil the pasta', 'Drain it', 'Fry the bacon', 'Bake']],
    ['- Boil water\n- Drain the pasta\n- Bake', ['Boil water', 'Drain the pasta', 'Bake']],
  ])('knows lines that start with a cooking verb: %j', (text, expected) => {
    expect(texts(text)).toEqual(expected)
  })

  it('drops a first line that repeats the title', () => {
    const text = 'Tasty pancakes\nfry them up\n1. Serve'
    expect(breakDown(text, ' tasty Pancakes ').map((s) => s.text)).toEqual(['fry them up', 'Serve'])
    expect(words(texts(text).join(' '))).toEqual(words(text).filter((w) => w !== '1'))
  })

  it.each([
    ['1. Boil the spaghetti\n2. Toss in butter\n3. Season to taste', 3],
    ['Step 1: Preheat the oven to 200C.\nStep 2: Roast for 30 minutes.\nStep 3: Season with salt and pepper to taste', 3],
    ['1. Preheat the oven to 180C\n2. A few minutes later, add the butter\n3. One more minute, then serve', 3],
    ['Cook the rice\nStir in the butter\nSeason to taste', 3],
    ['- Cook the rice\n- Stir in the butter\n- Add salt to taste', 3],
    ['Boil the pasta\nstep 2 a few minutes more\nDrain it', 3],
    ['· Boil water\n– Drain the pasta\n• Bake', 3],
    ['1) Boil water\n2) One minute on, drain', 2],
    ['Start by chopping. Then fry', 2],
    ['Scrambled eggs\n\nwhisk 2 eggs.\nmelt butter.', 3],
    ['Method\nMix it\n\nthen rest it', 2],
  ])('keeps every method line: %j', (text, count) => {
    expect(texts(text)).toHaveLength(count)
  })

  it('keeps a title that reads as an instruction', () => {
    expect(texts('Boil the pasta\nDrain it\nFry the bacon\nBake', 'Boil the pasta')).toEqual([
      'Boil the pasta',
      'Drain it',
      'Fry the bacon',
      'Bake',
    ])
    expect(texts('Avocado toast\nHalve the avocado.', 'Avocado toast')).toEqual(['Halve the avocado'])
  })

  it.each(['Step 1', 'STEP 2:', 'step 3.', 'Prep: 10 mins', 'Cook: 20 mins', 'Total: 30 min'])(
    'skips the label "%s"',
    (line) => {
      expect(texts(`${line}\nToast the bread.`)).toEqual(['Toast the bread'])
    },
  )

  it.each(['Cook the rice', 'Cook for 20 minutes', 'Cook 2 eggs'])('keeps "%s" as method', (line) => {
    expect(texts(`${line}\nServe`)).toEqual([line, 'Serve'])
  })

  it('reads a newspaper style recipe', () => {
    const text =
      'PREPARATION\nStep 1\nHeat oil in a large pot over medium. Add onion and cook until soft, about 8 minutes.\nStep 2\nSeason with salt and pepper.'
    expect(texts(text)).toEqual([
      'Heat oil in a large pot over medium',
      'Add onion and cook until soft, about 8 minutes',
      'Season with salt and pepper',
    ])
  })

  it('keeps an ingredient line that starts with a cooking verb', () => {
    expect(texts('Pizza dough\n2 cups flour\n1 tsp salt\n1 packet yeast\nWarm water')).toEqual([
      'Pizza dough',
      'Warm water',
    ])
  })

  it('gives nothing for empty text', () => {
    expect(breakDown('')).toEqual([])
    expect(breakDown(' \n\n ')).toEqual([])
  })

  it('splits a long sentence at its clauses without losing words', () => {
    const sentence = 'stir the pot slowly, '.repeat(30).trim()
    expect(sentence.length).toBeGreaterThan(590)
    const steps = texts(sentence)
    expect(steps.length).toBeGreaterThan(1)
    for (const step of steps) expect(step.length).toBeLessThanOrEqual(200)
    expect(words(steps.join(' '))).toEqual(words(sentence))
  })

  it('leaves a long sentence with no clause boundary whole', () => {
    const sentence = 'stir the pot slowly '.repeat(30).trim()
    expect(texts(sentence)).toEqual([sentence])
  })

  it('splits at the first boundary past 200 when there is none before', () => {
    const first = 'very '.repeat(50).trim()
    expect(texts(`${first}, rest.`)).toEqual([first, 'rest'])
  })

  it('splits at a clause boundary', () => {
    const first = `${'very '.repeat(20)}slowly stir`
    const second = `then ${'really '.repeat(20)}rest`
    expect(texts(`${first}, ${second}.`)).toEqual([first, second])
  })

  it('adds no filler', () => {
    const text = 'Toast the bread.'
    expect(breakDown(text)).toEqual([{ text: 'Toast the bread', action: 'toast' }])
  })
})
