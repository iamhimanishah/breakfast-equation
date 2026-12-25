import { describe, expect, it } from 'vitest'
import { breakDown, EXAMPLE } from './breakdown'
import { fillTitle, ingredientRows, titleLine } from './prefill'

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
