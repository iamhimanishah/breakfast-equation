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
// A line starting with one of these is an instruction. Separate from the action keywords, which
// include food words.
const COOKING_VERBS = new Set(
  ('add assemble bake beat blend boil brush chill chop combine cook cool cover crack cut dice drain drizzle flip ' +
    'fold fry garnish grate grill halve heat knead layer leave let mash melt microwave mix peel place poach pour ' +
    'preheat put remove rest rinse roast roll scoop scramble season serve set simmer slice soak spoon spread ' +
    'sprinkle squeeze steam stir toast top toss transfer wash warm whisk').split(' '),
)
// "1.", "1)", a bullet or dash, or "Step 4". "1.5 cups" is not a marker.
const MARKER = /^(?:step\s*\d+\s*[.:]?|\d+[.)]|[-*•·–])\s+/i
const STEP_LABEL = /^step\s*\d+\s*[.:]?$/i
const STARTS_WITH_AMOUNT = /^[\d½¼¾⅓⅔⅛]/
// "20 minutes" at the start of a wrapped line is not an ingredient row.
const NOT_FOOD = /^(?:seconds?|secs?|minutes?|mins?|hours?|hrs?|degrees?)\b/i
// Servings, yield and time lines. They aren't instructions. parse.ts's time pattern isn't used
// here: it needs no colon, so it would take "Cook 2 eggs".
const METADATA =
  /^(?:(?:serves|servings|makes|yields?)\s*:?\s*(?:about\s+)?\d|(?:servings|yields?)\s*:|(?:prep|cook|total)(?:\s+time\s*(?::|(?:about\s+)?\d)|\s*:\s*(?:about\s+)?\d))/i

function isMetadata(line: string): boolean {
  if (STEP_LABEL.test(line)) return true
  const bare = line.replace(MARKER, '')
  // A line that goes on to another sentence may hold a step, so keep it.
  return METADATA.test(bare) && !/[.!?]\s+\S/.test(bare)
}

const startsWithVerb = (bare: string) => COOKING_VERBS.has(/^[a-z]+/i.exec(bare)?.[0].toLowerCase() ?? '')

/** Whether a line is an ingredient row, which is not a step. In doubt it is not. */
function isIngredient(line: string): boolean {
  const marker = MARKER.exec(line)?.[0] ?? ''
  const bare = line.slice(marker.length)
  if (/^step/i.test(marker) || startsWithVerb(bare)) return false
  const numbered = /^\d/.test(marker)
  if (numbered && !STARTS_WITH_AMOUNT.test(bare)) return false
  // A sentence isn't a row. A number marker's own period doesn't make one.
  const sentence = numbered ? bare : line
  if (/[.!?]$/.test(sentence) || /[.!?]\s+[A-Z]/.test(sentence)) return false
  const { amount, name, notes } = parseLine(bare)
  if (NOT_FOOD.test(name)) return false
  return (amount !== undefined || notes.includes('to taste')) && name.split(' ').length <= 6
}

function isInstruction(line: string): boolean {
  const bare = line.replace(MARKER, '')
  return /[.!?]["')\]]*$/.test(bare) || /[.!?]\s+\S/.test(bare) || startsWithVerb(bare)
}

/** Rejoins wrapped lines: a line that starts in lowercase, has no list marker and isn't an
 * ingredient row continues the one before it, unless that one ended its sentence. A null is a
 * gap that nothing joins across. */
function unwrap(lines: (string | null)[]): string[] {
  const out: string[] = []
  let open = false
  for (const line of lines) {
    if (line === null) {
      open = false
      continue
    }
    if (open && /^\p{Ll}/u.test(line) && !MARKER.test(line) && !isIngredient(line)) out[out.length - 1] += ` ${line}`
    else out.push(line)
    open = !/[.!?]["')\]]*$/.test(line)
  }
  return out
}

/** The lines that make up the method. None means the text has no instructions. Blank lines
 * are gaps. */
function methodLines(lines: string[]): string[] {
  if (lines.some((l) => METHOD_HEADING.test(l))) {
    // Every method section, each running to the next heading.
    let inMethod = false
    return unwrap(
      lines.flatMap((l) => {
        if (!HEADING.test(l)) return inMethod ? [l || null] : []
        inMethod = METHOD_HEADING.test(l)
        return [null]
      }),
    )
  }
  const candidates = lines.map((l) => (!l || HEADING.test(l) || isIngredient(l) ? null : l))
  return candidates.some((l) => l !== null && isInstruction(l)) ? unwrap(candidates) : []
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

export function breakDown(text: string, title?: string): DraftStep[] {
  // As in the prototype, the example has hand-written steps.
  if (text === EXAMPLE.text) return EXAMPLE.steps.map((s) => ({ ...s }))
  const whole = text.trim()
  if (!whole) return []

  const lines = whole.split('\n').map((l) => l.trim())
  // A first line repeating the title isn't a step, unless it reads as one.
  if (lines[0].toLowerCase() === title?.trim().toLowerCase() && !isInstruction(lines[0])) lines.shift()
  const sentences = methodLines(lines.filter((l) => !isMetadata(l)))
    .flatMap((line) => line.replace(MARKER, '').split(/(?<=[.!?])\s+/))
    .map((s) => s.replace(/[.!\s]+$/, ''))
    .filter((s) => /[\p{L}\p{N}]/u.test(s))

  const parts = merge(sentences.flatMap(cap))
  if (parts.length === 0) parts.push(whole)
  return parts.map((p) => ({ text: p, action: actionFor(p) }))
}
