// What stages 1 and 2 fill in from the pasted text: the title, the ingredient rows and the steps.

import { looksEmpty } from '../name.ts'
import { breakDown, EXAMPLE, ingredientLines, recipeTitleLine, recipeTitleWords, type DraftStep } from './breakdown.ts'
import { MAX_AMOUNT, MAX_INGREDIENT_NAME, MAX_INGREDIENTS } from './limits.ts'
import { linesOf, sameLine } from './lines.ts'
import type { IngredientRow } from './useDraft.ts'

const MAX_FILLED_TITLE = 40

const spaced = (s: string) => s.replace(/\s+/g, ' ')

/** Cuts at the last space that fits, else at the limit, never inside a surrogate pair. */
function cut(s: string, max: number): string {
  if (s.length <= max) return s
  const space = s.lastIndexOf(' ', max)
  return (space > 0 ? s.slice(0, space) : s.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')).trimEnd()
}

/** The typed title, or the recipe's title line cut short. */
export function fillTitle(title: string, text: string): string {
  if (!looksEmpty(title)) return title.trim()
  return cut(spaced(recipeTitleLine(text)), MAX_FILLED_TITLE) || 'My recipe'
}

/** A filled-in title once the text has changed. It gives way to a title line that the text before didn't
 * have, so taking lines out never changes it. */
export function refillTitle(title: string, text: string, before: string): string {
  const line = recipeTitleLine(text)
  const isNew = line !== '' && !linesOf(before).some((l) => sameLine(l, line))
  return fillTitle(isNew ? '' : title, text)
}

/** The words of a title to compare: "Pancakes!" and "pancake" are the same. */
const wordsOf = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map((word) => word.replace(/s$/, ''))

/** What breakDown and ingredientLines take as the title: the whole title line when it starts with
 * the title, since a filled title is that line cut short, or when it holds every word of a typed one,
 * as "Best Ever Fluffy Pancakes" does of "Pancakes". */
export function titleLine(text: string, title: string): string {
  // As the rules read it, so it matches its line: "Pancakes #breakfast" is "Pancakes breakfast" there.
  const line = recipeTitleWords(text)
  const words = wordsOf(title)
  const inLine = wordsOf(line)
  const held = words.length > 0 && words.every((word) => inLine.includes(word))
  return held || spaced(line).toLowerCase().startsWith(spaced(title).toLowerCase()) ? line : title
}

const newRow = (fields: Omit<IngredientRow, 'id'>): IngredientRow => ({ id: crypto.randomUUID(), ...fields })
export const emptyRow = () => newRow({ name: '', qty: '', unit: '' })

/** How many ingredients the text holds, which can be more than the rows kept. */
export function countIngredients(text: string, title: string): number {
  return text === EXAMPLE.text ? EXAMPLE.ingredients.length : ingredientLines(text, titleLine(text, title)).length
}

export function ingredientRows(text: string, title: string): IngredientRow[] {
  // As with its steps, the example has hand-written rows.
  if (text === EXAMPLE.text) return EXAMPLE.ingredients.map(newRow)
  const rows = ingredientLines(text, titleLine(text, title))
    .slice(0, MAX_INGREDIENTS)
    .map(({ name, amount, unit }) =>
      newRow({
        name: cut(name, MAX_INGREDIENT_NAME),
        qty: amount === undefined ? '' : String(Math.round(amount * 100) / 100).slice(0, MAX_AMOUNT),
        unit: unit.slice(0, MAX_AMOUNT),
      }),
    )
  return rows.length ? rows : [emptyRow()]
}

export function recipeSteps(text: string, title: string): DraftStep[] {
  return breakDown(text, titleLine(text, title))
}
