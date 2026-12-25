// What stages 1 and 2 fill in from the pasted text: the title and the ingredient rows.

import { looksEmpty } from '../name.ts'
import { EXAMPLE, ingredientLines } from './breakdown.ts'
import type { IngredientRow } from './useDraft.ts'

export const MAX_ROWS = 40
const MAX_FILLED_TITLE = 40
const MAX_NAME = 80
const MAX_AMOUNT = 20

/** The first line with something in it that isn't an Ingredients heading, or ''. */
function firstLine(text: string): string {
  return text.split('\n').map((l) => l.trim()).find((l) => l && !looksEmpty(l) && !/^ingredients\s*:?$/i.test(l)) ?? ''
}

const spaced = (s: string) => s.replace(/\s+/g, ' ')

/** Cuts at the last space that fits, else at the limit, never inside a surrogate pair. */
function cut(s: string, max: number): string {
  if (s.length <= max) return s
  const space = s.lastIndexOf(' ', max)
  return (space > 0 ? s.slice(0, space) : s.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')).trimEnd()
}

/** The typed title, or one from the first line of the recipe. */
export function fillTitle(title: string, text: string): string {
  if (title.trim() && !looksEmpty(title)) return title.trim()
  return cut(spaced(firstLine(text)), MAX_FILLED_TITLE) || 'My recipe'
}

/** What breakDown and ingredientLines take as the title: the whole first line when it starts with
 * the title, since a filled title is that line cut short. */
export function titleLine(text: string, title: string): string {
  const first = firstLine(text)
  return spaced(first).toLowerCase().startsWith(spaced(title).toLowerCase()) ? first : title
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
    .slice(0, MAX_ROWS)
    .map(({ name, amount, unit }) =>
      newRow({
        name: name.slice(0, MAX_NAME),
        qty: amount === undefined ? '' : String(Math.round(amount * 100) / 100).slice(0, MAX_AMOUNT),
        unit: unit.slice(0, MAX_AMOUNT),
      }),
    )
  return rows.length ? rows : [emptyRow()]
}
