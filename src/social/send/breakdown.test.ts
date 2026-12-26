import { describe, expect, it } from 'vitest'
import { ACTIONS } from '../figure/actions'
import { fillTitle, titleLine } from './prefill'
import { actionFor, breakDown, EXAMPLE, ingredientLines, STEP_ACTIONS } from './breakdown'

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

  it.each([
    ['Spread the avocado on the toast', 'spread'],
    ['Toast the bread', 'toast'],
    ['Toast the bread and spread the butter', 'spread'],
    ['Then spread it on the toast', 'spread'],
    ['Eggs in last, then whisk', 'whisk'],
    ['Add the milk and stir well.', 'stir'],
  ] as const)('takes the first keyword in table order: %j gives %s', (sentence, action) => {
    expect(actionFor(sentence)).toBe(action)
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

  it('leaves out every line under an Ingredients heading until the method starts', () => {
    expect(texts('Ingredients\nsourdough\nsalt to taste\nToast it.')).toEqual(['Toast it'])
  })

  it('keeps a sentence that starts with an amount', () => {
    expect(texts('A few minutes later flip it.\n2 minutes more and serve.')).toEqual([
      'A few minutes later flip it',
      '2 minutes more and serve',
    ])
  })

  it('merges the shortest neighbors, the last two too', () => {
    const steps = [
      'Whisk the eggs well', 'Melt the butter slowly', 'Pour in the eggs gently', 'Stir them over low heat',
      'Season with salt and pepper', 'Toast the bread until golden', 'Spread the butter on top', 'Plate', 'Serve',
    ]
    expect(texts(steps.map((s, i) => `${i + 1}. ${s}.`).join('\n'))).toEqual([...steps.slice(0, 7), 'Plate; Serve'])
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
    'Cooking time: 20 min',
    'Preparation time: 15 minutes',
    'Prep time',
    'Ready in 30 minutes',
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

  const AVOCADO_CARD =
    'Ingredients\n2 slices bread\n1 avocado\n\nInstructions\nToast the bread.\nMash the avocado.\nSpread it on the toast.\n\n'
  const AVOCADO_STEPS = ['Toast the bread', 'Mash the avocado', 'Spread it on the toast']

  it('ends the method at a Notes or Nutrition heading', () => {
    const card = `${AVOCADO_CARD}Notes\nAdd a squeeze of lemon if you like.\nBest eaten right away.\n\nNutrition\nCalories: 320kcal | Protein: 7g`
    expect(texts(card)).toEqual(AVOCADO_STEPS)
  })

  it('keeps all 6 steps of a card with Notes and Nutrition after the method', () => {
    const card = [
      'Banana pancakes', 'Ingredients', '1 ripe banana', '1 egg', '1/2 cup milk', '3/4 cup flour', '1 tsp baking powder', '',
      'Instructions', 'Mash the banana in a bowl.', 'Whisk in the egg and milk.', 'Stir in the flour until just combined.',
      'Heat a buttered pan over medium heat.', 'Pour in 1/4 cup of batter and cook until bubbles form, then flip.',
      'Serve warm with maple syrup.', '', 'Notes', 'Ripe bananas make sweeter pancakes.', 'Keep them warm in a low oven.', '',
      'Nutrition', 'Calories: 250kcal | Carbohydrates: 40g | Protein: 8g',
    ].join('\n')
    expect(texts(card)).toEqual([
      'Mash the banana in a bowl',
      'Whisk in the egg and milk',
      'Stir in the flour until just combined',
      'Heat a buttered pan over medium heat',
      'Pour in 1/4 cup of batter and cook until bubbles form, then flip',
      'Serve warm with maple syrup',
    ])
  })

  it.each([
    ['NUTRITION', `${AVOCADO_CARD}NUTRITION\nCalories: 320kcal | Protein: 7g`],
    ['Tips: with no headings above', '2 slices bread\n1 avocado\nToast the bread.\nMash the avocado.\nSpread it on the toast.\nTips:\nAdd a squeeze of lemon if you like.'],
  ])('ends the method at a heading: %s', (_, card) => {
    expect(texts(card)).toEqual(AVOCADO_STEPS)
  })

  it.each([
    'Note', 'Note:', 'tip', 'Recipe Notes', 'RECIPE NOTES:', 'Recipe tip', "Cook's Notes", 'Cook\u2019s note:', 'Cooks Tips',
    "Chef's Tips", 'CHEF\u2019S TIP', 'Chefs notes', 'Nutrition Facts', 'Nutrition Information:', 'Nutrition info', 'Nutritional Information',
  ])('ends the method at the heading "%s"', (heading) => {
    expect(texts(`${AVOCADO_CARD}${heading}\nAdd a squeeze of lemon if you like.`)).toEqual(AVOCADO_STEPS)
  })

  it.each(['Note the time', 'Tips for crisp edges', 'Nutrition per serving: 320 kcal', "Cook's treat", 'Recipe'])(
    'takes "%s" for a step, not a heading',
    (line) => {
      expect(texts(`${AVOCADO_CARD}${line}.\nServe.`)).toEqual([...AVOCADO_STEPS, line, 'Serve'])
    },
  )

  it('reads a method section that starts after a Notes section', () => {
    expect(texts('Method\nMix the batter.\n\nNotes\nRest it if you can.\n\nDirections\nFry in butter.')).toEqual(['Mix the batter', 'Fry in butter'])
  })

  it('starts an ingredient block at an Ingredients heading after a Notes section, as anywhere', () => {
    expect(texts('Toast the bread.\n\nNotes\nGreat warm.\n\nIngredients\n1 egg\n\nFry the egg.')).toEqual(['Toast the bread', 'Fry the egg'])
  })

  it('drops only the heading line of a Notes section above the method', () => {
    const paste = 'Great with coffee.\n2 eggs\n1 cup milk\nWhisk the eggs and milk.\nFry in butter.'
    expect(texts(`Notes\n${paste}`)).toEqual(texts(paste))
    expect(texts(paste)).toEqual(['Great with coffee', 'Whisk the eggs and milk', 'Fry in butter'])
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

  it('splits at the last punctuation within 200, before an "and" that also fits', () => {
    const first = `Stir ${'slowly '.repeat(6)}now`
    const second = `${'gently '.repeat(17)}now`
    const third = `${'well '.repeat(3)}stir`
    const fourth = `rest ${'quietly '.repeat(10)}now`
    // Commas at 50 and 174, and the space before "and" at 195.
    expect([first.length, second.length, third.length]).toEqual([50, 122, 19])
    expect(texts(`${first}, ${second}, ${third} and ${fourth}.`)).toEqual([`${first}, ${second}`, `${third} and ${fourth}`])
  })

  it('splits a sentence only once it passes 200 characters', () => {
    const first = `Stir ${'gently '.repeat(13)}now`
    const second = `${'slowly '.repeat(13)}stirring`
    expect(`${first}, ${second}`).toHaveLength(200)
    expect(texts(`${first}, ${second}.`)).toEqual([`${first}, ${second}`])
    expect(texts(`${first}, ${second}s.`)).toEqual([first, `${second}s`])
  })

  it('leaves out a piece with no letter or digit', () => {
    expect(texts('Boil the pasta.\n---\nServe it.')).toEqual(['Boil the pasta', 'Serve it'])
  })

  it('gives no empty step when a long sentence splits after a leading comma', () => {
    const rest = `${'x'.repeat(230)} more words here`
    expect(texts(`Method\n, ${rest}`)).toEqual([rest])
  })

  it('joins no ingredient row onto the line above', () => {
    expect(texts('Method\nMix the batter\nsalt to taste\nFry.')).toEqual(['Mix the batter', 'salt to taste', 'Fry'])
  })

  it('adds no filler', () => {
    const text = 'Toast the bread.'
    expect(breakDown(text)).toEqual([{ text: 'Toast the bread', action: 'toast' }])
  })
})

describe('breakDown keeps method text', () => {
  it.each([
    ['1: Boil the water\n2: Add the rice.\n3: Simmer 15 min', ['Boil the water', 'Add the rice', 'Simmer 15 min']],
    ['Boil the pasta.\n3:  drain\nServe it.', ['Boil the pasta', 'drain', 'Serve it']],
    ['2 - Melt the butter\n3 - Pour in the eggs', ['Melt the butter', 'Pour in the eggs']],
    ['1.Boil the pasta\n2.Drain\n3.Serve', ['Boil the pasta', 'Drain', 'Serve']],
    [
      '1. Boil the pasta\n2. 5 more minutes then drain\n3. 180C for 20 minutes',
      ['Boil the pasta', '5 more minutes then drain', '180C for 20 minutes'],
    ],
    ['Step 1 - Boil the pasta\nStep 2 - Drain it\nStep 3 - Serve', ['Boil the pasta', 'Drain it', 'Serve']],
    ['Step 1) Boil the pasta\nstep 2. Drain it\nSTEP 3 Serve', ['Boil the pasta', 'Drain it', 'Serve']],
    ['1 \u2013 Melt the butter\n2 \u2014 Pour in the eggs', ['Melt the butter', 'Pour in the eggs']],
    ['\u2014 Boil water\n\u2014 Drain the pasta', ['Boil water', 'Drain the pasta']],
  ])('reads the markers in %j', (text, expected) => {
    expect(texts(text)).toEqual(expected)
  })

  it.each(['A few minutes later flip it', '2 more minutes on low heat', '5 more minutes, then serve', '375F for 12 minutes'])(
    'keeps the timing line "%s"',
    (line) => {
      expect(texts(`Boil the pasta.\n${line}\nServe it.`)).toEqual(['Boil the pasta', line, 'Serve it'])
    },
  )

  it('makes a lone "Step N" line the marker of the next line', () => {
    expect(texts('Method\nStep 1\nHeat the pan.\nStep 2\n2 more minutes, stirring')).toEqual([
      'Heat the pan',
      '2 more minutes, stirring',
    ])
    expect(texts('Step 1)\n\nHeat the pan and\nStep 2:\nadd the oil')).toEqual(['Heat the pan and', 'add the oil'])
  })

  it('reads no row after the first instruction', () => {
    expect(texts('Whisk the eggs.\nOne at a time, add the yolks\n2 tbsp of the sauce over each')).toEqual([
      'Whisk the eggs',
      'One at a time, add the yolks',
      '2 tbsp of the sauce over each',
    ])
  })

  it('finds a method line that starts with a bare number', () => {
    expect(texts('Rice\n1 cup rice\n1 tsp. Salt\n1 Rinse the rice\n2 Bring the water to a boil')).toEqual([
      'Rice',
      '1 Rinse the rice',
      '2 Bring the water to a boil',
    ])
  })

  it('ends an Ingredients block at a blank line', () => {
    expect(texts('Ingredients\n2 eggs\n1 cup milk\n\nWhisk the eggs and milk.\nFry in butter.')).toEqual([
      'Whisk the eggs and milk',
      'Fry in butter',
    ])
  })

  it('treats "Meanwhile" and the added verbs as method openers', () => {
    expect(texts('Rice\n1 cup rice\nMeanwhile, boil the water\nStrain the rice')).toEqual([
      'Rice',
      'Meanwhile, boil the water',
      'Strain the rice',
    ])
  })

  it('skips cooking and preparation time lines', () => {
    expect(texts('Pancakes\nCooking time: 20 min\nPreparation time: 15 minutes\nMix the batter.\nFry.')).toEqual([
      'Pancakes',
      'Mix the batter',
      'Fry',
    ])
  })

  it.each([
    '1 Tbsp. Olive Oil\n2 Cups Flour\n1 Tsp. Salt',
    '1 - 2 cups flour\n1 tsp salt',
    '2 eggs\n1 slice bread\n1 scoop protein powder',
    'Overnight oats\n1/2 cup oats\n1/2 cup milk',
    '1 lb. potatoes\n2 oz. butter\napprox. 1 c. milk',
  ])('keeps the ingredient-only paste %j whole', (paste) => {
    expect(texts(` ${paste}\n`)).toEqual([paste])
  })

  it('keeps an ingredient paste whole when its title line reads as an instruction', () => {
    const paste = 'Roast chicken\n1 whole chicken\n2 tbsp oil\nsalt to taste'
    expect(texts(` ${paste}\n`, 'Roast chicken')).toEqual([paste])
  })

  it('drops the first line equal to the title, wherever it is', () => {
    expect(texts('Serves 2\nPancakes\n2 eggs\nFry them.', 'pancakes')).toEqual(['Fry them'])
  })

  it('reads a period after a unit or a common abbreviation as part of the row', () => {
    const paste = [
      '1 t. vanilla', '1 T. butter', '1/2 t. salt', '1 lg. onion', '2 med. carrots', '1 sm. zucchini',
      '2 pkgs. cream cheese', '1 env. yeast', '1 doz. eggs', '1 gal. milk', '2 qts. stock', '1 tbl. oil',
      '1 cup nuts (e.g. walnuts)', '2 cups vegetables (carrots, peas, etc.)',
    ].join('\n')
    expect(texts(` ${paste}\n`)).toEqual([paste])
  })

  it.each([
    'Add 1 tsp. vanilla and mix',
    'Bake for 10 min. or until golden',
    'Simmer approx. 10 minutes',
    'Use a soft cheese, e.g. ricotta',
    'Pour in 2 oz. of cream and stir',
  ])('keeps the sentence "%s" as one step', (sentence) => {
    expect(texts(`${sentence}.`)).toEqual([sentence])
  })

  it('ends a sentence at an abbreviation only before a capital', () => {
    expect(texts('Cream the butter. Add 1 tsp. vanilla and mix. Bake for 10 min. or until golden.')).toEqual([
      'Cream the butter',
      'Add 1 tsp. vanilla and mix',
      'Bake for 10 min. or until golden',
    ])
    expect(texts('Bake for 10 min. Cool it.')).toEqual(['Bake for 10 min', 'Cool it'])
  })

  it('reads a lowercase family recipe card', () => {
    const card =
      '1 c. butter\n1 c. sugar\n2 eggs\n1 t. vanilla\n3 c. flour\n1 t. baking powder\n1/2 t. salt\n' +
      'Cream butter and sugar.\nBeat in eggs and vanilla.\nMix in dry ingredients.\nChill dough 1 hour.\n' +
      'Bake at 350F for 10 minutes.'
    expect(texts(card)).toEqual([
      'Cream butter and sugar',
      'Beat in eggs and vanilla',
      'Mix in dry ingredients',
      'Chill dough 1 hour',
      'Bake at 350F for 10 minutes',
    ])
  })

  it('keeps a verb-word measure after a number as a row', () => {
    const paste = '1 roll puff pastry\n1 squeeze lemon juice\n1 drizzle honey\n1 spoon sugar'
    expect(texts(` ${paste}\n`)).toEqual([paste])
  })

  it.each(['1 Slice the onion', '2 Bring the water to a boil', '1 Cream the butter and sugar'])(
    'reads "%s" as a method line, also as the first line',
    (line) => {
      expect(texts(`${line}\nServe it.`)).toEqual([line, 'Serve it'])
    },
  )

  it.each([
    ['1 Preheat oven to 180C\n2 Cook 2 eggs\n3 Serve', ['1 Preheat oven to 180C', '2 Cook 2 eggs', '3 Serve']],
    ['1 Meanwhile, boil the water\nDrain it.', ['1 Meanwhile, boil the water', 'Drain it']],
    ['1 Cook 2 eggs\nServe.', ['1 Cook 2 eggs', 'Serve']],
    ['1 Slice the onion\nFry it.', ['1 Slice the onion', 'Fry it']],
  ])('needs no "the" after a bare number unless the verb is also a measure: %j', (text, expected) => {
    expect(texts(text)).toEqual(expected)
  })

  it('keeps measure-word rows next to a plain row as one step', () => {
    const paste = '1 roll puff pastry\n1 squeeze lemon juice\n1 drizzle honey\n2 eggs'
    expect(texts(` ${paste}\n`)).toEqual([paste])
  })

  it('starts the method at a verb-led line, not at an intro sentence', () => {
    expect(texts('An easy make-ahead breakfast.\n2 eggs\n1 cup milk\nWhisk the eggs and milk.\nFry in butter.')).toEqual([
      'An easy make-ahead breakfast',
      'Whisk the eggs and milk',
      'Fry in butter',
    ])
  })

  it('starts the method at a line naming a time', () => {
    expect(texts('Rice\n1 cup rice\n10 minutes on high\n2 tbsp of the sauce over each\nServe.')).toEqual([
      'Rice',
      '10 minutes on high',
      '2 tbsp of the sauce over each',
      'Serve',
    ])
  })

  it.each([
    ['Our favourite overnight oats.\n1 cup oats\n1 cup milk\nStir and chill overnight.', ['Our favourite overnight oats', 'Stir and chill overnight']],
    ['Quick 5-minute pancakes.\n1 cup flour\n1 egg\nWhisk and fry.', ['Quick 5-minute pancakes', 'Whisk and fry']],
    [
      'Our favourite overnight oats.\n1/2 cup oats\n1/2 cup milk\n1 tsp honey\nStir it all together. Chill. Serve.',
      ['Our favourite overnight oats', 'Stir it all together', 'Chill', 'Serve'],
    ],
  ])('starts no method at an intro naming a time, before any row: %j', (text, expected) => {
    expect(texts(text)).toEqual(expected)
  })

  it('starts the method at a line naming a time after an Ingredients heading', () => {
    expect(texts('Ingredients\nsourdough\n\n5 minutes under the grill\n2 tbsp of honey over the top\nServe.')).toEqual([
      '5 minutes under the grill',
      '2 tbsp of honey over the top',
      'Serve',
    ])
  })

  it('reads an amount line after a time line with no row above as a row (a known limit)', () => {
    expect(texts('2 minutes in the microwave\n2 tbsp of honey over the top\nServe.')).toEqual(['2 minutes in the microwave', 'Serve'])
  })

  // Each paste loses a line if its guard is removed.
  it.each([
    ['a range is no marker', 'Method\nWhisk the eggs.\n1 - 2 tbsp of the sauce over each', ['Whisk the eggs', '1 - 2 tbsp of the sauce over each']],
    ['a number marker needs an amount for a row', '1. A little oil in the pan\n2. Fry the eggs\n3. Serve', ['A little oil in the pan', 'Fry the eggs', 'Serve']],
    [
      'a row name has at most 6 words',
      'Oat bowl\n1 cup oats\n2 spoonfuls of the warm berry compote over the top of each bowl\nServe.',
      ['Oat bowl', '2 spoonfuls of the warm berry compote over the top of each bowl', 'Serve'],
    ],
    ['a line naming degrees is no row', 'Rice\n1 cup rice\n200 degrees, fan oven\nBake the rice.', ['Rice', '200 degrees, fan oven', 'Bake the rice']],
    [
      'a blank line ends an Ingredients block',
      'Ingredients\n2 eggs\n1 cup milk\n\nInto a hot pan it goes\nFry until set.',
      ['Into a hot pan it goes', 'Fry until set'],
    ],
  ])('keeps the line that the guard "%s" protects', (_, text, expected) => {
    expect(texts(text)).toEqual(expected)
  })
})

describe('breakDown on generated pastes', () => {
  // mulberry32: a small seeded PRNG, so a failing paste replays exactly.
  const SEED = 20261224
  function seeded(seed: number) {
    let s = seed
    const rand = () => {
      s = (s + 0x6d2b79f5) | 0
      let t = Math.imul(s ^ (s >>> 15), 1 | s)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    return {
      pick: <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)],
      chance: (p: number) => rand() < p,
      count: (min: number, max: number) => min + Math.floor(rand() * (max - min + 1)),
    }
  }
  type Gen = ReturnType<typeof seeded>

  const lower = (s: string) => words(s.toLowerCase())
  const hasRun = (hay: string[], run: string[]) => hay.some((_, i) => run.every((w, j) => hay[i + j] === w))

  const VERBS = [
    'Boil', 'Whisk', 'Bring', 'Stir', 'Fry', 'Bake', 'Add', 'Drain', 'Season', 'Pour', 'Fold', 'Simmer', 'Toast',
    'Spread', 'Chop', 'Mash', 'Flip', 'Heat', 'Melt', 'Rinse', 'Cover', 'Strain', 'Sear', 'Return', 'Reduce',
    'Grease', 'Press', 'Turn', 'Serve', 'Sift', 'Dust', 'Divide', 'Wrap', 'Finish', 'Line', 'Fill', 'Shake', 'Spray',
    'Marinate', 'Refrigerate', 'Discard', 'Sweeten', 'Thicken', 'Slice', 'Scoop', 'Cream', 'Meanwhile, stir',
  ]
  const OBJECTS = ['the pasta', 'the eggs', 'the water', 'the rice', 'the butter', 'the batter', 'the sauce', 'it', 'a tray']
  // Terse first lines: a verb that is no measure word needs no "the" after a bare number.
  const TERSE = [
    'Preheat oven to 180C', 'Cook 4 eggs', 'Boil water', 'Heat oil in a large pan', 'Mix flour and sugar',
    'Whisk eggs and milk', 'Season chicken with salt', 'Meanwhile, boil the water',
  ]
  const TAILS = ['', ' until golden', ' for 5 minutes', ' over medium heat', ' with 2 tbsp of oil', ', then rest it', ' and set aside']
  const TIMINGS = [
    '2 more minutes on low heat', '5 more minutes, then serve', '375F for 12 minutes', '180C for 20 minutes',
    'A few minutes later flip it', 'After 30 seconds, stir it', '1 hour later, check it', 'Overnight in the fridge',
    '10 mins more', 'Another 2 hrs on low', '45 secs on high',
  ]
  const NUMBER_MARKERS = ['. ', ') ', ': ', ' - ', ' \u2013 ', ' \u2014 ', '.', ')', ':', ':  ']
  const BULLETS = ['-', '*', '•', '·', '\u2013', '\u2014']
  const STEP_MARKERS = [': ', '. ', ' - ', ') ', ' ', ':']
  const STEP_WORDS = ['Step', 'step', 'STEP']
  const METHOD_HEADINGS = ['Method', 'Directions:', 'Instructions', 'STEPS', 'Preparation', 'method:']
  // A title naming a time ("Overnight oats") starts no method: no row is above it.
  const TITLES = ['Pancakes', 'Oat bowl', 'Berry smoothie', 'Banana bread', 'Fried rice', 'Overnight oats']
  // Names that open with a cooking word. Always passed as the title.
  const DISH_NAMES = ['Toast with jam', 'Roast chicken', 'Cream cheese frosting', 'Stir fry noodles']
  // Sentences that start no method: no opening verb, and a time word comes before any row.
  const INTROS = [
    'An easy make-ahead breakfast.', 'Our family favourite!', 'Great for busy mornings.', 'Kids love this one.',
    'Our favourite overnight oats.', 'Quick 5-minute pancakes.', 'Ready in a few minutes!', 'Worth the extra hour.',
  ]
  const METADATA_LINES = [
    'Serves 4', 'Prep time: 10 min', 'Cooking time: 20 min', 'Ready in 30 minutes', 'Makes 12', 'Yield: 2 bowls',
    'Total time 25 mins', 'Preparation time: 15 minutes',
  ]
  const AMOUNTS = ['1', '2', '3', '1/2', '½', '1 1/2', '1 ½', '250', '1-2', '1 - 2', '0.5']
  const UNITS = [
    'cup', 'cups', 'tbsp', 'Tbsp.', 'tsp', 'tsp.', 'g', 'oz', 'oz.', 'lb', 'lbs.', 'ml', 'pinch', 'slice', 'slices',
    'clove', 'handful', 'scoop', 'packet', 'pkg.', 'fl. oz.', 'c.', 'qt.', 'pt.', 't.', 'T.', 'lg.', 'med.', 'sm.',
    'pkgs.', 'env.', 'doz.', 'gal.', 'qts.', 'pts.', 'tbl.', 'tblsp.', 'roll', 'squeeze', 'drizzle', 'spoon', 'sprinkle',
  ]
  const NOTES = ['', '', '', ' (e.g. walnuts)', ' (i.e. cold)', ' (carrots, peas, etc.)']
  const FOODS = [
    'flour', 'milk', 'sugar', 'rolled oats', 'butter', 'olive oil', 'salt', 'honey', 'Greek yogurt', 'blueberries',
    'baking powder', 'cinnamon', 'peanut butter', 'chia seeds', 'protein powder', 'garlic', 'bread', 'maple syrup',
  ]
  const OTHER_ROWS = ['salt to taste', 'pepper, to taste', '2 eggs', '1 banana', '3 apples']
  // Sections that recipe cards put after the method.
  const TAIL_HEADINGS = ['Notes', 'Notes:', 'NOTES', 'Tips', 'Tips:', 'Nutrition', 'NUTRITION:', 'nutrition']
  const TAIL_LINES = [
    'Add a squeeze of lemon if you like.', 'Best eaten right away.', 'Swap the milk for oat milk.', 'Keeps for 3 days in the fridge.',
    'Calories: 320kcal | Protein: 7g', 'Serve it with fresh berries', 'Stir in a pinch of cinnamon for warmth.',
  ]

  function ingredientRow(g: Gen): string {
    const row = g.chance(0.85) ? `${g.pick(AMOUNTS)} ${g.pick(UNITS)} ${g.pick(FOODS)}${g.pick(NOTES)}` : g.pick(OTHER_ROWS)
    return g.chance(0.2) ? row.replace(/\b[a-z]/g, (c) => c.toUpperCase()) : row
  }

  function methodLine(g: Gen): { text: string; verbLed: boolean } {
    const verbLed = g.chance(0.7)
    let line = verbLed ? `${g.pick(VERBS)} ${g.pick(OBJECTS)}${g.pick(TAILS)}` : g.pick(TIMINGS)
    if (g.chance(0.15)) line = line[0].toLowerCase() + line.slice(1)
    return { text: g.chance(0.5) ? `${line}.` : line, verbLed }
  }

  function methodBlock(g: Gen, method: string[]): string[] {
    const style = g.pick(['numbered', 'bulleted', 'step', 'label', 'bare', 'lines', 'prose'])
    if (style === 'numbered') return method.map((m, i) => `${i + 1}${g.pick(NUMBER_MARKERS)}${m}`)
    if (style === 'bulleted') return method.map((m) => `${g.pick(BULLETS)} ${m}`)
    if (style === 'step') return method.map((m, i) => `${g.pick(STEP_WORDS)} ${i + 1}${g.pick(STEP_MARKERS)}${m}`)
    if (style === 'label') {
      return method.flatMap((m, i) => [
        `${g.pick(STEP_WORDS)} ${i + 1}${g.pick(['', ':', '.', ')'])}`,
        ...(g.chance(0.3) ? [''] : []),
        m,
      ])
    }
    if (style === 'bare') return method.map((m, i) => `${i + 1} ${m}`)
    if (style === 'lines') return method
    return [method.map((m) => (m.endsWith('.') ? m : `${m}.`)).join(' ')]
  }

  function recipe(g: Gen) {
    const lines = Array.from({ length: g.count(1, 15) }, () => methodLine(g))
    if (g.chance(0.3)) lines[0] = { text: g.pick(TERSE), verbLed: true }
    const method = lines.map((l) => l.text)
    const rows = Array.from({ length: g.count(0, 6) }, () => ingredientRow(g))
    const top = g.chance(0.5) ? [g.pick([...TITLES, ...DISH_NAMES])] : []
    const dish = DISH_NAMES.includes(top[0])
    const title = dish || (top.length && g.chance(0.5)) ? top[0] : undefined
    if (g.chance(0.3)) top.push(g.pick(INTROS))
    if (g.chance(0.3)) top.push(g.pick(METADATA_LINES))
    const gap = g.chance(0.5) ? [''] : []
    const before = g.pick([
      [],
      [...rows, ...gap],
      ['Ingredients', ...rows, ...gap],
      ['Ingredients', ...rows, '', g.pick(METHOD_HEADINGS)],
    ])
    const tail = g.chance(0.4)
      ? Array.from({ length: g.count(1, 2) }, () => [g.pick(TAIL_HEADINGS), ...Array.from({ length: g.count(1, 3) }, () => g.pick(TAIL_LINES))])
      : []
    const after = tail.flatMap((section) => [...(g.chance(0.7) ? [''] : []), ...section])
    const text = [...top, ...before, ...methodBlock(g, method), ...after].join('\n')
    // A method heading or a verb-led first line starts the method, so a tail after it is no step.
    const started = before.some((l) => METHOD_HEADINGS.includes(l)) || lines[0].verbLed
    // A dish name is the title line when a row or an Ingredients heading comes next.
    const named = dish && top.length === (top.some((l) => METADATA_LINES.includes(l)) ? 2 : 1) && before.length > 0
    const listed = before.length ? rows : []
    return { text, title, method, rows, listed, verbLed: lines.some((l) => l.verbLed), tail: tail.flat(), started, named }
  }

  function ingredientPaste(g: Gen) {
    const titleLine = g.pick([undefined, undefined, g.pick(TITLES), 'Roast chicken', 'Toast with jam', 'Cream cheese frosting'])
    const heading = g.chance(0.4) ? [g.pick(['Ingredients', 'Ingredients:', 'INGREDIENTS'])] : []
    const rows = Array.from({ length: g.count(1, 12) }, (_, i) => g.pick(['', '', '- ', '• ', `${i + 1}. `, `${i + 1}) `]) + ingredientRow(g))
    const lines = [...(titleLine ? [titleLine] : []), ...heading, ...rows]
      .flatMap((l) => (g.chance(0.1) ? ['', l] : [l]))
      .map((l) => (g.chance(0.1) ? `  ${l}` : l))
    const paste = g.pick(['', ' ', '\n']) + lines.join(g.chance(0.1) ? '\r\n' : '\n') + g.pick(['', '\n', '  \n'])
    // A title line that reads as an instruction stays out of the method only when the title is passed.
    const title = titleLine && (!TITLES.includes(titleLine) || g.chance(0.5)) ? titleLine : undefined
    return { paste, title, rows }
  }

  it('never loses a method line, adds a word, keeps a row or a notes line, or gives more than 8 steps (500 recipes)', () => {
    const g = seeded(SEED)
    const failures: string[] = []
    for (let i = 0; i < 500; i++) {
      const { text, title, method, rows, verbLed, tail, started, named } = recipe(g)
      const steps = texts(text, title)
      const out = lower(steps.join(' '))
      const known = new Set(lower(text))
      const problems = [
        ...(steps.length < 1 || steps.length > 8 ? [`${steps.length} steps`] : []),
        ...out.filter((w) => !known.has(w)).map((w) => `made up "${w}"`),
        ...method.filter((m) => !hasRun(out, lower(m))).map((m) => `lost "${m}"`),
        // With no method at all the one step is the whole paste, title included.
        ...(named && steps[0] !== text.trim() && hasRun(out, lower(title!)) ? ['kept the title line'] : []),
        // With a verb-led method, the rows above it are never steps.
        ...(verbLed ? rows.filter((r) => hasRun(out, lower(r))).map((r) => `kept the row "${r}"`) : []),
        // Once the method has started, a Notes, Tips or Nutrition section after it is never a step.
        ...(started ? tail.filter((t) => hasRun(out, lower(t))).map((t) => `kept the notes line "${t}"`) : []),
      ]
      if (problems.length) failures.push(`${JSON.stringify(text)} title=${title}: ${problems.join('; ')}`)
    }
    expect(failures).toEqual([])
  })

  it('never makes a line both an ingredient row and part of a step (500 recipes)', () => {
    const g = seeded(SEED + 2)
    const failures: string[] = []
    for (let i = 0; i < 500; i++) {
      const { text, title } = recipe(g)
      const steps = texts(text, title)
      // With no method at all, the one step is the whole paste, rows included.
      if (steps.length === 1 && steps[0] === text.trim()) continue
      const out = lower(steps.join(' '))
      const both = ingredientLines(text, title).filter((r) => hasRun(out, lower(r.raw)))
      if (both.length) failures.push(`${JSON.stringify(text)} title=${title}: ${both.map((r) => r.raw).join('; ')}`)
    }
    expect(failures).toEqual([])
  })

  it('puts each ingredient line in one place: the rows, a step or the title (1500 pastes)', () => {
    const g = seeded(SEED + 3)
    const failures: string[] = []
    for (let i = 0; i < 1500; i++) {
      const made = i % 3 === 0 ? ingredientPaste(g) : recipe(g)
      const text = 'paste' in made ? made.paste : made.text
      const title = titleLine(text, fillTitle('', text))
      const steps = texts(text, title)
      // With no method at all the one step is the whole paste, so only the rows and title count.
      const out = steps.length === 1 && steps[0] === text.trim() ? [] : lower(steps.join(' '))
      const found = ingredientLines(text, title).map((l) => l.raw)
      for (const line of 'paste' in made ? made.rows : made.listed) {
        const places = [
          found.some((raw) => raw.endsWith(line)) && 'rows',
          // A step has no list marker.
          out.length > 0 && hasRun(out, lower(line.replace(/^(?:[-•]|\d+[.)]) /, ''))) && 'steps',
          title.endsWith(line) && 'title',
        ].filter(Boolean)
        if (places.length !== 1) failures.push(`${JSON.stringify(text)}: "${line}" in [${places.join(', ')}]`)
      }
      // Once more with a typed title that matches nothing: nothing may be hidden behind it.
      const typed = 'Zzz typed'
      const typedSteps = texts(text, typed)
      const typedOut = typedSteps.length === 1 && typedSteps[0] === text.trim() ? [] : lower(typedSteps.join(' '))
      const typedRows = ingredientLines(text, typed).map((l) => l.raw)
      for (const line of 'paste' in made ? made.rows : made.listed) {
        const inStep = typedOut.length > 0 && hasRun(typedOut, lower(line.replace(/^(?:[-•]|\d+[.)]) /, '')))
        if (!inStep && !typedRows.some((raw) => raw.endsWith(line))) failures.push(`typed ${JSON.stringify(text)}: "${line}" lost`)
      }
    }
    expect(failures).toEqual([])
  })

  it('keeps every ingredient-only paste as one step equal to it (200 pastes)', () => {
    const g = seeded(SEED + 1)
    const failures: string[] = []
    for (let i = 0; i < 200; i++) {
      const { paste, title } = ingredientPaste(g)
      const steps = texts(paste, title)
      if (steps.length !== 1 || steps[0] !== paste.trim()) {
        failures.push(`${JSON.stringify(paste)} title=${title}: ${JSON.stringify(steps)}`)
      }
    }
    expect(failures).toEqual([])
  })
})

describe('ingredientLines', () => {
  const names = (text: string, title?: string) => ingredientLines(text, title).map((l) => l.name)

  it('gives exactly the six ingredients of the example text', () => {
    // The trailing space keeps the hand-written shortcut out of it.
    expect(names(`${EXAMPLE.text} `)).toEqual(EXAMPLE.ingredients.map((i) => i.name))
  })

  it.each([
    [
      'Overnight oats\nServes 2\nIngredients\n1/2 cup oats\n1 cup milk, warm\nsalt to taste\nblueberries\n\nMethod\n1. Stir everything.\n2. Chill overnight.',
      ['oats', 'milk, warm', 'salt', 'blueberries'],
    ],
    ['1 cup flour\n1 egg\nWhisk and fry.\nServe warm.', ['flour', 'egg']],
    [
      'My pancakes\n2 eggs\n1 cup milk\nHeat a pan. Pour in the batter and cook for 2 minutes. Serve with maple syrup.',
      ['eggs', 'milk'],
    ],
  ])('takes the lines the steps do not use: %j', (text, expected) => {
    expect(names(text)).toEqual(expected)
  })

  it('leaves out an intro sentence that gives no amount', () => {
    expect(names('My toast\nMy favourite breakfast.\n2 slices bread\nToast the bread.')).toEqual(['bread'])
  })

  it('leaves out the title line wherever it is', () => {
    expect(names('Serves 2\nPancakes\n2 eggs\nFry them.', 'pancakes')).toEqual(['eggs'])
  })

  it('leaves out a title that reads as an instruction, which is a step', () => {
    expect(names('Toast the bread\n2 slices bread', 'Toast the bread')).toEqual(['bread'])
  })

  it('leaves out "Step N" labels and divider lines', () => {
    expect(names('2 eggs\n---\nStep 1\nFry the eggs.')).toEqual(['eggs'])
  })

  it('keeps a row that is repeated after the method heading once', () => {
    expect(names('2 eggs\n1 pinch salt\nMethod\n1 pinch salt\nFry.')).toEqual(['eggs', 'salt'])
  })
})

describe('ingredientLines under a heading and before one', () => {
  const names = (text: string) => ingredientLines(text).map((l) => l.name)

  it.each(['cream cheese', 'cream', 'warm milk', 'squeeze of lemon', 'drizzle of honey', 'roast chicken', 'Salt.'])(
    'keeps the listed ingredient %j',
    (line) => {
      const name = line.replace(/\.$/, '')
      expect(names(`Ingredients\n${line}\n2 eggs\nMethod\nStir.`)).toEqual([name, 'eggs'])
      expect(names(`Ingredients\n2 eggs\n${line}\nMethod\nStir.`)).toEqual(['eggs', name])
    },
  )

  it('keeps a line that opens with a verb after the first row, with no heading', () => {
    expect(names('2 eggs\ncream cheese\nMethod\nStir.')).toEqual(['eggs', 'cream cheese'])
  })

  it.each(['A quick and easy breakfast.', 'An easy one for Sundays.', 'One more family favourite!'])(
    'leaves the intro %j out of the rows',
    (intro) => {
      for (const paste of [`${intro}\n2 eggs\nMethod\nStir.`, `Eggs\n${intro}\nIngredients\n2 eggs\nMethod\nStir.`]) {
        expect(names(paste)).toEqual(['eggs'])
      }
    },
  )
})

describe('a Notes or Nutrition heading that parse.ts does not know', () => {
  const lines = (...l: string[]) => l.join('\n')
  const names = (text: string) => ingredientLines(text, titleLine(text, fillTitle('', text))).map((l) => l.name)
  const steps = (text: string) => texts(text, titleLine(text, fillTitle('', text)))
  const METHOD = ['Mix the oats and milk.', 'Chill overnight.']
  const NOTES = ['Recipe Notes', 'Keeps for 3 days in the fridge.', 'Use any milk.']
  const NUTRITION = ['Nutrition Facts', 'Calories 250', 'Fat 5 g', 'Protein 9 g']

  it.each([
    ['notes', lines('Overnight Oats', 'Ingredients', '3 cups oats', '2 cups milk', 'Instructions', ...METHOD, ...NOTES)],
    ['notes, with no other heading', lines('Overnight Oats', '3 cups oats', '2 cups milk', ...METHOD, ...NOTES)],
    ['a nutrition table', lines('Overnight Oats', 'Ingredients', '3 cups oats', '2 cups milk', 'Instructions', ...METHOD, ...NUTRITION)],
    ['a nutrition table, with no other heading', lines('Overnight Oats', '3 cups oats', '2 cups milk', ...METHOD, ...NUTRITION)],
  ])('ends the rows and the steps above %s', (_what, text) => {
    expect(names(text)).toEqual(['oats', 'milk'])
    expect(steps(text)).toEqual(['Mix the oats and milk', 'Chill overnight'])
  })

  it('ends a list that gives no amounts, under its heading', () => {
    expect(names(lines('Ingredients', 'sourdough', 'butter', "Cook's Notes", 'any bread works', 'Method', 'Toast it.'))).toEqual(['sourdough', 'butter'])
  })

  it.each(['Recipe Notes:', 'Recipe Notes'])('keeps the rows below "%s" when no list came before it', (heading) => {
    const list = ['2 eggs', '1 cup milk']
    for (const recipe of [[...list, 'Whisk.'], [...list, 'Method', 'Whisk.'], ['Ingredients', ...list, 'Method', 'Whisk.']]) {
      expect(names(lines(heading, 'Great with coffee.', ...recipe))).toEqual(['eggs', 'milk'])
      // The servings are no list.
      expect(names(lines('Pancakes', '4 servings', heading, 'Great with coffee.', ...recipe))).toEqual(['eggs', 'milk'])
    }
    // No row gives an amount.
    expect(names(lines('Smoothie', heading, 'Great with coffee.', 'banana', 'spinach', 'Method', 'Blend.'))).toEqual(['banana', 'spinach'])
  })
})

describe('a cooking word that names a food', () => {
  const names = (text: string) => ingredientLines(text, 'Bagels').map((l) => l.name)
  const bagels = (line: string) =>
    ['Bagels', '2 bagels', line, '4 slices smoked salmon', '1 tbsp capers', 'Toast the bagels.', 'Spread the cream cheese.', 'Top with salmon.'].join('\n')
  const STEPS = ['Toast the bagels', 'Spread the cream cheese', 'Top with salmon']

  // With no amount and no heading it can't be told from a step, but the ingredients below it are kept.
  it.each(['Cream cheese', 'cream cheese, softened', 'Cream', 'Cream, to serve', 'Cream of tartar', 'Squeeze of lemon', 'Drizzle of honey'])(
    'starts no method: "%s"',
    (line) => {
      expect(names(bagels(line))).toEqual(['bagels', 'smoked salmon', 'capers'])
      expect(texts(bagels(line), 'Bagels')).toEqual([line, ...STEPS])
    },
  )

  it.each([
    ['200g cream cheese', 'cream cheese'],
    ['100ml cream', 'cream'],
    ['100ml cream, to serve', 'cream, to serve'],
    ['1 squeeze of lemon', 'squeeze of lemon'],
  ])('is a row after an amount: "%s"', (line, name) => {
    expect(names(bagels(line))).toEqual(['bagels', name, 'smoked salmon', 'capers'])
    expect(texts(bagels(line), 'Bagels')).toEqual(STEPS)
  })

  it.each(['Cream the butter and sugar', 'Cream butter and sugar', '1 Cream the butter and sugar'])('is still a verb in "%s"', (line) => {
    // No line below the start of the method is a row.
    expect(names(bagels(line))).toEqual(['bagels'])
    expect(texts(bagels(line), 'Bagels')).toEqual([line, '4 slices smoked salmon', '1 tbsp capers', ...STEPS])
  })
})

describe('no ingredient becomes the title, no byline becomes an ingredient', () => {
  const lines = (...l: string[]) => l.join('\n')

  it.each([
    [lines('2 eggs, chilled overnight', '1 cup milk', 'Whisk and fry.'), 'My recipe', ['milk'], ['2 eggs, chilled overnight', 'Whisk and fry']],
    [lines('1 banana.', 'blueberries', '1 cup milk', 'Blend.'), 'My recipe', ['milk'], ['1 banana', 'blueberries', 'Blend']],
    [lines('Salt.', 'flour', '2 eggs', 'Whisk.'), 'My recipe', ['eggs'], ['Salt', 'flour', 'Whisk']],
    [lines('The best breakfast ever.', 'Pancakes', '2 eggs', 'Whisk.'), 'Pancakes', ['eggs'], ['The best breakfast ever', 'Whisk']],
    [lines('my pancakes', '2 eggs', 'Whisk.'), 'my pancakes', ['eggs'], ['Whisk']],
    [
      lines('Pancakes', 'From my grandma', 'A quick and easy breakfast.', 'Ingredients', '2 eggs', 'Method', 'Stir.'),
      'Pancakes', ['eggs'], ['Stir'],
    ],
    [lines('Smoothie', 'banana', 'spinach', '1 cup milk', 'Method', 'Blend.'), 'Smoothie', ['banana', 'spinach', 'milk'], ['Blend']],
    [lines('Great with coffee.', 'salt to taste', '2 eggs', 'Method', 'Fry.'), 'My recipe', ['salt', 'eggs'], ['Fry']],
  ])('reads %j', (text, title, rows, steps) => {
    const filled = fillTitle('', text)
    expect(filled).toBe(title)
    expect(ingredientLines(text, titleLine(text, filled)).map((l) => l.name)).toEqual(rows)
    expect(texts(text, titleLine(text, filled))).toEqual(steps)
  })

  it.each(['30 minute chili', '20-min noodles', '5-minute pancakes'])('takes "%s" as a title', (title) => {
    expect(fillTitle('', lines(title, '2 eggs', 'Fry.'))).toBe(title)
  })

  it.each(['2 more minutes on low heat', '½ cup oats soaked overnight', '- 2 eggs, chilled overnight', '1. flour'])(
    'takes no title from or below "%s"',
    (line) => {
      expect(fillTitle('', lines(line, 'Pancakes', '2 eggs'))).toBe('My recipe')
    },
  )
})

describe('a typed title', () => {
  const lines = (...l: string[]) => l.join('\n')
  const names = (text: string, title?: string) => ingredientLines(text, title).map((l) => l.name)
  const flour = lines('flour', '2 eggs', '1 cup milk', 'Method', 'Whisk.')

  it('does not hide a bare first ingredient', () => {
    expect(names(flour, titleLine(flour, 'Crepes'))).toEqual(['flour', 'eggs', 'milk'])
    expect(texts(flour, titleLine(flour, 'Crepes'))).toEqual(['Whisk'])
  })

  it('leaves the first line as the title when none is typed', () => {
    expect(fillTitle('', flour)).toBe('flour')
    expect(names(flour, titleLine(flour, 'flour'))).toEqual(['eggs', 'milk'])
  })

  it('leaves out a heading that is not the typed title', () => {
    const text = lines('Pancakes', '2 eggs', '1 cup milk', 'Method', 'Whisk.')
    expect(names(text, titleLine(text, "Mum's pancakes"))).toEqual(['eggs', 'milk'])
  })

  it.each(['Makes about 12', 'Yield: about 2'])('makes no row of "%s"', (servings) => {
    const text = lines(servings, 'Pancakes', '2 eggs', 'Whisk.')
    expect(names(text, titleLine(text, fillTitle('', text)))).toEqual(['eggs'])
  })
})
