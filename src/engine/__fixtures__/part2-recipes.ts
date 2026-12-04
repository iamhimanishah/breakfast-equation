import type { Ingredient } from '../analyze.ts'
import { verifiedFood } from './foods.ts'

interface Part2Recipe {
  n: number
  name: string
  ingredients: Ingredient[]
  expected: { protein: number; fiber: number; points: number; polyphenols: boolean }
}

const line = (name: string, key: string, amount: number, unit: string): Ingredient => ({
  name,
  food: verifiedFood(key),
  amount,
  unit,
})
const flavor = (name: string, unit = 'tsp'): Ingredient => ({ name, amount: 1, unit, counted: false })

const cocoa = () => line('cocoa', 'cocoa', 1, 'tbsp')
const oats = (g: number) => line('rolled oats', 'rolled oats', g, 'g')
const berries = () => [
  line('blueberries', 'blueberries', 33.333, 'g'),
  line('blackberries', 'blackberries', 33.333, 'g'),
  line('raspberries', 'raspberries', 33.333, 'g'),
]
const flax = () => line('flaxseed', 'ground flax', 1, 'tbsp, ground')
const almonds = () => line('almonds', 'almonds', 15, 'g')
const pea = (g: number) => line('pea protein', 'pea protein powder', g, 'g')
const soy90 = () => line('soy milk', 'fortified soy milk', 90, 'ml')
const soyCup = () => line('soy milk', 'fortified soy milk', 1, 'cup')
const chia = () => line('chia', 'chia', 1, 'tbsp')
const dates = () => line('dates', 'dates', 30, 'g')
const hemp = () => line('hemp hearts', 'hemp hearts', 15, 'g')
const tahini = () => line('tahini', 'tahini', 1, 'tbsp')
const greek = () => line('Greek yogurt', 'Greek yogurt', 150, 'g')
const mango = () => line('mango', 'mango', 100, 'g')
const banana = () => line('banana', 'banana', 100, 'g')
const pumpkinSeeds = () => line('pumpkin seeds', 'pumpkin seeds', 1, 'tbsp')
const sesame = () => line('sesame seeds', 'sesame seeds', 1, 'tbsp')
const walnuts = () => line('walnuts', 'walnuts', 15, 'g')
const pistachios = () => line('pistachios', 'pistachios', 15, 'g')
const quinoa = () => line('quinoa', 'quinoa', 150, 'g')

export const PART2: Part2Recipe[] = [
  { n: 1, name: 'Cocoa tri berry baked oats', expected: { protein: 25.5, fiber: 15.0, points: 10, polyphenols: true },
    ingredients: [cocoa(), oats(40), ...berries(), flax(), almonds(), pea(15), soy90()] },
  { n: 2, name: 'Vanilla strawberry baked oats', expected: { protein: 24.7, fiber: 12.5, points: 10, polyphenols: true },
    ingredients: [oats(40), line('strawberries', 'strawberries', 100, 'g'), chia(), almonds(), pea(15), soy90(), flavor('vanilla')] },
  { n: 3, name: 'Honey blackberry quinoa porridge', expected: { protein: 35.1, fiber: 15.3, points: 8, polyphenols: true },
    ingredients: [quinoa(), line('blackberries', 'blackberries', 100, 'g'), chia(), line('almond butter', 'almond butter', 1, 'tbsp'), pea(30), flavor('honey')] },
  { n: 4, name: 'Pumpkin spice yogurt bowl', expected: { protein: 27.8, fiber: 8.3, points: 7, polyphenols: true },
    ingredients: [oats(50), dates(), hemp(), line('pecans', 'pecans', 1, 'tbsp'), greek(), flavor('pumpkin spice')] },
  { n: 5, name: 'Chai spice yogurt bowl', expected: { protein: 26.3, fiber: 10.4, points: 8, polyphenols: true },
    ingredients: [oats(50), dates(), flax(), tahini(), greek(), flavor('chai spice')] },
  { n: 6, name: 'Cardamom mango overnight oats', expected: { protein: 28.7, fiber: 7.6, points: 10, polyphenols: true },
    ingredients: [oats(40), mango(), hemp(), tahini(), greek(), flavor('cardamom')] },
  { n: 7, name: 'Coffee banana overnight oats', expected: { protein: 18.0, fiber: 9.3, points: 8, polyphenols: true },
    ingredients: [oats(40), banana(), pumpkinSeeds(), walnuts(), soyCup(), flavor('espresso', 'shot')] },
  { n: 8, name: 'Citrus mango quinoa porridge', expected: { protein: 20.1, fiber: 8.5, points: 9, polyphenols: false },
    ingredients: [quinoa(), mango(), sesame(), pistachios(), line('2% milk', 'dairy milk', 1, 'cup'), flavor('orange zest')] },
  { n: 9, name: 'Maple blueberry smoothie', expected: { protein: 18.4, fiber: 9.7, points: 6, polyphenols: true },
    ingredients: [oats(40), line('blueberries', 'blueberries', 100, 'g'), pumpkinSeeds(), pistachios(), soyCup(), flavor('maple syrup')] },
  { n: 10, name: 'Chocolate banana smoothie', expected: { protein: 18.3, fiber: 11.9, points: 9, polyphenols: true },
    ingredients: [cocoa(), oats(40), banana(), sesame(), walnuts(), soyCup()] },
]
