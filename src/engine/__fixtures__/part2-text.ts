/**
 * The 10 Part 2 recipes as someone would paste them: the article's ingredient rows, one
 * serving, amount first. Only the rows the M2 fixtures count (part2-recipes.ts) plus the
 * flavorings, which the article doesn't count; the test unticks those.
 */
export const PART2_TEXT: { n: number; text: string; flavors: string[] }[] = [
  {
    n: 1,
    flavors: [],
    text: `Cocoa tri berry baked oats (1 of 4 squares)
1 tbsp cocoa
40 g rolled oats (half blended into flour)
100 g mixed blueberries, blackberries and raspberries (frozen is fine)
1 tbsp ground flax
15 g almonds
15 g pea protein powder
6 tbsp (90 ml) soy or dairy milk`,
  },
  {
    n: 2,
    flavors: ['vanilla'],
    text: `Vanilla strawberry baked oats (1 of 4 squares)
1/2 tsp vanilla
40 g rolled oats (half blended into flour)
100 g strawberries
1 tbsp chia
15 g sliced almonds
15 g pea protein powder
6 tbsp (90 ml) soy or dairy milk`,
  },
  {
    n: 3,
    flavors: ['honey'],
    text: `Honey blackberry quinoa porridge
1 tsp honey
150 g cooked quinoa
100 g blackberries
1 tbsp chia
1 tbsp almond butter
30 g pea protein powder`,
  },
  {
    n: 4,
    flavors: ['pumpkin spice'],
    text: `Pumpkin spice yogurt bowl
1/2 tsp pumpkin spice
50 g rolled oats
30 g dates, chopped
15 g hemp hearts
1 tbsp pecans
150 g Greek yogurt`,
  },
  {
    n: 5,
    flavors: ['chai spice'],
    text: `Chai spice yogurt bowl
1/2 tsp chai spice
50 g rolled oats
30 g dates, chopped
1 tbsp ground flax
1 tbsp tahini
150 g Greek yogurt`,
  },
  {
    n: 6,
    flavors: ['cardamom'],
    text: `Cardamom mango overnight oats
1/4 tsp cardamom
40 g rolled oats
100 g mango
15 g hemp hearts
1 tbsp tahini
150 g Greek yogurt`,
  },
  {
    n: 7,
    flavors: ['espresso'],
    text: `Coffee banana overnight oats
1 shot espresso
40 g rolled oats
100 g banana
1 tbsp pumpkin seeds
15 g walnuts
1 cup soy milk`,
  },
  {
    n: 8,
    flavors: ['orange zest'],
    text: `Citrus mango quinoa porridge
1 tsp orange zest
150 g cooked quinoa
100 g mango
1 tbsp sesame seeds
15 g pistachios
1 cup 2% milk`,
  },
  {
    n: 9,
    flavors: ['maple syrup'],
    text: `Maple blueberry smoothie
1 tsp maple syrup
40 g rolled oats
100 g blueberries
1 tbsp pumpkin seeds
15 g pistachios
1 cup soy milk`,
  },
  {
    n: 10,
    flavors: [],
    text: `Chocolate banana smoothie
1 tbsp cocoa
40 g rolled oats
100 g banana
1 tbsp sesame seeds
15 g walnuts
1 cup soy milk`,
  },
]
