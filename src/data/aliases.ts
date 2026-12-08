/**
 * The curated shortlist: recipe words to the USDA food they mean. Tried before search.
 *
 * Seeded from the 37 verified foods in src/engine/__fixtures__/usda-verified.json (same
 * fdcIds as the M2 fixtures), plus common breakfast extras looked up in foods.json on
 * 2026-12-07. A `note` is shown as an assumption whenever the alias is used.
 *
 * Keys are matched after normalizing (lower case, plurals made singular, "soy milk" and
 * "soymilk" alike), so "Blueberries" and "blueberry" both find the "blueberries" entry.
 * A test checks every fdcId exists in the bundled data.
 */
/** The six slots of the breakfast equation (Part 1). */
export type Slot = 'flavor' | 'base' | 'fruit' | 'seeds' | 'nut' | 'protein'

export interface Alias {
  fdcId: number
  note?: string
  /** The Part 1 slot this food fills; none for extras such as salt, water or oil. */
  slot?: Slot
}

export const ALIASES: Record<string, Alias> = {
  // Grains and bases
  'rolled oats': { fdcId: 173904 , slot: 'base' },
  oats: { fdcId: 173904, note: 'oats: dry rolled oats assumed' , slot: 'base' },
  'old fashioned oats': { fdcId: 173904 , slot: 'base' },
  'quick oats': { fdcId: 173904 , slot: 'base' },
  'oat flour': { fdcId: 173904, note: 'oat flour: counted as dry rolled oats' , slot: 'base' },
  'cooked oats': { fdcId: 173905 , slot: 'base' },
  'oat bran': { fdcId: 168872 , slot: 'base' },
  quinoa: { fdcId: 168917, note: 'quinoa: cooked quinoa assumed' , slot: 'base' },
  'cooked quinoa': { fdcId: 168917 , slot: 'base' },
  'uncooked quinoa': { fdcId: 168874 , slot: 'base' },
  'dry quinoa': { fdcId: 168874 , slot: 'base' },
  amaranth: { fdcId: 170683, note: 'amaranth: cooked amaranth assumed' , slot: 'base' },
  millet: { fdcId: 168871, note: 'millet: cooked millet assumed' , slot: 'base' },
  buckwheat: { fdcId: 170286 , slot: 'base' },
  granola: { fdcId: 171646, note: 'granola: homemade granola assumed' , slot: 'base' },
  'whole wheat flour': { fdcId: 168893 , slot: 'base' },
  'wheat germ': { fdcId: 168892 },
  'wheat bran': { fdcId: 169722 },
  'sweet potato': { fdcId: 168483 , slot: 'base' },
  'raw sweet potato': { fdcId: 168482 , slot: 'base' },
  pumpkin: { fdcId: 168450, note: 'pumpkin: canned pumpkin puree assumed' , slot: 'base' },
  'pumpkin puree': { fdcId: 168450 , slot: 'base' },

  // Fruit
  blueberries: { fdcId: 171711 , slot: 'fruit' },
  'frozen blueberries': { fdcId: 173950 , slot: 'fruit' },
  raspberries: { fdcId: 167755 , slot: 'fruit' },
  blackberries: { fdcId: 173946 , slot: 'fruit' },
  strawberries: { fdcId: 167762 , slot: 'fruit' },
  'frozen strawberries': { fdcId: 168173 , slot: 'fruit' },
  banana: { fdcId: 173944 , slot: 'fruit' },
  mango: { fdcId: 169910 , slot: 'fruit' },
  pineapple: { fdcId: 169124 , slot: 'fruit' },
  // Unsweetened frozen fruit has the same nutrients as raw; USDA's frozen records are mostly sweetened.
  'frozen mango': { fdcId: 169910, note: 'frozen mango: counted as raw mango (unsweetened assumed)' , slot: 'fruit' },
  'frozen banana': { fdcId: 173944, note: 'frozen banana: counted as raw banana' , slot: 'fruit' },
  'frozen cherries': { fdcId: 171719, note: 'frozen cherries: counted as raw sweet cherries (unsweetened assumed)' , slot: 'fruit' },
  'frozen pineapple': { fdcId: 169124, note: 'frozen pineapple: counted as raw pineapple (unsweetened assumed)' , slot: 'fruit' },
  papaya: { fdcId: 169926 , slot: 'fruit' },
  apple: { fdcId: 171688 , slot: 'fruit' },
  pear: { fdcId: 169118 , slot: 'fruit' },
  peach: { fdcId: 169928 , slot: 'fruit' },
  kiwi: { fdcId: 168153 , slot: 'fruit' },
  orange: { fdcId: 169097 , slot: 'fruit' },
  'orange juice': { fdcId: 169098 , slot: 'fruit' },
  'lemon juice': { fdcId: 167747 , slot: 'flavor' },
  lemon: { fdcId: 167746 , slot: 'flavor' },
  lime: { fdcId: 168155 , slot: 'flavor' },
  cherries: { fdcId: 171719 , slot: 'fruit' },
  grapes: { fdcId: 174683 , slot: 'fruit' },
  avocado: { fdcId: 171705 , slot: 'fruit' },
  'dried figs': { fdcId: 174665 , slot: 'fruit' },
  figs: { fdcId: 174665, note: 'figs: dried figs assumed' , slot: 'fruit' },
  dates: { fdcId: 168191, note: 'dates: Medjool dates assumed' , slot: 'fruit' },
  'medjool dates': { fdcId: 168191 , slot: 'fruit' },
  'dried apricots': { fdcId: 173941 , slot: 'fruit' },
  raisins: { fdcId: 168165 , slot: 'fruit' },
  'dried cranberries': { fdcId: 171723 , slot: 'fruit' },
  applesauce: { fdcId: 171695, note: 'applesauce: unsweetened applesauce assumed' , slot: 'fruit' },
  'unsweetened applesauce': { fdcId: 171695 , slot: 'fruit' },

  // Seeds and nuts
  chia: { fdcId: 170554 , slot: 'seeds' },
  'chia seeds': { fdcId: 170554 , slot: 'seeds' },
  flax: { fdcId: 169414 , slot: 'seeds' },
  flaxseed: { fdcId: 169414 , slot: 'seeds' },
  'ground flax': { fdcId: 169414 , slot: 'seeds' },
  'ground flaxseed': { fdcId: 169414 , slot: 'seeds' },
  'flax meal': { fdcId: 169414 , slot: 'seeds' },
  'hemp hearts': { fdcId: 170148 , slot: 'seeds' },
  'hemp seeds': { fdcId: 170148 , slot: 'seeds' },
  'pumpkin seeds': { fdcId: 170556 , slot: 'seeds' },
  pepitas: { fdcId: 170556 , slot: 'seeds' },
  'sunflower seeds': { fdcId: 170562 , slot: 'seeds' },
  'sesame seeds': { fdcId: 170150 , slot: 'seeds' },
  almonds: { fdcId: 170567 , slot: 'nut' },
  walnuts: { fdcId: 170187 , slot: 'nut' },
  pistachios: { fdcId: 170184 , slot: 'nut' },
  cashews: { fdcId: 170162 , slot: 'nut' },
  pecans: { fdcId: 170182 , slot: 'nut' },
  peanuts: { fdcId: 172430 , slot: 'nut' },
  'peanut butter': { fdcId: 172470 , slot: 'nut' },
  'almond butter': { fdcId: 168588 , slot: 'nut' },
  tahini: { fdcId: 170189 , slot: 'nut' },
  'shredded coconut': { fdcId: 170170, note: 'shredded coconut: unsweetened dried coconut assumed' , slot: 'nut' },

  // Dairy, soy and protein
  'greek yogurt': { fdcId: 170894, note: 'Greek yogurt: plain nonfat assumed' , slot: 'protein' },
  'plain yogurt': { fdcId: 171284 , slot: 'protein' },
  yogurt: { fdcId: 171284, note: 'yogurt: plain whole milk yogurt assumed' , slot: 'protein' },
  'soy yogurt': { fdcId: 2751967 , slot: 'protein' },
  milk: { fdcId: 171267, note: 'milk: 2% milk assumed' , slot: 'protein' },
  'dairy milk': { fdcId: 171267, note: 'dairy milk: 2% milk assumed' , slot: 'protein' },
  '2% milk': { fdcId: 171267 , slot: 'protein' },
  'whole milk': { fdcId: 171265 , slot: 'protein' },
  'skim milk': { fdcId: 171269 , slot: 'protein' },
  'soy milk': { fdcId: 175215, note: 'soy milk: unsweetened fortified soy milk assumed' , slot: 'protein' },
  'fortified soy milk': { fdcId: 175215 , slot: 'protein' },
  'almond milk': { fdcId: 174832, note: 'almond milk: unsweetened assumed' , slot: 'protein' },
  'cottage cheese': { fdcId: 172182, note: 'cottage cheese: 2% assumed' , slot: 'protein' },
  ricotta: { fdcId: 171248, note: 'ricotta: part skim assumed' , slot: 'protein' },
  tofu: { fdcId: 172475, note: 'tofu: firm tofu assumed' , slot: 'protein' },
  egg: { fdcId: 171287 , slot: 'protein' },
  'egg white': { fdcId: 172183 , slot: 'protein' },
  'pea protein': { fdcId: 2586352, note: 'pea protein: NOW Sports pea protein label assumed' , slot: 'protein' },
  'pea protein powder': { fdcId: 2586352, note: 'pea protein: NOW Sports pea protein label assumed' , slot: 'protein' },

  // Flavor and extras
  cocoa: { fdcId: 169593 , slot: 'flavor' },
  'cocoa powder': { fdcId: 169593 , slot: 'flavor' },
  'dark chocolate': { fdcId: 170273, note: 'dark chocolate: 70 to 85% cacao assumed' , slot: 'flavor' },
  honey: { fdcId: 169640 , slot: 'flavor' },
  'maple syrup': { fdcId: 169661 , slot: 'flavor' },
  'brown sugar': { fdcId: 168833 , slot: 'flavor' },
  sugar: { fdcId: 169655 , slot: 'flavor' },
  jam: { fdcId: 169641 , slot: 'fruit' },
  vanilla: { fdcId: 173471, note: 'vanilla: vanilla extract assumed' , slot: 'flavor' },
  'vanilla extract': { fdcId: 173471 , slot: 'flavor' },
  cinnamon: { fdcId: 171320 , slot: 'flavor' },
  cardamom: { fdcId: 170919 , slot: 'flavor' },
  nutmeg: { fdcId: 171326 , slot: 'flavor' },
  ginger: { fdcId: 170926, note: 'ginger: ground ginger assumed' , slot: 'flavor' },
  cloves: { fdcId: 171321 , slot: 'flavor' },
  turmeric: { fdcId: 172231 , slot: 'flavor' },
  'pumpkin spice': { fdcId: 171332 , slot: 'flavor' },
  'pumpkin pie spice': { fdcId: 171332 , slot: 'flavor' },
  'black pepper': { fdcId: 170931 },
  salt: { fdcId: 173468 },
  'baking powder': { fdcId: 172804 },
  coffee: { fdcId: 171890, note: 'coffee: brewed coffee assumed' , slot: 'flavor' },
  espresso: { fdcId: 171890, note: 'espresso: counted as brewed coffee' , slot: 'flavor' },
  water: { fdcId: 173647 },
  butter: { fdcId: 173410, note: 'butter: salted butter assumed' },
  'coconut oil': { fdcId: 171412 },
  'olive oil': { fdcId: 171413 },

  // Vegetables
  spinach: { fdcId: 168462 },
  kale: { fdcId: 168421 },
  carrot: { fdcId: 170393 },
}
