/** A sent recipe: its limits, and the check of a POST /api/recipes body. */

import { STEP_ACTIONS } from './breakdown.ts'
import type { MediaKind } from './media.ts'
import { looksEmpty } from './names.ts'

/** The stored recipe payload, as UTF-8 JSON. */
const MAX_PAYLOAD = 32_768
export const MAX_RECIPIENTS = 50
export const MAX_RECIPE_TITLE = 80
const MAX_STEPS = 8
const MAX_STEP_TEXT = 200
const MAX_INGREDIENTS = 40
const MAX_INGREDIENT_NAME = 80
/** An ingredient's quantity, or its unit. */
const MAX_AMOUNT = 20
const MAX_SERVINGS = 50
/** A lowercase uuid, which the feed cursor depends on. */
const SEND_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

type SentStep = { text: string; action: (typeof STEP_ACTIONS)[number]; media?: { key: string; type: MediaKind } }
type Ingredient = { name: string; qty: string; unit: string }
type Send = { id: string; recipe: { title: string; steps: SentStep[]; ingredients: Ingredient[]; servings?: number }; payload: string; recipientIds: string[] }

/**
 * The recipe as it will be stored, holding only the checked fields, trimmed, with its payload JSON and who
 * it goes to; or the message naming the first field past a limit. Lengths count UTF-16 units after trimming.
 */
export function readSend(body: Record<string, unknown>): Send | string {
  const id = body.id
  if (typeof id !== 'string' || !SEND_ID.test(id)) return 'A send needs an id.'

  const title = trimmed(body.title, 1, MAX_RECIPE_TITLE)
  if (title === null || looksEmpty(title)) return `The title is 1 to ${MAX_RECIPE_TITLE} characters.`

  if (!Array.isArray(body.ingredients) || body.ingredients.length > MAX_INGREDIENTS) return `Ingredients are a list of at most ${MAX_INGREDIENTS} rows.`
  const ingredients: Ingredient[] = []
  for (const row of body.ingredients) {
    const { name, qty, unit } = fields(row)
    const checked = { name: trimmed(name, 1, MAX_INGREDIENT_NAME), qty: trimmed(qty, 0, MAX_AMOUNT), unit: trimmed(unit, 0, MAX_AMOUNT) }
    if (checked.name === null || checked.qty === null || checked.unit === null) {
      return `Each ingredient name is 1 to ${MAX_INGREDIENT_NAME} characters, with a quantity and unit of at most ${MAX_AMOUNT}.`
    }
    ingredients.push({ name: checked.name, qty: checked.qty, unit: checked.unit })
  }

  if (!Array.isArray(body.steps) || body.steps.length < 1 || body.steps.length > MAX_STEPS) return `A recipe has 1 to ${MAX_STEPS} steps.`
  const steps: SentStep[] = []
  for (const item of body.steps) {
    const step = fields(item)
    const text = trimmed(step.text, 1, MAX_STEP_TEXT)
    if (text === null) return `Each step is 1 to ${MAX_STEP_TEXT} characters.`
    const action = STEP_ACTIONS.find((known) => known === step.action)
    if (!action) return 'Each step needs an action from the list.'
    if (step.media === undefined || step.media === null) {
      steps.push({ text, action })
      continue
    }
    const { key, type } = fields(step.media)
    if (typeof key !== 'string' || (type !== 'image' && type !== 'video')) return "A step's media needs the key of an upload and a type, image or video."
    steps.push({ text, action, media: { key, type } })
  }

  const servings = body.servings ?? undefined
  if (servings !== undefined && (typeof servings !== 'number' || !Number.isInteger(servings) || servings < 1 || servings > MAX_SERVINGS)) {
    return `Servings is a whole number from 1 to ${MAX_SERVINGS}.`
  }

  const ids = body.recipientIds
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_RECIPIENTS || !ids.every((id) => typeof id === 'string') || new Set(ids).size !== ids.length) {
    return `Send to 1 to ${MAX_RECIPIENTS} different friends.`
  }

  const recipe = { title, steps, ingredients, ...(servings === undefined ? {} : { servings }) }
  const payload = JSON.stringify(recipe)
  if (new TextEncoder().encode(payload).byteLength > MAX_PAYLOAD) return `The recipe is over ${MAX_PAYLOAD / 1024} KB.`
  return { id, recipe, payload, recipientIds: ids as string[] }
}

/** A string trimmed to `min` to `max` characters, or null. Unlike text(), it measures after trimming. */
function trimmed(value: unknown, min: number, max: number): string | null {
  if (typeof value !== 'string') return null
  const s = value.trim()
  return s.length >= min && s.length <= max ? s : null
}

/** A value's fields when it is a plain object, or none. */
function fields(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}
