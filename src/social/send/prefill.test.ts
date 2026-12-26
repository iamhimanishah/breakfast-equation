import { describe, expect, it } from 'vitest'
import { breakDown, EXAMPLE } from './breakdown'
import { fillTitle, ingredientRows, recipeSteps, refillTitle, titleLine } from './prefill'

describe('fillTitle', () => {
  it('keeps a typed title, trimmed', () => {
    expect(fillTitle('  Sunday eggs ', 'Pancakes\n2 eggs')).toBe('Sunday eggs')
  })

  it.each([
    ['', 'Pancakes\n2 eggs', 'Pancakes'],
    ['   ', '\n  Pancakes  \n2 eggs', 'Pancakes'],
    ['\u200B', 'Pancakes', 'Pancakes'],
    ['', 'Ingredients:\n\u200B\n2 eggs', 'My recipe'],
    ['', 'Serves 4\nPrep time: 5 min\nPancakes\n2 eggs', 'Pancakes'],
    ['', 'My favourite breakfast.\nPancakes\n2 eggs', 'Pancakes'],
    ['', '---\nPancakes\n2 eggs', 'Pancakes'],
    ['', '2 eggs\nblueberries', 'My recipe'],
    ['', 'a pinch of salt\n2 eggs', 'My recipe'],
    ['', '1 cup oats, soaked overnight\n2 eggs', 'My recipe'],
    ['', 'Step 1\nthe pan goes on', 'My recipe'],
    ['', 'Whisk the eggs\nthen wait', 'My recipe'],
    ['', 'Method\nthen wait', 'My recipe'],
    ['', 'Overnight oats\n1 cup oats', 'Overnight oats'],
    ['', 'My\tbest   pancakes', 'My best pancakes'],
    ['', 'ingredients', 'My recipe'],
  ])('fills %j from the first line of %j', (title, text, expected) => {
    expect(fillTitle(title, text)).toBe(expected)
  })

  it.each([
    ['Grandma and her very famous Sunday morning pancakes', 'Grandma and her very famous Sunday'],
    ['a'.repeat(40) + ' tail', 'a'.repeat(40)],
    ['a'.repeat(60), 'a'.repeat(40)],
    ['a'.repeat(39) + '🥞 tail', 'a'.repeat(39)],
  ])('cuts %j to 40 characters at a word boundary', (line, expected) => {
    expect(fillTitle('', line)).toBe(expected)
  })
})

describe('titleLine', () => {
  it.each([
    ['\nPasta night for two\nBoil it.', 'pasta NIGHT', 'Pasta night for two'],
    ['\nBoil the pasta well\nDrain it', 'boil the PASTA', 'boil the PASTA'],
    ['Ingredients\nPorridge oats', 'Porridge', 'Porridge'],
    ['My\tpancakes\n2 eggs', 'My pancakes', 'My\tpancakes'],
    ['2 eggs\nFry them.', 'Sunday eggs', 'Sunday eggs'],
    ['Best Ever Fluffy Pancakes\n2 eggs', 'pancake', 'Best Ever Fluffy Pancakes'],
    ["Mum's (easy) banana-bread\n2 eggs", 'Bread, bananas', "Mum's (easy) banana-bread"],
    // Not every word of the title is in the line.
    ['Chicken\n2 eggs', 'Chicken soup', 'Chicken soup'],
    ['Dal Tadka\n2 eggs', 'Dinner', 'Dinner'],
    ['Fluffy pancakes\n2 eggs', 'Pan', 'Pan'],
    ['Pancakes\n2 eggs', '\u{1F95E}!', '\u{1F95E}!'],
  ])('reads the title line of %j with the title %j', (text, title, expected) => {
    expect(titleLine(text, title)).toBe(expected)
  })
})

describe('ingredientRows', () => {
  const fields = (text: string, title = 'x') => ingredientRows(text, title).map(({ name, qty, unit }) => ({ name, qty, unit }))

  it('uses the hand-written rows for the example', () => {
    expect(fields(EXAMPLE.text, EXAMPLE.title)).toEqual(EXAMPLE.ingredients)
  })

  it('rounds the amount to 2 decimals and leaves it empty when there is none', () => {
    expect(fields('1/3 cup oats\n1/2 tsp salt\nblueberries')).toEqual([
      { name: 'oats', qty: '0.33', unit: 'cup' },
      { name: 'salt', qty: '0.5', unit: 'tsp' },
      { name: 'blueberries', qty: '', unit: '' },
    ])
  })

  it('cuts a long name to 80 characters', () => {
    expect(fields(`2 ${'b'.repeat(100)}`)[0].name).toBe('b'.repeat(80))
  })

  it('takes at most 40 rows, each with its own id', () => {
    const rows = ingredientRows(Array.from({ length: 45 }, (_, i) => `${i + 1} g flour`).join('\n'), 'x')
    expect(rows).toHaveLength(40)
    expect(new Set(rows.map((r) => r.id)).size).toBe(40)
  })

  it('gives one empty row when it finds none', () => {
    expect(fields('Whisk and fry.')).toEqual([{ name: '', qty: '', unit: '' }])
  })

  it('leaves out the line that is the title', () => {
    expect(fields('My pancakes\n2 eggs', 'My pancakes')).toEqual([{ name: 'eggs', qty: '2', unit: '' }])
  })
})

describe('title, rows and steps of one paste', () => {
  const lines = (...l: string[]) => l.join('\n')

  it.each([
    [lines('Ingredients', '1 cup oats', '1 cup milk', 'Method', 'Stir everything.'), '', 'My recipe', ['oats', 'milk'], ['Stir everything']],
    [lines('Ingredients', 'Porridge oats', '1 cup milk', 'Method', 'Stir.'), 'Porridge', 'Porridge', ['Porridge oats', 'milk'], ['Stir']],
    [lines('Granola', 'Ingredients', 'Granola', 'yogurt', 'Method', 'Serve.'), '', 'Granola', ['Granola', 'yogurt'], ['Serve']],
    [lines('2 eggs', '1 cup milk', 'Whisk and fry.'), '', 'My recipe', ['eggs', 'milk'], ['Whisk and fry']],
    [lines('Pancakes (serves 4)', '2 eggs', '1 cup milk', 'Whisk and fry.'), '', 'Pancakes (serves 4)', ['eggs', 'milk'], ['Whisk and fry']],
    ['Heat the oven. Bake the fish for 20 minutes.', '', 'My recipe', [''], ['Heat the oven', 'Bake the fish for 20 minutes']],
    [lines('My pancakes', '2 eggs', '1 cup milk', 'Heat a pan. Serve.'), '', 'My pancakes', ['eggs', 'milk'], ['Heat a pan', 'Serve']],
  ])('reads %j', (text, typed, title, rows, steps) => {
    expect(fillTitle(typed, text)).toBe(title)
    expect(ingredientRows(text, title).map((r) => r.name)).toEqual(rows)
    expect(breakDown(text, titleLine(text, title)).map((s) => s.text)).toEqual(steps)
  })

  it('cuts a long name without leaving half an emoji', () => {
    expect(ingredientRows(`2 ${'b'.repeat(79)}\u{1F95E}`, 'x')[0].name).toBe('b'.repeat(79))
  })
})

describe('a filled-in title once the text has changed', () => {
  const lines = (...l: string[]) => l.join('\n')
  const PANCAKES = ['Fluffy pancakes', 'flour', '2 eggs', '1 cup milk', 'Method', 'Whisk and fry.']
  const OMELET = lines('Cheese omelet', '3 eggs', 'Whisk and fry.')

  it.each([
    ['another recipe', lines(...PANCAKES), OMELET, 'Cheese omelet'],
    ['another recipe, after one with no title line', lines('2 eggs', 'Whisk and fry.'), OMELET, 'Cheese omelet'],
    ['a corrected title line', lines('Flufy pancakes', '2 eggs'), lines('Fluffy pancakes', '2 eggs'), 'Fluffy pancakes'],
    ['a recipe with no title line', lines(...PANCAKES), lines('3 eggs', 'Whisk and fry.'), 'Fluffy pancakes'],
  ])('to %s', (_what, before, text, title) => {
    expect(refillTitle(fillTitle('', before), text, before)).toBe(title)
  })

  it('gives way to another recipe after its own line was taken out', () => {
    expect(refillTitle('Fluffy pancakes', OMELET, lines(...PANCAKES.slice(1)))).toBe('Cheese omelet')
  })

  // People take the title line out once it is in the title field. The line below it is no title then.
  it.each([
    [PANCAKES],
    [['Fluffy pancakes', 'By Jane Doe', 'Ingredients', '2 eggs', 'Method', 'Whisk.']],
    [['Fluffy pancakes', 'For the sauce', '2 eggs', 'Whisk.']],
    [['Fluffy pancakes', '▢ flour', '▢ 2 eggs', 'Whisk.']],
    [['2 eggs', 'flour', 'Berries', 'Whisk.']],
    [EXAMPLE.text.split('\n')],
  ])('stays whichever lines are taken out of %j', (all) => {
    const before = lines(...all)
    const title = fillTitle('', before)
    for (let kept = 1; kept < 2 ** all.length; kept++) {
      const text = lines(...all.filter((_, i) => kept & (1 << i)))
      expect(refillTitle(title, text, before), text).toBe(title)
    }
  })
})

describe("the paste's own title under a shorter typed one", () => {
  const lines = (...l: string[]) => l.join('\n')

  it.each([
    [
      'Pancakes',
      lines('Best Ever Fluffy Pancakes', '2 cups flour', '1 cup milk', 'Mix everything.', 'Cook on a griddle.', 'Serve.'),
      ['flour', 'milk'], ['Mix everything', 'Cook on a griddle', 'Serve'],
    ],
    [
      'banana bread',
      lines('Easy Banana Bread', 'Serves 8', '', '3 ripe bananas', '2 cups flour', '', 'Mash the bananas. Mix in the flour. Bake for 50 minutes.'),
      ['ripe bananas', 'flour'], ['Mash the bananas', 'Mix in the flour', 'Bake for 50 minutes'],
    ],
    ['Pancake', lines('fluffy pancakes', '2 eggs', 'Whisk and fry.'), ['eggs'], ['Whisk and fry']],
  ])('is neither a row nor a step under %j', (title, text, rows, steps) => {
    expect(ingredientRows(text, title).map((r) => r.name)).toEqual(rows)
    expect(recipeSteps(text, title).map((s) => s.text)).toEqual(steps)
  })
})

describe('a box to tick before each line', () => {
  const read = (text: string) => {
    const title = fillTitle('', text)
    return {
      title,
      rows: ingredientRows(text, title).map(({ qty, unit, name }) => [qty, unit, name].filter(Boolean).join(' ')),
      steps: recipeSteps(text, title).map((s) => s.text),
    }
  }

  it.each(['▢ ', '☐ ', '□ ', '▢', '  ▢\u00A0'])('%j is read as a bullet', (box) => {
    const ticked = (...l: string[]) => l.map((line) => box + line)
    const text = [
      'Overnight Oats', 'Ingredients', ...ticked('3 cups oats', '2 cups milk', 'honey'),
      'Instructions', ...ticked('Mix the oats and milk.', 'Chill overnight.'),
    ].join('\n')
    expect(read(text)).toEqual({
      title: 'Overnight Oats',
      rows: ['3 cup oats', '2 cup milk', 'honey'],
      steps: ['Mix the oats and milk', 'Chill overnight'],
    })
  })

  it('needs no headings', () => {
    expect(read('▢ 2 eggs\n▢ 1 cup milk\nWhisk and fry.')).toEqual({ title: 'My recipe', rows: ['2 eggs', '1 cup milk'], steps: ['Whisk and fry'] })
  })

  it('can be on a line of its own', () => {
    expect(read('Granola\nIngredients\n▢\nGranola\n▢\nyogurt\nMethod\n▢\nServe.')).toEqual({ title: 'Granola', rows: ['Granola', 'yogurt'], steps: ['Serve'] })
  })

  it('stays in a paste that is kept whole', () => {
    const paste = '▢ 2 eggs\n▢ 1 cup milk'
    expect(read(paste)).toEqual({ title: 'My recipe', rows: ['2 eggs', '1 cup milk'], steps: [paste] })
  })
})

describe('a dish name that opens with a cooking word', () => {
  const lines = (...l: string[]) => l.join('\n')
  const roast = lines('Roast chicken', '1 chicken', '2 tbsp oil', 'Rub the oil on. Roast for 1 hour.')
  const toast = lines('Toast with jam', '2 slices bread', '1 tbsp jam')
  const rowsAndSteps = (text: string, title: string) => ({
    rows: ingredientRows(text, title).map((r) => r.name),
    steps: breakDown(text, titleLine(text, title)).map((s) => s.text),
  })

  it.each([
    [toast, '', 'Toast with jam', ['bread', 'jam'], [toast]],
    [roast, '', 'Roast chicken', ['chicken', 'oil'], ['Rub the oil on', 'Roast for 1 hour']],
    [roast, 'Roast chicken', 'Roast chicken', ['chicken', 'oil'], ['Rub the oil on', 'Roast for 1 hour']],
    [
      lines('Cream cheese frosting', 'Ingredients', '200 g cream cheese', '100 g sugar', 'Method', 'Beat until smooth.'),
      '', 'Cream cheese frosting', ['cream cheese', 'sugar'], ['Beat until smooth'],
    ],
    [
      lines('Stir fry noodles', 'Serves 2', '200 g noodles', '1 tbsp soy sauce', 'Fry the noodles.'),
      '', 'Stir fry noodles', ['noodles', 'soy sauce'], ['Fry the noodles'],
    ],
  ])('is the title of %j', (text, typed, title, rows, steps) => {
    expect(fillTitle(typed, text)).toBe(title)
    expect(rowsAndSteps(text, title)).toEqual({ rows, steps })
  })

  it.each([
    ['Toast the bread', lines('Toast the bread', '2 eggs', 'Fry the eggs')],
    ['Preheat oven to 180C', lines('Preheat oven to 180C', '2 eggs', 'Whisk and bake.')],
    // One line for each condition of a name.
    ['- Roast chicken', lines('- Roast chicken', '2 eggs', 'Fry.')],
    ['Roast chicken.', lines('Roast chicken.', '2 eggs', 'Fry.')],
    ['Roast chicken for 2', lines('Roast chicken for 2', '2 eggs', 'Fry.')],
    ['Chill overnight', lines('Chill overnight', '2 eggs', 'Fry.')],
    ['Bake at gas mark degrees', lines('Bake at gas mark degrees', '2 eggs', 'Fry.')],
    ['Roast chicken with lemon and thyme butter', lines('Roast chicken with lemon and thyme butter', '2 eggs', 'Fry.')],
    ['Roast chicken', lines('Roast chicken', 'Fry the eggs.', '2 eggs')],
    ['Roast chicken', lines('Pasta night', 'Roast chicken', '2 eggs', 'Fry.')],
  ])('%j is not one in %j', (line, text) => {
    expect(fillTitle('', text)).not.toBe(line)
  })

  it('leaves the steps of an instruction first line as they were', () => {
    const text = lines('Toast the bread', '2 eggs', 'Fry the eggs')
    expect(rowsAndSteps(text, fillTitle('', text)).steps).toContain('Toast the bread')
  })

  it('is left out of the steps only when passed as the title', () => {
    expect(breakDown(roast).map((s) => s.text)[0]).toBe('Roast chicken')
  })

  // It shows as a step there, so that no line is lost.
  it.each([
    [
      lines('Toast with jam', '2 slices bread', '1 tbsp jam', '', 'Toast the bread.', 'Spread the jam.'),
      ['bread', 'jam'], ['Toast with jam', 'Toast the bread', 'Spread the jam'],
    ],
    [roast, ['chicken', 'oil'], ['Roast chicken', 'Rub the oil on', 'Roast for 1 hour']],
    [
      lines('Stir fry noodles', 'Serves 2', '200 g noodles', '1 tbsp soy sauce', 'Fry the noodles.'),
      ['noodles', 'soy sauce'], ['Stir fry noodles', 'Fry the noodles'],
    ],
  ])('starts no method under another title, so the ingredients stay rows: %j', (text, rows, steps) => {
    expect(rowsAndSteps(text, 'Breakfast for Maya')).toEqual({ rows, steps })
  })

  it('is found below time metadata that opens with a cooking word', () => {
    expect(fillTitle('', lines('Cook time: 5 min', 'Pancakes', '2 eggs'))).toBe('Pancakes')
    expect(fillTitle('', lines('Cook time: 5 min', 'Roast chicken', '1 chicken'))).toBe('Roast chicken')
  })
})
