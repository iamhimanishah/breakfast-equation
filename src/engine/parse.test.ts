import { describe, expect, it } from 'vitest'
import { parseLine, parseRecipe } from './parse.ts'

describe('parseLine amounts', () => {
  it.each([
    ['40 g rolled oats', 40, 'g', 'rolled oats'],
    ['1.5 cups soy milk', 1.5, 'cup', 'soy milk'],
    ['1/2 tsp vanilla', 0.5, 'tsp', 'vanilla'],
    ['1 1/2 cups soy milk', 1.5, 'cup', 'soy milk'],
    ['½ cup blueberries', 0.5, 'cup', 'blueberries'],
    ['1½ tbsp honey', 1.5, 'tbsp', 'honey'],
    ['1 ¼ cups oats', 1.25, 'cup', 'oats'],
    ['a pinch of salt', 1, 'pinch', 'salt'],
    ['pinch of salt', 1, 'pinch', 'salt'],
    ['an apple', 1, '', 'apple'],
    ['2 bananas', 2, '', 'bananas'],
    ['1 medium banana', 1, 'medium', 'banana'],
    ['15g almonds', 15, 'g', 'almonds'],
    ['2 Tablespoons chia seeds', 2, 'tbsp', 'chia seeds'],
    ['1 T tahini', 1, 'tbsp', 'tahini'],
    ['1 t cinnamon', 1, 'tsp', 'cinnamon'],
    ['8 fl oz milk', 8, 'fl oz', 'milk'],
    ['8 fluid ounces milk', 8, 'fl oz', 'milk'],
    ['1 lb strawberries', 1, 'lb', 'strawberries'],
    ['250 ml soy milk', 250, 'ml', 'soy milk'],
    ['0.25 l milk', 250, 'ml', 'milk'],
    ['1 shot espresso', 1, 'shot', 'espresso'],
    ['2 slices whole wheat bread', 2, 'slice', 'whole wheat bread'],
    ['1 scoop pea protein', 1, 'scoop', 'pea protein'],
    ['1-1/2 cups soy milk', 1.5, 'cup', 'soy milk'],
    ['1 c. flour', 1, 'cup', 'flour'],
  ])('%s', (raw, amount, unit, name) => {
    const line = parseLine(raw)
    expect(line).toMatchObject({ amount, unit, name })
  })

  it('takes the midpoint of a range and says so', () => {
    for (const raw of ['2-3 tbsp maple syrup', '2 to 3 tbsp maple syrup', '2–3 tbsp maple syrup']) {
      const line = parseLine(raw)
      expect(line).toMatchObject({ amount: 2.5, unit: 'tbsp', name: 'maple syrup' })
      expect(line.assumptions).toEqual(['maple syrup: 2 to 3 tbsp given; used 2.5'])
    }
  })
})

describe('parseLine edge cases from review', () => {
  it('does not read a falling pair as a range', () => {
    const line = parseLine('3-2 tbsp honey')
    expect(line.assumptions).toEqual([])
    expect(line.amount).toBe(3)
  })

  it('keeps a second measure after a slash as a note', () => {
    expect(parseLine('1 cup/240ml soy milk')).toMatchObject({ amount: 1, unit: 'cup', name: 'soy milk', notes: ['240ml'] })
  })

  it('reads trailing ", optional" and more preparation words', () => {
    expect(parseLine('1 tbsp honey, optional')).toMatchObject({ name: 'honey', optional: true })
    expect(parseLine('2 eggs, beaten')).toMatchObject({ name: 'eggs', notes: ['beaten'] })
    expect(parseLine('1 apple, cored')).toMatchObject({ name: 'apple', notes: ['cored'] })
    expect(parseLine('15 g walnuts, finely chopped')).toMatchObject({ name: 'walnuts', notes: ['finely chopped'] })
    expect(parseLine('1 tbsp maple syrup, plus extra to serve')).toMatchObject({ name: 'maple syrup' })
  })

  it('says when a "plus" phrase with an amount is not counted', () => {
    const line = parseLine('1/2 cup rolled oats, plus 2 tbsp for topping')
    expect(line).toMatchObject({ amount: 0.5, unit: 'cup', name: 'rolled oats' })
    expect(line.assumptions).toEqual(['rolled oats: "plus 2 tbsp for topping" is not counted; add it as its own line to count it'])
    expect(parseLine('1 tbsp maple syrup, plus more to serve').assumptions).toEqual([])
  })

  it('reads "lightly beaten" and a bare "c" before a slash', () => {
    expect(parseLine('2 eggs, lightly beaten')).toMatchObject({ name: 'eggs', notes: ['lightly beaten'] })
    expect(parseLine('1 c/240ml milk')).toMatchObject({ amount: 1, unit: 'cup', name: 'milk' })
  })

  it('drops "or to taste" cleanly', () => {
    expect(parseLine('1 tbsp maple syrup, or to taste')).toMatchObject({ name: 'maple syrup' })
  })
})

describe('parseLine names and notes', () => {
  it('keeps a parenthetical after the unit as a note', () => {
    expect(parseLine('6 tbsp (90 ml) soy or dairy milk')).toMatchObject({
      amount: 6,
      unit: 'tbsp',
      name: 'soy or dairy milk',
      notes: ['90 ml'],
    })
  })

  it('moves parentheticals and trailing comma phrases in the name to notes', () => {
    expect(parseLine('40 g rolled oats (half blended into flour)')).toMatchObject({
      name: 'rolled oats',
      notes: ['half blended into flour'],
    })
    expect(parseLine('1 cup strawberries, chopped')).toMatchObject({ name: 'strawberries', notes: ['chopped'] })
  })

  it('keeps commas between foods in a list of foods', () => {
    expect(parseLine('100 g mixed blueberries, blackberries and raspberries (frozen is fine)')).toMatchObject({
      name: 'mixed blueberries, blackberries and raspberries',
      notes: ['frozen is fine'],
    })
  })

  it('strips bullets and numbering', () => {
    expect(parseLine('- 1 tbsp cocoa')).toMatchObject({ amount: 1, unit: 'tbsp', name: 'cocoa' })
    expect(parseLine('• 1 tbsp cocoa').name).toBe('cocoa')
    expect(parseLine('3. 1 tbsp cocoa').name).toBe('cocoa')
    expect(parseLine('3) 1 tbsp cocoa').name).toBe('cocoa')
  })

  it('flags optional lines', () => {
    expect(parseLine('1 tbsp honey (optional)')).toMatchObject({ name: 'honey', optional: true, notes: ['optional'] })
    expect(parseLine('optional: 1 tbsp honey')).toMatchObject({ amount: 1, name: 'honey', optional: true })
  })

  it('keeps a line with no amount, with no amount', () => {
    expect(parseLine('salt to taste')).toMatchObject({ amount: undefined, unit: '', name: 'salt', notes: ['to taste'] })
    expect(parseLine('Fresh mint')).toMatchObject({ amount: undefined, name: 'Fresh mint' })
  })
})

describe('parseRecipe', () => {
  it('reads a title with servings, skips headings and blank lines', () => {
    const r = parseRecipe('Cocoa tri berry baked oats (serves 4)\n\nIngredients:\n160 g rolled oats\n4 tbsp cocoa\n')
    expect(r.title).toBe('Cocoa tri berry baked oats')
    expect(r.servings).toBe(4)
    expect(r.lines.map((l) => l.name)).toEqual(['rolled oats', 'cocoa'])
  })

  it.each([
    ['Serves 2', 2],
    ['Serves: 3', 3],
    ['makes 6 servings', 6],
    ['4 servings', 4],
    ['Yield: 8', 8],
  ])('reads servings from "%s"', (text, servings) => {
    const r = parseRecipe(`${text}\n1 cup oats`)
    expect(r.servings).toBe(servings)
    expect(r.lines).toHaveLength(1)
  })

  it('stops at the directions', () => {
    const r = parseRecipe('1 cup oats\n1 banana\n\nDirections\n1. Mash the banana.\n2. Bake 20 minutes.')
    expect(r.lines.map((l) => l.name)).toEqual(['oats', 'banana'])
    expect(parseRecipe('1 cup oats\nMethod:\nStir.').lines).toHaveLength(1)
  })

  it('does not stop at lines that only start with a heading word, and skips time labels', () => {
    const r = parseRecipe(
      'Overnight oats\nPreparation: 5 minutes\nPrep time: 5 min\nCook time 10 minutes\n1 cup oats\nTo make the topping:\n1 tbsp honey',
    )
    expect(r.title).toBe('Overnight oats')
    expect(r.lines.map((l) => l.name)).toEqual(['oats', 'honey'])
  })

  it('skips time labels after a bullet, with "about", and "Ready in", but still reads servings', () => {
    const r = parseRecipe(
      'Overnight oats\n- Prep time: 5 min\nTotal time: about 15 min\nReady in 15 minutes\n• Ready in about 1 hour\nTotal: 2 servings\n1 cup oats',
    )
    expect(r.title).toBe('Overnight oats')
    expect(r.servings).toBe(2)
    expect(r.lines.map((l) => l.name)).toEqual(['oats'])
  })

  it('never takes a time label that gives servings as the title', () => {
    const r = parseRecipe('Prep time: 10 min, serves 4\n1 cup oats')
    expect(r.title).toBeUndefined()
    expect(r.servings).toBe(4)
  })

  it('still reads the title on the line after a time label that gives servings', () => {
    for (const first of ['Prep time: 10 min, serves 4', 'Total: 4 servings']) {
      const r = parseRecipe(`${first}\nOvernight oats\n1 cup oats`)
      expect(r, first).toMatchObject({ title: 'Overnight oats', servings: 4 })
      expect(r.lines.map((l) => l.name)).toEqual(['oats'])
    }
  })

  it('keeps ingredient lines that only start like a time label', () => {
    const r = parseRecipe('40 g rolled oats\nReady-made granola, 1 cup\nRest of the milk, 1 cup')
    expect(r.lines.map((l) => l.raw)).toEqual(['40 g rolled oats', 'Ready-made granola, 1 cup', 'Rest of the milk, 1 cup'])
  })

  it('reads decimal servings whole and ignores zero', () => {
    expect(parseRecipe('Serves 1.5\n1 cup oats').servings).toBe(1.5)
    expect(parseRecipe('1.5 servings\n1 cup oats').servings).toBe(1.5)
    expect(parseRecipe('Serves 0\n1 cup oats').servings).toBeUndefined()
    expect(parseRecipe(`Serves ${'9'.repeat(309)}\n1 cup oats`).servings).toBeUndefined()
  })

  it('stops at a Notes heading', () => {
    expect(parseRecipe('1 cup oats\nNotes\nUse any milk.').lines.map((l) => l.name)).toEqual(['oats'])
    expect(parseRecipe('1 cup oats\nTips:\nUse any milk.').lines.map((l) => l.name)).toEqual(['oats'])
  })

  it('treats the first amount-less line as the title only when it comes first', () => {
    const r = parseRecipe('1 cup oats\nsalt to taste')
    expect(r.title).toBeUndefined()
    expect(r.lines.map((l) => l.name)).toEqual(['oats', 'salt'])
  })

  it('handles Windows line endings', () => {
    expect(parseRecipe('1 cup oats\r\n1 banana\r\n').lines).toHaveLength(2)
  })
})
