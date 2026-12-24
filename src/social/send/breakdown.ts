// Rules for "Break it down": pasted recipe text to at most 8 steps, each with a figure action.
// Never makes up a step.

import { parseLine } from '../../engine/parse'
import { ACTIONS, type Action } from '../figure/actions'

export type StepAction = Exclude<Action, 'wave'>
export const STEP_ACTIONS: readonly StepAction[] = ACTIONS.filter((a): a is StepAction => a !== 'wave')
export type DraftStep = { text: string; action: StepAction }

const MAX_STEPS = 8
const MAX_CHARS = 200

// The prototype's keyword map. The first match wins, so the order matters.
//   serve     serve, plate, enjoy
//   crack     crack...
//   whisk     whisk, beat
//   flip      flip, fold, turn
//   spread    spread, smear
//   toast     toast, grill
//   mash      mash, smash, crush
//   pour      pour, drizzle
//   stir      stir, mix, combine, simmer, cook
//   sprinkle  sprinkle, season, top, garnish, add
//   chop      chop, cut, slice, dice, halve, mince, peel
//   crack     egg...
//   stir      anything else
const KEYWORDS: [RegExp, StepAction][] = [
  [/\b(serve|plate|enjoy)\b/i, 'serve'],
  [/\bcrack/i, 'crack'],
  [/\b(whisk|beat)\b/i, 'whisk'],
  [/\b(flip|fold|turn)\b/i, 'flip'],
  [/\b(spread|smear)\b/i, 'spread'],
  [/\b(toast|grill)\b/i, 'toast'],
  [/\b(mash|smash|crush)\b/i, 'mash'],
  [/\b(pour|drizzle)\b/i, 'pour'],
  [/\b(stir|mix|combine|simmer|cook)\b/i, 'stir'],
  [/\b(sprinkle|season|top|garnish|add)\b/i, 'sprinkle'],
  [/\b(chop|cut|slice|dice|halve|mince|peel)\b/i, 'chop'],
  [/\begg/i, 'crack'],
]

export function actionFor(text: string): StepAction {
  return KEYWORDS.find(([re]) => re.test(text))?.[1] ?? 'stir'
}

const EXAMPLE_TEXT = [
  'Ingredients',
  '1 ripe avocado',
  '2 slices sourdough bread',
  '1 tsp lemon juice',
  '1 pinch salt',
  '1/2 tsp chili flakes',
  '1 pinch black pepper',
  '',
  'Halve the avocado and scoop it out. Mash it with salt and lemon. Toast the bread. Spread the avocado on the toast. Add chili flakes and pepper. Serve.',
].join('\n')

export const EXAMPLE = {
  title: 'Avocado toast',
  text: EXAMPLE_TEXT,
  ingredients: [
    { name: 'ripe avocado', qty: '1', unit: 'whole' },
    { name: 'sourdough bread', qty: '2', unit: 'slices' },
    { name: 'lemon juice', qty: '1', unit: 'tsp' },
    { name: 'salt', qty: '1', unit: 'pinch' },
    { name: 'chili flakes', qty: '0.5', unit: 'tsp' },
    { name: 'black pepper', qty: '1', unit: 'pinch' },
  ],
  steps: [
    { text: 'Halve the avocado and scoop it out', action: 'chop' },
    { text: 'Mash with salt and lemon', action: 'mash' },
    { text: 'Toast the bread', action: 'toast' },
    { text: 'Spread the avocado on the toast', action: 'spread' },
    { text: 'Add chili flakes and pepper', action: 'sprinkle' },
    { text: 'Serve', action: 'serve' },
  ] satisfies DraftStep[] as DraftStep[],
}

const METHOD_HEADING = /^(?:method|directions|instructions|steps|preparation)\s*:?$/i
const HEADING = /^(?:ingredients|method|directions|instructions|steps|preparation)\s*:?$/i
// "1.", "2)", "3:", "Step 4" or a bullet. "1.5 cups" is not a marker.
const MARKER = /^(?:step\s*\d+\s*[.):-]?|\d+[.):]|[-*•])\s+/i
// Servings, yield and time lines. They aren't instructions.
const METADATA =
  /^(?:(?:serves|servings|makes|yields?)\s*:?\s*(?:about\s+)?\d|(?:servings|yields?)\s*:|(?:prep|cook|total)\s+time\s*(?::|(?:about\s+)?\d))/i

function isMetadata(line: string): boolean {
  const bare = line.replace(MARKER, '')
  // A line that goes on to another sentence may hold a step, so keep it.
  return METADATA.test(bare) && !/[.!?]\s+\S/.test(bare)
}

function isIngredient(line: string, names: Set<string>): boolean {
  // A row is short and isn't a sentence, so "2 minutes more and serve." stays in the method.
  if (/[.!?]$/.test(line) || /[.!?]\s+[A-Z]/.test(line)) return false
  const { amount, name, notes } = parseLine(line)
  if (names.has(name.toLowerCase())) return true
  return (amount !== undefined || notes.includes('to taste')) && name.split(' ').length <= 6
}

function methodLines(text: string, names: Set<string>): string[] {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !isMetadata(l))
  const heading = lines.findIndex((l) => METHOD_HEADING.test(l))
  if (heading >= 0) return lines.slice(heading + 1)

  const rest = lines.filter((l) => !HEADING.test(l) && !isIngredient(l, names))
  const listed = rest.filter((l) => MARKER.test(l))
  // An unlisted sentence means the list isn't the whole method (say, bulleted ingredients
  // above a paragraph), so keep everything.
  const loose = rest.some((l) => !MARKER.test(l) && /[.!?]$/.test(l))
  return listed.length > 0 && !loose ? listed : rest
}

/** Splits text over 200 characters at punctuation, else before "and" or "then". A piece with
 * neither stays long: text is never cut, and the step editor asks the sender to shorten it. */
function cap(text: string): string[] {
  if (text.length <= MAX_CHARS) return [text]
  const boundaries = [/(?<=[,;:])\s/g, /\s(?=(?:and|then)\s)/g].map((re) => [...text.matchAll(re)].map((m) => m.index))
  // The last boundary that fits, else the first one there is.
  const at = boundaries.map((found) => found.findLast((i) => i <= MAX_CHARS)).find((i) => i !== undefined)
    ?? boundaries.flat().sort((a, b) => a - b)[0]
  if (at === undefined) return [text]
  return [text.slice(0, at).replace(/[\s,;:]+$/, ''), ...cap(text.slice(at).trim())]
}

/** Joins the shortest neighbors until there are 8. A very long method can pass 200 characters
 * per step here; text is never dropped. */
function merge(parts: string[]): string[] {
  const out = [...parts]
  while (out.length > MAX_STEPS) {
    let best = 0
    for (let i = 1; i < out.length - 1; i++) {
      if (out[i].length + out[i + 1].length < out[best].length + out[best + 1].length) best = i
    }
    out.splice(best, 2, `${out[best]}; ${out[best + 1]}`)
  }
  return out
}

export function breakDown(text: string, ingredientNames: string[] = []): DraftStep[] {
  // As in the prototype, the example has hand-written steps.
  if (text === EXAMPLE.text) return EXAMPLE.steps.map((s) => ({ ...s }))
  const whole = text.trim()
  if (!whole) return []

  const names = new Set(ingredientNames.map((n) => n.trim().toLowerCase()))
  const sentences = methodLines(whole, names)
    .flatMap((line) => line.replace(MARKER, '').split(/(?<=[.!?])\s+/))
    .map((s) => s.replace(/[.!\s]+$/, ''))
    .filter((s) => /[\p{L}\p{N}]/u.test(s))

  const parts = merge(sentences.flatMap(cap))
  if (parts.length === 0) parts.push(whole)
  return parts.map((p) => ({ text: p, action: actionFor(p) }))
}
