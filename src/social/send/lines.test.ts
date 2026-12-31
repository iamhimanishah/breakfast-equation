import { describe, expect, it } from 'vitest'
import { linesOf } from './lines'
import { fillTitle, ingredientRows, recipeSteps, refillTitle } from './prefill'

const lines = (...l: string[]) => l.join('\n')

/** What the page makes of a paste: the title, the rows as text, and the steps. */
function read(text: string, typed = '') {
  const title = fillTitle(typed, text)
  return {
    title,
    rows: ingredientRows(text, title).map(({ qty, unit, name }) => [qty, unit, name].filter(Boolean).join(' ')),
    steps: recipeSteps(text, title).map((s) => s.text),
  }
}

type Parts = { title?: string; ingredients?: string; rows?: string[]; method?: string; steps?: string[]; end?: string[] }
const ROWS = ['1 banana', '2 eggs', '30 g oats']
const STEPS = ['Mash the banana.', 'add the eggs and oats', 'Fry until golden.']

/** One recipe, with some of its parts written another way. */
const paste = ({ title = 'Banana pancakes', ingredients = 'Ingredients', rows = ROWS, method = 'Method', steps = STEPS, end = [] }: Parts = {}) =>
  lines(title, '', ingredients, ...rows, '', method, ...steps, ...end)

const PLAIN = { title: 'Banana pancakes', rows: ROWS, steps: ['Mash the banana', 'add the eggs and oats', 'Fry until golden'] }

it('reads the plain recipe', () => {
  expect(read(paste())).toEqual(PLAIN)
})

describe('round 3 cases', () => {
  it.each(['Macros per serving', 'Nutrition per serving', 'Nutrition (per serving)', '*Tips*'])('a Notes heading above the list keeps the list: %j', (notes) => {
    expect(read(lines('Banana pancakes', notes, 'Protein: 20g', '', ...['Ingredients', ...ROWS], '', 'Method', ...STEPS))).toEqual(PLAIN)
  })

  it.each(['How to make it vegan', 'How to make ahead', 'Directions for freezing', 'How to cook in an air fryer:', 'Instructions for reheating'])(
    'a late %j keeps the method above it',
    (late) => {
      const { rows, steps } = read(lines('Banana pancakes', '', 'Ingredients', ...ROWS, '', ...STEPS, late, 'Use tofu instead.'))
      expect(rows).toEqual(ROWS)
      expect(steps.slice(0, 3)).toEqual(PLAIN.steps)
    },
  )


  it.each([
    [['In a large bowl, beat the eggs with the milk.', 'Then fold in the flour.', 'Once a pan is hot, fry ladlefuls until golden.', ''], 'How to make it vegan', 'Use oat milk and flax eggs.'],
    [['1. In a bowl, whisk the eggs and milk.', '2. In a hot pan, cook until golden.'], 'How to make ahead', 'Freeze them in a bag.'],
    [['Pressure cook the dal for 3 whistles.', 'Temper cumin in hot ghee and mix in.'], 'How to make it in an Instant Pot', 'Cook on high for 10 minutes.'],
  ])('a late part heading keeps a method whose steps open with other words: %j', (method, late, after) => {
    const { rows, steps } = read(lines('Pancakes', '*Ingredients*', '• 2 eggs', '• 1 cup milk', '', ...method, late, after))
    expect(rows).toEqual(['2 eggs', '1 cup milk'])
    expect(steps.length).toBeGreaterThanOrEqual(method.filter(Boolean).length + 1)
    for (const step of method.filter(Boolean)) expect(steps.join(' / ')).toContain(step.replace(/^(?:👉 |\d\. )/u, '').replace(/\.$/, ''))
  })

  // Bulleted steps under the list with no Method heading read as rows, as on main (HIM-228). The heading adds nothing to that.
  it('a late part heading changes nothing above it', () => {
    const above = ['Pancakes', '*Ingredients*', '• 2 eggs', '• 1 cup milk', '', '👉 In a bowl, whisk eggs and milk', '👉 Once smooth, cook on a hot pan']
    const without = read(lines(...above))
    const withIt = read(lines(...above, '*How to make them vegan*', '👉 Swap in oat milk'))
    expect(withIt.rows.slice(0, without.rows.length)).toEqual(without.rows)
    // With no steps found, both fall back to one step holding the whole paste.
    expect(withIt.steps).toHaveLength(without.steps.length)
  })

  it.each([
    ['Pancakes', '2 eggs', '1 cup flour', 'Whisk the eggs. Fry.', 'Ingredients for the syrup', '1 cup sugar', 'Method for the syrup', 'Boil the sugar.'],
    ['Chicken tikka', '500 g chicken', '1 cup yogurt', 'Mix the yogurt and spices.', 'Marinate the chicken for 2 hours.', 'Grill until charred.', 'Ingredients for the sauce', '2 tomatoes', 'Method for the sauce', 'Simmer the tomatoes.'],
    ['Pancakes', 'Preheat the oven to 180C.', 'Ingredients', '2 eggs', 'How to make the pancakes', 'Whisk and bake.'],
  ])('a part method line loses no step above it: %j', (...paste) => {
    const steps = read(lines(...paste)).steps.join(' / ')
    for (const step of paste.filter((l) => /^(?:Whisk|Fry|Mix|Marinate|Grill|Simmer|Boil|Preheat)/.test(l))) {
      for (const sentence of step.split(/(?<=\.) /)) expect(steps).toContain(sentence.replace(/\.$/, ''))
    }
  })



  it('a sentence in the first list ends no list above the Method heading', () => {
    expect(read(lines('Pancakes', 'Ingredients', '2 eggs', 'Season to taste.', '1 cup milk', 'Method', 'Whisk and fry.'))).toMatchObject({
      rows: ['2 eggs', 'Season', '1 cup milk'], steps: ['Whisk and fry'],
    })
  })


  // A recipe in two parts is read as before this change: the first list gives the rows, and every
  // step of both parts stays a step. The second list is left to the sender (HIM-231).
  it.each([
    [['Pancakes', 'Ingredients', '2 eggs', '', 'Whisk and fry.', 'Ingredients for the syrup', '1 cup sugar', 'Method for the syrup', 'Boil it.'], ['2 eggs'], ['Whisk and fry', 'Boil it']],
    [['Carrot cake', 'Ingredients', '250g flour', '3 eggs', 'Method', '1. Mix the dry ingredients.', '2. Bake at 180C for 40 minutes.', '', 'Ingredients for the frosting', '200g cream cheese',
      'Roast peppers from a jar, 100g', '', 'How to make the frosting', '1. Beat the butter and cream cheese.', '2. Sift in the sugar and beat until smooth.'],
      ['250 g flour', '3 eggs'], ['Mix the dry ingredients', 'Bake at 180C for 40 minutes', 'Beat the butter and cream cheese', 'Sift in the sugar and beat until smooth']],
    [['Carrot cake', 'Ingredients', '250g flour', 'Method', 'Mix and bake.', 'Ingredients for the frosting', '200g cream cheese', 'How to make the frosting', 'Whisk everything together', 'Spread over the cake'],
      ['250 g flour'], ['Mix and bake', 'Whisk everything together', 'Spread over the cake']],
    [['Rice', '[10:32, 25/12/2026] Mum: Ingredients', '1 cup rice', '[10:32, 25/12/2026] Mum: Method', 'Boil the rice.', '[10:33, 25/12/2026] Mum: Ingredients for the tadka', '1 tbsp ghee',
      '[10:33, 25/12/2026] Mum: How to make the tadka', 'Heat ghee, add jeera'], ['1 cup rice'], ['Boil the rice', 'Heat ghee, add jeera']],
    [['Carrot cake', '*Ingredients*', '• 250g flour', '*Method*', '👉 Mix and bake for 40 minutes', '*Ingredients for the frosting*', '• 200g cream cheese', '• Warm milk, 2 tbsp',
      '*How to make the frosting*', '👉 Beat everything together'], ['250 g flour'], ['Mix and bake for 40 minutes', 'Beat everything together']],
    [['Cake', 'Ingredients for the cake', '2 eggs', 'Method for the cake', 'Whisk and bake.', 'Ingredients for the frosting', '1 cup butter', 'How to make the frosting', 'Beat it.'],
      ['2 eggs'], ['Whisk and bake', 'Beat it']],
    [['Cake', 'Ingredients', '2 eggs', 'Method', 'Whisk and bake.', 'Ingredients', '1 cup butter', 'Method', 'Beat it.'], ['2 eggs'], ['Whisk and bake', 'Beat it']],
    [['Carrot cake', 'Ingredients', '250g flour', '3 eggs', 'Method', 'Mix and bake for 40 minutes.', 'Ingredients (frosting)', '200g cream cheese', '100g icing sugar', 'How to make the frosting',
      'Beat the cream cheese and sugar.', 'Spread over the cake.'], ['250 g flour', '3 eggs'], ['Mix and bake for 40 minutes', 'Beat the cream cheese and sugar', 'Spread over the cake']],
    [['Cake', 'Ingredients', '2 eggs', 'Method', 'Whisk and bake.', 'Ingredients -', '1 cup butter', 'Beat it until pale.'], ['2 eggs'], ['Whisk and bake', 'Beat it until pale']],
    [['Cake', 'Ingredients', '2 eggs', 'Method', 'Whisk and bake.', 'Ingredients (for the syrup):', '1 cup sugar', 'Boil the sugar.'], ['2 eggs'], ['Whisk and bake', 'Boil the sugar']],
    [['Cake', 'Method', '1. Whisk the eggs.', '2. Fold in the flour.', 'What you need:', '1 cake tin', '3. Bake.'], [''], ['Whisk the eggs', 'Fold in the flour', 'Bake']],
  ])('a recipe in two parts keeps every step and takes rows from the first list: %j', (paste, rows, steps) => {
    const read2 = read(lines(...paste))
    expect(read2.rows).toEqual(rows)
    for (const step of steps) expect(read2.steps).toContain(step)
  })

  it.each([
    ['Protein overnight oats', "Here's how to make it", 'Ingredients', '- 50g oats', '- 200ml milk', 'Method', 'Mix and chill overnight.'],
    ['𝗣𝗿𝗼𝘁𝗲𝗶𝗻 𝗼𝗮𝘁𝘀 🥣', 'Here\u2019s how to make it 👇', '🛒 Ingredients', '🥣 50g oats', '🥛 200ml milk', '👩🏽\u200d🍳 Method', '1️⃣ Mix and chill overnight'],
    ['Oats', '[10:32, 25/12/2026] Mum: How to make it:', 'Ingredients', '50g oats', '200ml milk', 'Method', 'Mix and chill overnight.'],
    ['Oats', "Here's how:", 'Ingredients (serves 4)', '50g oats', '200ml milk', 'Method', 'Mix and chill overnight.'],
  ])('a "how to make it" line above the Ingredients heading keeps every ingredient: %j', (...paste) => {
    expect(read(lines(...paste))).toMatchObject({ rows: ['50 g oats', '200 ml milk'], steps: ['Mix and chill overnight'] })
  })

  it('a "how to make it" line right above a list with no heading keeps it a list', () => {
    // The line itself stays a step, as on main.
    const { rows, steps } = read(lines('Oats', 'Here\u2019s how to make it 👇', '🥣 50g oats', '🥛 200ml milk', '', 'Mix and chill overnight.'))
    expect(rows).toEqual(['50 g oats', '200 ml milk'])
    expect(steps).toContain('Mix and chill overnight')
  })

  it.each([
    [['Oats', "Here's how:", '1. Mix the oats and milk.', '2. Chill overnight.'], ['Mix the oats and milk', 'Chill overnight']],
    [['Oats', 'How to make it:', '5 minutes to mix, then chill.'], ['5 minutes to mix, then chill']],
  ])('a "how to make it" line above numbered or timed steps keeps every step: %j', (paste, steps) => {
    // The line itself may show as a step too, as on main.
    for (const step of steps) expect(read(lines(...paste)).steps).toContain(step)
  })

  it.each([
    [['Carrot cake', '200g flour', '150g sugar', '2 carrots, grated', '', 'How to make it:', 'Preheat oven to 180C.', 'In goes the carrot.', 'Bake 40 minutes.', '',
      'Ingredients for the frosting:', '200g cream cheese', '50g butter', '', 'Method for the frosting:', 'Beat the butter and cream cheese.'],
      ['Preheat oven to 180C', 'In goes the carrot', 'Bake 40 minutes', 'Beat the butter and cream cheese']],
    [['🥕 Carrot cake 🥕', '🌾 200g flour', '🥕 2 carrots, grated', '', '👩\u200d🍳 Here\u2019s how:', '1️⃣ Preheat oven to 180C', '2️⃣ In goes the carrot', '3️⃣ Into the oven for 40 minutes', '',
      '🧁 Ingredients for the frosting:', '200g cream cheese', 'How to make the frosting:', 'Beat the butter and cream cheese.'],
      ['Preheat oven to 180C', 'In goes the carrot', 'Into the oven for 40 minutes', 'Beat the butter and cream cheese']],
  ])('a "how to make it" line between the rows and the steps keeps every step: %j', (paste, steps) => {
    const read2 = read(lines(...paste))
    for (const step of steps) expect(read2.steps).toContain(step)
    expect(read2.rows).not.toContain('200 g cream cheese')
  })

  it('keeps a line with no cooking verb below the rows, above a bare second Ingredients heading too', () => {
    const { steps } = read(lines('Carrot cake', '200g flour', '2 carrots, grated', '', 'How to make it:', 'Preheat oven to 180C.', 'In goes the carrot.', '', 'Ingredients', '200g cream cheese', 'Beat it.'))
    expect(steps).toContain('In goes the carrot')
  })

  it('a tool list below "Here\'s how:" gives no rows', () => {
    const { rows, steps } = read(lines('Smoothie', '1 banana', '200ml milk', '', "Here's how:", 'Blend until smooth.', '', 'What you need', '1 blender', '2 glasses'))
    expect(rows).toEqual(['1 banana', '200 ml milk'])
    expect(steps).toContain('Blend until smooth')
  })

  it('"How to make it:" below a list with no amounts keeps the steps after it', () => {
    const { steps } = read(lines('Carrot cake', 'Ingredients', 'Flour', 'Sugar', '', 'How to make it:', 'Mix and bake.', '', 'Ingredients for the frosting:', 'Cream cheese', 'Beat it.'))
    expect(steps).toContain('Mix and bake')
    expect(steps).toContain('Beat it')
  })

  it.each(['Calories: 520', '520 kcal'])('a calorie line next to a nutrient line is no ingredient: %j', (calories) => {
    expect(read(lines('Chicken bowl', 'Ingredients', '200g chicken', '1 cup rice', '', calories, 'Protein: 45g', '', 'Method', 'Cook it all.')).rows).toEqual(['200 g chicken', '1 cup rice'])
  })

  it('a block of macros under the list is no ingredients', () => {
    expect(read(paste({ rows: [...ROWS, 'Protein: 45g', 'Carbs: 60g', 'Fat: 12g'] }))).toEqual(PLAIN)
    expect(read(paste({ rows: [...ROWS, 'Protein: 45g, Carbs: 60g'] }))).toEqual(PLAIN)
  })
})

it('leaves plain lines as they are', () => {
  const plain = [
    'Banana pancakes', 'Serves 2', 'Ingredients:', '1 - 2 cups flour', '- 2 eggs', '• 1 cup milk', '– 1 tsp salt & pepper', '* ½ cup oats (see note*)', '1. “Good” bread', '',
    'Directions', 'Step 1', '1) Whisk it.  Rest it.', '2: Bake at 180°C, @ 20 min', 'It is done when it’s golden!', '---', 'Recipe Notes', 'Keeps 3 days_max.',
  ]
  expect(linesOf(lines(...plain))).toEqual(plain)
})

describe('a heading', () => {
  it.each([
    '✨ Ingredients ✨', '🌿 Ingredients:', 'INGREDIENTS 🛒', '*Ingredients*', '**Ingredients:**', '__Ingredients__', '## Ingredients', '• Ingredients •',
    '\u2014 Ingredients \u2014', '[Ingredients]', '*🛒 Ingredients:*', 'Ingredients 👇🏽', 'Ingredients (serves 2):', 'Ingredients for the batter:', 'Ingredients for 2',
    '𝗜𝗻𝗴𝗿𝗲𝗱𝗶𝗲𝗻𝘁𝘀:', '🛒 𝐈𝐍𝐆𝐑𝐄𝐃𝐈𝐄𝐍𝐓𝐒', 'Ingredients list:', 'What you need:', "What you'll need", 'What you\u2019ll need 🛒', 'You will need:', "You'll need", "Here's what you need:", 'Here\u2019s what you\u2019ll need 👇',
    'Ingredients #salad', 'Ingredients: #vegan',
  ])('%j opens the ingredients', (ingredients) => {
    expect(read(paste({ ingredients }))).toEqual(PLAIN)
  })

  it.each([
    '🥣 Method:', 'DIRECTIONS 👩‍🍳', '*Method*', '**Instructions:**', '~ Steps ~', '# Directions', 'Method (10 min):',
    '𝘔𝘦𝘵𝘩𝘰𝘥', 'Procedure', 'Cooking instructions:', 'Preparation method', 'Method #easy',
  ])('%j opens the steps', (method) => {
    expect(read(paste({ method }))).toEqual(PLAIN)
  })

  // Captions use these as a lead-in above the list as often as a heading, so they stay text, as on main.
  it.each(['👩🏽‍🍳 *How to make it*', 'How to', 'How to make:', 'How to make it:', 'How to make this', "Here's how:", 'Here\u2019s how to make it 👇'])(
    '%j in place of the method heading keeps every row and step',
    (method) => {
      const { rows, steps } = read(paste({ method }))
      expect(rows).toEqual(ROWS)
      expect(steps.slice(-3)).toEqual(PLAIN.steps)
    },
  )

  it.each(['Notes #tips', '📝 Notes:', '*Tips*', '💪 Nutrition Facts', 'Macros:', 'Macros (per serving)', '**Nutrition per serving:**'])('%j ends the steps', (heading) => {
    expect(read(paste({ end: ['', heading, 'Best eaten warm.', 'Protein 20 g'] }))).toEqual(PLAIN)
  })

  it.each(['You need 2 pans.', 'How to flip: use a wide spatula.', 'Steps away from the oven while it bakes.'])('%j is none', (step) => {
    expect(read(paste({ steps: ['Mash the banana.', step] })).steps).toEqual(['Mash the banana', step.replace(/\.$/, '')])
  })


  it.each(['Method for perfect rice', 'How to make perfect rice', 'Directions for rice'])('is none on top: %j', (title) => {
    const rest = ['1 cup rice', '2 cups water', '', 'Boil it.']
    for (const text of [lines(title, ...rest), lines(title, 'Ingredients', ...rest)]) {
      expect(read(text)).toEqual({ title, rows: ['1 cup rice', '2 cup water'], steps: ['Boil it'] })
    }
  })

  it.each(['How to make it vegan', 'How to make ahead', 'Directions for freezing'])('is none in the notes: %j', (line) => {
    expect(read(paste({ end: ['Notes', line, 'Swap the eggs for flax.'] }))).toEqual(PLAIN)
  })

  it('is no list of ingredients when "What you need:" comes in the method', () => {
    const { steps } = read(paste({ steps: ['1. Whisk it.', 'What you need:', '1 cake tin', '3. Bake.'] }))
    expect(steps).toEqual(['Whisk it', 'What you need:', '1 cake tin', 'Bake'])
  })

  it.each(['How to make masala dosa', 'What you need to know about eggs'])('%j is a title', (title) => {
    expect(read(paste({ title })).title).toBe(title)
  })
})

describe('a mark before a line', () => {
  it.each(['🥚 ', '🔸 ', '🔸', '✅ ', '▪️ ', '👉🏽 ', '🇮🇳 ', '👩🏽‍🍳 ', '🥚🥛 ', '→ ', '➜', '‣ ', '► ', '✓ ', '• ', '•', '-', '*', '–', '+ ', '~ ', '- [ ] ', '- [x] ', '[ ] ', '[] '])(
    '%j is a bullet',
    (mark) => {
      const marked = (all: string[]) => all.map((l) => mark + l)
      expect(read(paste({ rows: marked(ROWS), steps: marked(STEPS) }))).toEqual(PLAIN)
      expect(read(lines('Banana pancakes', ...marked(ROWS), '', ...marked(STEPS)))).toEqual(PLAIN)
    },
  )

  it('can be a number in a box', () => {
    expect(read(paste({ steps: ['1️⃣ Mash the banana.', '2️⃣add the eggs and oats', '3⃣ Fry until golden.'] }))).toEqual(PLAIN)
    expect(read(paste({ steps: ['Step 1️⃣ Mash the banana.', '👉 2️⃣ add the eggs and oats', '- 3️⃣ 🔥 Fry until golden.'] }))).toEqual(PLAIN)
    const twelve = Array.from({ length: 12 }, (_, i) => `${[...String(i + 1)].map((d) => `${d}\uFE0F\u20E3`).join('')} Stir ${i + 1} times.`)
    expect(read(paste({ steps: twelve })).steps.join(' ')).not.toMatch(/\uFE0F|\u20E3|\d\. /)
  })

  it.each(['▢', '☐', '•', '-'])('can be %j on the line above', (mark) => {
    const above = (all: string[]) => all.flatMap((l) => [mark, l])
    expect(read(paste({ rows: above(ROWS), steps: above(STEPS) }))).toEqual(PLAIN)
    expect(read(lines('Banana pancakes', 'Ingredients', ...above(ROWS), '', ...above(STEPS)))).toEqual(PLAIN)
  })

  it('is no minus, range or decimal, and "~15" stays about 15', () => {
    expect(read(paste({ rows: ['.5 cup oats', '1 - 2 eggs', '1/2 banana'] })).rows).toEqual(['0.5 cup oats', '1.5 eggs', '0.5 banana'])
    expect(read(paste({ steps: ['Bake it.', '~15 minutes will do.'] })).steps).toEqual(['Bake it', '~15 minutes will do'])
  })
})

describe('emojis', () => {
  it('go from the rows and the steps, and leave no gap', () => {
    expect(
      read(
        paste({
          rows: ['1 banana 🍌', '2 🥚 eggs', '30 g oats 🌾🌾'],
          steps: ['Mash the banana 🍌.', 'add the eggs 🥚🥚 and oats', 'Fry 🔥 until golden 😋!'],
        }),
      ),
    ).toEqual(PLAIN)
    expect(read(paste({ steps: ['Mash 🍌, stir 🥣 (well 💪) and fry.'] })).steps).toEqual(['Mash, stir (well) and fry'])
  })

  it.each(['Banana pancakes 🥞', '🍌 Banana pancakes 🥞', '✨ Banana pancakes ✨'])('stay in the title %j', (title) => {
    expect(read(paste({ title }))).toEqual({ ...PLAIN, title })
    expect(read(lines(title, ...ROWS, ...STEPS))).toEqual({ ...PLAIN, title })
  })

  it('stay in a dish name that opens with a cooking word', () => {
    expect(read(lines('🍗 Roast chicken', '1 chicken', '2 tbsp oil', 'Rub the oil on. Roast for 1 hour.'))).toEqual({
      title: '🍗 Roast chicken', rows: ['1 chicken', '2 tbsp oil'], steps: ['Rub the oil on', 'Roast for 1 hour'],
    })
  })

  it('are none of the letters and signs in a text', () => {
    expect(read(paste({ rows: ['1 tbsp Nutella®', '½ tsp Tabasco™', '2 crêpes', '1 cup दही'], steps: ['Bake at 180°C.', 'Stir 2×.'] }))).toEqual({
      title: 'Banana pancakes', rows: ['1 tbsp Nutella®', '0.5 tsp Tabasco™', '2 crêpes', '1 cup दही'], steps: ['Bake at 180°C', 'Stir 2×'],
    })
  })

  it('go from a paste that is kept whole as one step', () => {
    expect(read(lines('🍌 1 banana', '🥚 2 eggs')).steps).toEqual([lines('1 banana', '2 eggs')])
  })
})

describe('bold, italic and struck text', () => {
  it('loses its marks everywhere', () => {
    expect(
      read(
        paste({
          title: '*Banana pancakes*',
          rows: ['*1 banana*', '**2** eggs', '- _30 g_ oats'],
          steps: ['*Step 1:* Mash the banana.', '**2.** add the eggs and oats', '***3.*** Fry until ~burnt~ golden.'],
        }),
      ),
    ).toEqual({ ...PLAIN, steps: ['Mash the banana', 'add the eggs and oats', 'Fry until burnt golden'] })
  })

  it.each([
    ['# Shakshuka', 'Shakshuka'],
    ['𝗕𝗮𝗻𝗮𝗻𝗮 𝗣𝗮𝗻𝗰𝗮𝗸𝗲𝘀 🥞', 'Banana Pancakes 🥞'],
    ['**Overnight Oats**', 'Overnight Oats'],
    ['*Masala Omelette* 😋', 'Masala Omelette 😋'],
    ['-- Pancakes --', 'Pancakes'],
    ['• Pancakes', 'Pancakes'],
    ['· Pancakes', 'Pancakes'],
    ['Pancakes 🥞 #breakfast #easy', 'Pancakes 🥞'],
    ['Pancakes #breakfast #easy', 'Pancakes'],
    ['Low-carb pancakes (2 ways)', 'Low-carb pancakes (2 ways)'],
    ['“Best” pancakes', '“Best” pancakes'],
  ])('%j is titled %j', (line, title) => {
    expect(read(paste({ title: line }))).toEqual({ ...PLAIN, title })
  })

  it('needs its marks around whole words', () => {
    expect(read(paste({ rows: ['2 eggs*', '1 cup milk_2'], steps: ['Stir 2*3 times.', '* any size'] }))).toMatchObject({
      rows: ['2 eggs*', '1 cup milk_2'], steps: ['Stir 2*3 times', 'any size'],
    })
  })
})

describe('left out', () => {
  it.each([
    '#pancakes #breakfast #healthy', '#pancakes', '.\n.\n#oats, #eggs', '#गरम #breakfast', '@maya.cooks', '@maya.cooks, @ari_eats',
    '320 kcal | 28g P | 30g C | 8g F', 'Macros: 320 kcal, 28 g protein', 'Calories: 320',
    '🔥 320 calories per serving', 'Protein: 28g', 'Carbs: 30 g', '\u2800', '\u2063',
    'Save this for later 💾', 'Share it with a friend!', 'Follow for more 💛', 'Follow me for easy recipes', 'Tag a friend who needs this', 'Follow along 💛', 'Follow along for more!',
    'Follow along with me!', 'Tag your bestie!', 'Tag someone who would love this', 'Let me know if you try it!',
    'Would you try this? 👇', 'Link in bio', 'Comment RECIPE and I will send it', 'Like and share!', 'Save & share! 💛', 'Full recipe on my blog!',
  ])('%j', (line) => {
    expect(read(paste({ end: ['', line] }))).toEqual(PLAIN)
  })

  // Every rule for credits also deleted real steps ("From the @lidl bag, use half the spinach."), so a
  // credit stays as a step the sender deletes, as on main. Its "@" comes off.
  it.each(['Follow @maya.cooks for more!', 'Recipe by @maya_cooks 💛', '📸 Inspired by @maya.cooks', 'Inspired by the amazing @maya.cooks', "Adapted from @maya.cooks's book", 'Photo: @maya.cooks'])(
    'but a credit %j stays as a step, without its "@"',
    (line) => {
      const { rows, steps } = read(paste({ end: ['', line] }))
      expect(rows).toEqual(ROWS)
      expect(steps.slice(0, 3)).toEqual(PLAIN.steps)
      expect(steps).toHaveLength(4)
      expect(steps[3]).toContain('maya')
      expect(steps[3]).not.toContain('@')
    },
  )

  it('a numbered line about the post, with its number', () => {
    expect(read(paste({ steps: ['1. Whisk it.', '2. Fry it.', '3. Save this for later!'] })).steps).toEqual(['Whisk it', 'Fry it'])
  })

  it('hashtags at the end of a line', () => {
    expect(read(paste({ steps: ['Mash the banana.', 'add the eggs and oats', 'Fry until golden 😋 #pancakes #easy'] }))).toEqual(PLAIN)
  })

  it('but a hashtag that is part of the text only loses its "#"', () => {
    // After a colon a tag may be the food too.
    expect(read(paste({ rows: [...ROWS, 'Toppings: #granola #chia'], steps: ['Mash it.', 'Garnish: #coriander #lemon'] }))).toMatchObject({
      rows: [...ROWS, 'Toppings: granola chia'], steps: ['Mash it', 'Garnish: coriander lemon'],
    })
    // Right after a word every tag stays, so "#greek" is kept too: better a word too many than a food lost.
    expect(read(paste({ rows: ['200g #paneer', '1 cup #yogurt #greek', '2 🥚 #eggs', '1 cup chopped #spinach', '1 tbsp grated #parmesan'],
      steps: ['Grill the #paneer', 'Add #yogurt', 'Fry #paneer until golden 😋 #easy', 'Garnish with fresh #coriander', 'Mix it all. #easy'] }))).toMatchObject({
      rows: ['200 g paneer', '1 cup yogurt greek', '2 eggs', '1 cup chopped spinach', '1 tbsp grated parmesan'],
      steps: ['Grill the paneer', 'Add yogurt', 'Fry paneer until golden', 'Garnish with fresh coriander', 'Mix it all'],
    })
  })

  it.each([
    ['Pancakes #breakfast #easy', '2 eggs', '1 cup flour', '', 'Whisk and fry.'],
    ['[10:32, 25/12/2026] Mum: Poha #breakfast', '2 cups poha', '1 onion', '', 'Rinse the poha and fry it.'],
  ])('a title with tags is no step, with no Method heading too: %j', (...paste) => {
    const { title, steps } = read(lines(...paste))
    expect(steps).toHaveLength(1)
    expect(title).not.toContain('breakfast')
  })

  it('but an ingredient named after what it gives stays', () => {
    const rows = ['Fat: 1 tbsp butter', 'Protein: 2 scoops whey', 'Carbs: 200 g rice', 'Protein: 30 g protein powder', 'Protein: 200 g, cubed tofu', 'Sugar: 50 g', 'Fat: 20 g', 'Sugar: 5']
    expect(read(paste({ rows })).rows).toHaveLength(8)
    expect(read(paste({ end: ['Carbs: 30 g | Fat: 8g', 'Fat: 8 g, Protein: 20 g', 'Fiber: 5', 'Fiber: 5g.', 'Protein: 28g Carbs: 30g Fat: 8g', 'Protein: 28 grams', 'Carbs: 30g per serving'] }))).toEqual(PLAIN)
  })

  it('but not a brand among the ingredients or the steps', () => {
    expect(read(paste({ rows: ['200 g @fage yogurt', '1 scoop (@myprotein) whey'], steps: ['Mash it.', 'Top with @gfree granola. Tag @maya.cooks if you try it!'] }))).toMatchObject({
      // The credit stays as a step the sender deletes, as on main.
      rows: ['200 g fage yogurt', '1 scoop whey'], steps: ['Mash it', 'Top with gfree granola', 'Tag maya.cooks if you try it'],
    })
  })

  it.each([
    'Set the oven to #2.', 'Email me@example.com about it.', 'Save the egg whites for later.', 'Save it for the sauce.', 'Save this for the topping.', 'Save and reuse the oil.',
    'Save this water for the sauce.', 'Save this stock, you will need it to loosen the risotto.', 'Save this for last: add the butter.', 'Save this for your sauce.',
    'By now the dal should be soft, so stir in @amul butter.', 'From the fridge, take out the @philadelphia cream cheese 30 minutes before.',
    'By hand, spread the @nutella over it.', 'From here, top with granola from @traderjoes.', 'From there add @amul butter and stir.', 'Save this for later in a jar, it keeps 2 weeks.',
    'By then, the @amul butter should be soft.', 'Tag your jars with the date and keep in the fridge.', 'Follow along the bone with a sharp knife to carve.',
    'Follow for colour changes and take it off at amber.', 'Follow along with the video to fold each dumpling into a half moon.', 'Follow along with my reel for the rolling, then curve the ends.', 'Follow the @quaker packet instructions for the oats.', 'From the @lidl bag, use half the spinach.',
    'From a jar of @nutella, dollop a spoonful on each bun.', 'By now the @amul butter will be soft enough.',
    'Save this recipe water.', 'Let me know when it boils.', 'Would you believe it, stir again.', 'Like and fold gently.', 'Link in the sausages.', 'Recipe in 3 parts: mix, rest, bake.',
    'Share it with a sprinkle of salt.', 'Comment on texture: it is soft.', 'How to make the sauce: whisk it.', 'Instructions for the oven: preheat.',
    'Follow the packet instructions.', 'Share between two plates.', 'Share it between two bowls.', 'Like a crepe, it should be thin.', 'Like this, fold it over.',
  ])('but not %j', (step) => {
    // A brand keeps its name and loses its "@", as in "200 g @fage yogurt".
    expect(read(paste({ steps: ['Mash the banana.', step] })).steps).toEqual(['Mash the banana', step.replace(/\.$/, '').replace(/(?<=^|\s)@(?=\p{L})/gu, '')])
  })
})

describe('an amount at the end of an ingredient', () => {
  it.each([
    ['Banana - 1', '1 Banana'],
    ['- Banana - 1', '1 Banana'],
    ['* Banana - 1', '1 Banana'],
    ['• Banana - 1', '1 Banana'],
    ['1. Banana - 1', '1 Banana'],
    ['Oats: 30g', '30 g Oats'],
    ['Eggs x2', '2 Eggs'],
    ['Eggs x 2', '2 Eggs'],
    ['Eggs 2', '2 Eggs'],
    ['Flour 200 g', '200 g Flour'],
    ['Rolled oats – 1/2 cup', '0.5 cup Rolled oats'],
    ['Milk (warm) - 1 cup', '1 cup Milk'],
    ['Onion - 1 medium, chopped', '1 medium Onion'],
    ['Onion - 1 chopped', '1 Onion'],
    ['Garlic - 2-3 cloves (crushed)', '2.5 clove Garlic'],
    ['🧅 Onion: 1', '1 Onion'],
    ['Salt - to taste', 'Salt'],
  ])('%j is %j', (row, expected) => {
    expect(read(paste({ rows: [row, '2 eggs'] })).rows).toEqual([expected, '2 eggs'])
  })

  it.each(['1 tin tomatoes 400 g', 'Egg whites from 3 eggs', 'Vitamin D3 drops', 'cream cheese', 'Salt'])('%j stays as it is', (row) => {
    expect(linesOf(paste({ rows: [row] }))).toContain(row)
    expect(read(paste({ rows: [row, '2 eggs'] })).rows).toHaveLength(2)
  })

  it.each(['Ground beef 80/20', 'Ground beef - 80/20', 'Ground beef - 93/7', 'Flour tipo 00', 'Flour - 00', 'Dark chocolate 70', 'Pasta no 5', 'Eggs, size 3', 'Water 1,5 l', 'Sugar 1.000 g', 'Sugar - 1.000 g', 'Flour - 10/12 oz', 'Flour 10/12 oz'])('is none in the name %j', (row) => {
    expect(ingredientRows(paste({ rows: [row] }), 'Banana pancakes')[0].qty).toBe('')
  })

  it('counts only under an Ingredients heading', () => {
    expect(read(lines('Pancakes', 'Oven: 180', '2 eggs', 'Whisk and bake.')).rows).toEqual(['2 eggs'])
  })

  it('counts in each list', () => {
    const text = lines('Banana pancakes', 'Ingredients for the batter:', 'Banana - 1', 'Eggs - 2', '', 'Ingredients for the topping:', 'Honey - 1 tbsp', '', 'Method', ...STEPS)
    expect(read(text)).toEqual({ ...PLAIN, rows: ['1 Banana', '2 Eggs', '1 tbsp Honey'] })
  })

  it.each(['Step 2', 'Step 2:', 'STEP 2)', 'Pan 2'])('ends with the list, so %j below it is no ingredient', (label) => {
    const text = lines('Banana pancakes', 'Ingredients', ...ROWS, '', 'Step 1', 'Mash the banana.', label, 'add the eggs and oats.', 'Fry until golden.')
    expect(read(text).rows).toEqual(ROWS)
  })
})

// An intro stays a step, as on main: dropping it as an intro lost real lines whenever the list above
// had no heading (PR #43, tenth extra review). The sender deletes it.
describe('an intro above an Ingredients heading', () => {
  const INTRO = ['The easiest breakfast this week!', 'Save this for later 💾', 'Ready in 10 minutes.']

  it('loses no row or step when the steps come below without a heading', () => {
    const { rows, steps } = read(lines('Banana pancakes', '', ...INTRO, '', '*Ingredients*', ...ROWS, '', ...STEPS))
    expect(rows).toEqual(ROWS)
    expect(steps.slice(-3)).toEqual(PLAIN.steps)
    // "Save this for later" is about the post, so it goes either way.
    expect(steps.join(' / ')).not.toContain('Save this')
  })

  it('may stand between the list and a dish name that opens with a cooking word', () => {
    expect(read(lines('Roast chicken with lemon 🍋', 'The best Sunday dinner!', 'Ingredients', '1 chicken', '', '1. Heat the oven.', '2. Roast for 1 hour.'))).toEqual({
      title: 'Roast chicken with lemon 🍋', rows: ['1 chicken'], steps: ['The best Sunday dinner', 'Heat the oven', 'Roast for 1 hour'],
    })
    expect(read(lines('Mix flour and milk', 'Then fry it.', 'Ingredients', '2 eggs')).title).toBe('My recipe')
  })

  it('stays when nothing below is a step', () => {
    expect(read(lines('Oats', 'It takes a night in the fridge.', 'Ingredients', '1 cup oats', '1 cup milk')).steps).toEqual(['It takes a night in the fridge'])
  })

  it('stays when only the tips below hold a cooking word', () => {
    const text = lines('Pancakes', 'So quick!', 'Ingredients', '2 eggs', '1: 12 minutes at 190C', 'Tips', 'Stir in some cinnamon.')
    expect(read(text)).toEqual({ title: 'Pancakes', rows: ['2 eggs'], steps: ['So quick', '12 minutes at 190C'] })
  })

  it.each([
    [['Salad', 'Lettuce', 'Tomatoes', 'Cucumber', '', 'How to make it:', 'Chop everything.', 'In goes the dressing.', 'Toss well.', '', 'Ingredients for the dressing:', '3 tbsp olive oil', '1 lemon', '', 'Method for the dressing:', 'Whisk.'],
      ['Lettuce', 'Tomatoes', 'Cucumber', 'Chop everything', 'In goes the dressing', 'Toss well', 'Whisk']],
    [['Dal', '[10:32, 25/12/2026] Mum: Toor dal', '[10:32, 25/12/2026] Mum: Ghee', '[10:32, 25/12/2026] Mum: How to make it', '[10:33, 25/12/2026] Mum: Boil the dal.',
      '[10:33, 25/12/2026] Mum: In goes the tadka at the end.', '[10:34, 25/12/2026] Mum: Ingredients for tadka', '1 tsp jeera', 'Fry the jeera.'],
      ['Toor dal', 'Ghee', 'Boil the dal', 'In goes the tadka at the end', 'Fry the jeera']],
    [['Upma', 'Rava - 1 cup', 'Onion - 1', 'How to make it:', 'Roast the rava.', 'Then the onion goes in.', 'Ingredients for serving:', 'Coconut chutney', 'Serve hot.'],
      ['Rava - 1 cup', 'Onion - 1', 'Roast the rava', 'Then the onion goes in', 'Serve hot']],
    [['Carrot cake', 'Two cups flour', 'A pinch of salt', 'Half a cup sugar', 'How to make it:', 'Mix it all.', 'In goes the batter.', 'Ingredients (frosting)', '200g cream cheese', 'Beat it.'],
      ['Two cups flour', 'Half a cup sugar', 'Mix it all', 'In goes the batter', 'Beat it']],
  ])('drops no line of a first list without a heading, nor a step below it: %j', (paste, kept) => {
    // Short lines may share a step ("Lettuce; Tomatoes"), as on main.
    const steps = read(lines(...paste)).steps.join(' / ')
    for (const line of kept) expect(steps).toContain(line)
  })

  it.each(['Preheat the oven.', 'The night before, soak the oats.'])('is a step when it holds a cooking word: %j', (step) => {
    expect(read(lines('Cookies', step, 'So good!', 'Ingredients', '2 cups flour', '', 'Mix and bake.')).steps).toEqual([step.slice(0, -1), 'So good', 'Mix and bake'])
  })
})

describe('a title that starts with a number', () => {
  it.each(['3-Ingredient Banana Pancakes', '3 ingredient pancakes 🥞', '1-Bowl Banana Bread', '100-Calorie Muffins', '5-Layer Dip'])('%j is one', (title) => {
    for (const text of [paste({ title }), lines(title, ...ROWS, ...STEPS)]) expect(read(text)).toEqual({ ...PLAIN, title })
  })

  it.each(['1 pot natural yogurt', '3 ingredients:', '2 bowls berries'])('%j is none', (line) => {
    expect(read(lines(line, ...ROWS, ...STEPS)).title).toBe('My recipe')
  })
})

describe('the title in the draft and in the paste', () => {
  it.each(['-', '*', '•', '·', '–', '→'])('are the same line under the list mark %j', (mark) => {
    expect(read(lines('So good.', `${mark} Pancakes`, '2 eggs', 'Whisk and fry.'))).toEqual({ title: 'Pancakes', rows: ['2 eggs'], steps: ['So good', 'Whisk and fry'] })
  })

  it('are the same line, whatever its marks', () => {
    const text = lines('So good!', '*🍗 Roast chicken*', '', 'Ingredients', '1 chicken', 'Method', 'Roast it.')
    for (const typed of ['', 'Roast chicken', '🍗 roast chicken', '*Roast chicken*']) expect(read(text, typed)).toMatchObject({ rows: ['1 chicken'], steps: ['Roast it'] })
  })

  it('so taking other lines out keeps a filled-in one', () => {
    const before = lines('*Pancakes* 🥞', '🌾 flour', '🥚 2 eggs', 'Whisk.')
    expect(refillTitle('Pancakes 🥞', lines('🌾 flour', '🥚 2 eggs', 'Whisk.'), before)).toBe('Pancakes 🥞')
    expect(refillTitle('Pancakes 🥞', lines('Omelet 🍳', '3 eggs', 'Whisk.'), before)).toBe('Omelet 🍳')
  })
})

describe('random marks', () => {
  /** mulberry32: the same numbers on every run. */
  function seeded(seed: number) {
    const next = () => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
    }
    const pick = <T>(from: readonly T[]) => from[Math.floor(next() * from.length)]
    return { pick, chance: (p: number) => next() < p, some: <T>(from: readonly T[], max: number) => Array.from({ length: 1 + Math.floor(next() * max) }, () => pick(from)) }
  }

  const TITLES = ['Banana pancakes', 'Overnight oats', 'Roast chicken', 'Masala Omelette', '3-Ingredient Granola', 'Toast with jam']
  const SOME_ROWS = ['1 banana', '2 eggs', '30 g oats', '1/2 cup milk', '1 ½ tbsp honey', '250ml yogurt', '1 tsp. vanilla', '3-4 dates, chopped', '1 pinch salt', '2 slices bread']
  const SOME_STEPS = [
    'Mash the banana.', 'Whisk the eggs with the milk', 'Add the oats and stir', 'Bake at 180°C for 20 minutes.', 'Heat a pan. Pour in the batter.',
    'Chill overnight', 'Fry until golden, about 2 min per side.', 'Leave it to rest', 'Serve warm!', 'Top with 1 tsp honey.',
  ]
  const EMOJI = ['🥚', '🔸', '✅', '👩🏽‍🍳', '🇮🇳', '❤️', '▪️', '🥞🍌', '⭐', '🏴󠁧󠁢󠁥󠁮󠁧󠁿']

  it('change nothing but the emojis in the title (1000 recipes)', () => {
    const g = seeded(229)
    const failures: string[] = []
    const emoji = () => g.pick(EMOJI)
    const bold = (l: string) => (g.chance(0.25) ? ((m) => m + l + m)(g.pick(['*', '**', '_', '~', '***'])) : l)
    const around = (l: string) => `${g.chance(0.3) ? `${emoji()} ` : ''}${bold(l)}${g.chance(0.3) ? ` ${emoji()}` : ''}`
    const line = (l: string) =>
      g.pick(['', '', '• ', '•', '- ', '→ ', '* ', '+ ']) + around(g.chance(0.2) ? l.replace(' ', ` ${emoji()} `) : l) + (g.chance(0.1) ? ' 😋 #easy #yum' : '')
    const heading = (words: string[]) => g.pick(['', '', '## ', '\u2014 ']) + around(g.pick(words) + g.pick(['', ':', ' (easy)', ' (easy):']))
    for (let i = 0; i < 1000; i++) {
      const [title, rows, steps] = [g.pick(TITLES), g.some(SOME_ROWS, 8), g.some(SOME_STEPS, 8)]
      const [listed, headed, gap] = [g.chance(0.7), g.chance(0.7), g.chance(0.5) ? [''] : []]
      const plain = lines(title, ...gap, ...(listed ? ['Ingredients'] : []), ...rows, '', ...(headed ? ['Method'] : []), ...steps)
      const numbered = g.chance(0.3)
      const marked = lines(
        around(title), ...gap,
        ...(listed ? [heading(['Ingredients', 'INGREDIENTS', 'What you need', 'You will need'])] : []), ...rows.map(line), '',
        ...(headed ? [heading(['Method', 'Directions', 'Cooking steps'])] : []),
        ...steps.map((s, n) => (numbered ? `${n + 1}\uFE0F\u20E3 ${around(s)}` : line(s))),
        ...(g.chance(0.4) ? ['.', '#breakfast #easy'] : [])
      )
      const [wanted, got] = [read(plain), read(marked)]
      const words = (s: string) => s.replace(/[^\p{L}\p{N} -]+/gu, '').trim()
      if (words(got.title) !== words(wanted.title) || JSON.stringify([got.rows, got.steps]) !== JSON.stringify([wanted.rows, wanted.steps])) {
        failures.push(`${JSON.stringify(marked)}\n  got    ${JSON.stringify(got)}\n  wanted ${JSON.stringify(wanted)}`)
      }
    }
    expect(failures.slice(0, 5)).toEqual([])
  })
})

describe('whole recipes as they are shared', () => {
  it('an Instagram caption', () => {
    const caption = `𝗛𝗜𝗚𝗛 𝗣𝗥𝗢𝗧𝗘𝗜𝗡 𝗕𝗔𝗡𝗔𝗡𝗔 𝗣𝗔𝗡𝗖𝗔𝗞𝗘𝗦 🥞🍌
\u2800

Save this for your next breakfast! 💾
Follow @maya.cooks for more easy recipes

Macros: 420 kcal | 38g P | 45g C | 9g F

🛒 INGREDIENTS:
🍌 1 banana
🥚 2 eggs
🥣 40g oats
💪 1 scoop protein powder

👩🏽‍🍳 METHOD:
1️⃣ Blend everything until smooth
2️⃣ Cook on medium heat for 2 min per side
3️⃣ Top with berries 🫐 and enjoy! 😋
\u2800
Would you try these? Let me know below! 👇
.
.
#healthyrecipes #proteinpancakes #breakfast`
    expect(read(caption)).toEqual({
      title: 'HIGH PROTEIN BANANA PANCAKES 🥞🍌',
      rows: ['1 banana', '2 eggs', '40 g oats', '1 scoop protein powder'],
      steps: ['Blend everything until smooth', 'Cook on medium heat for 2 min per side', 'Top with berries and enjoy'],
    })
  })

  it('a WhatsApp message', () => {
    const message = `*Kanda Poha* 😋

*Ingredients*
Poha - 2 cups
Onion - 1 chopped
Peanuts - 1/4 cup
Turmeric - 1/2 tsp
Green chilli - 2
Salt to taste

*Method*
1. Wash the poha and drain.
2. Heat the oil, add the peanuts and onion.
3. Add the poha and mix well. Serve hot 😊`
    expect(read(message)).toEqual({
      title: 'Kanda Poha 😋',
      rows: ['2 cup Poha', '1 Onion', '0.25 cup Peanuts', '0.5 tsp Turmeric', '2 Green chilli', 'Salt'],
      steps: ['Wash the poha and drain', 'Heat the oil, add the peanuts and onion', 'Add the poha and mix well', 'Serve hot'],
    })
  })

  it.each([
    ['[10:32, 25/12/2026] Mum: ', '[10:33, 25/12/2026] Mum: '],
    ['\u200E[10.32, 25.12.2026] Mama: ', '[10.33, 25.12.2026] Mama: '],
    ['[25/12/26, 10:32:05 PM] Maya Rao: ', '[25/12/26, 10:33:40 PM] +1 555 0100: '],
  ])('WhatsApp messages copied together, without %j', (first, second) => {
    const text = lines(`${first}*Dal*`, '1 cup toor dal', '2 tomatoes', `${second}Boil the dal`, 'Add the tomatoes and cook for 10 min')
    expect(read(text)).toEqual({ title: 'Dal', rows: ['1 cup toor dal', '2 tomatoes'], steps: ['Boil the dal', 'Add the tomatoes and cook for 10 min'] })
  })

  it('a note with markdown', () => {
    const note = `# Shakshuka

**What you need**
- 4 eggs
- 1 tin tomatoes
- *1 onion*

**How to make it**
1. Fry the onion.
2. Add the tomatoes and simmer for **10 minutes**.
3. Crack in the eggs.

> _Good with bread_ 🍞`
    expect(read(note)).toMatchObject({
      title: 'Shakshuka',
      rows: ['4 eggs', '1 tin tomatoes', '1 onion'],
      // "How to make it" stays text, so it shows as a first step, as on main.
      steps: ['How to make it', 'Fry the onion', 'Add the tomatoes and simmer for 10 minutes', 'Crack in the eggs', 'Good with bread'],
    })
  })
})
