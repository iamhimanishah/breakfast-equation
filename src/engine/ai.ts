import type { DraftLine } from './draft.ts'
import { withAmount } from './draft.ts'
import type { Matcher } from './match.ts'
import { slotFor, slotOnPick } from './slots.ts'
import type { Food } from './types.ts'
import { toGrams } from './units.ts'
import type { ParseReply } from './worker-types.ts'

/** Notes that come from the AI: shown even on a line that isn't counted. */
export const AI_NOTE = /^AI read "|^AI: /
const fmt = (n: number) => String(Math.round(n * 1000) / 1000)

/** A line rewritten from the Worker's reading: its amount, unit and food words go through the site's own matcher. */
export function applyParse(line: DraftLine, reply: ParseReply, matcher: Matcher): DraftLine {
  const m = matcher.match(reply.food)
  const read =
    reply.amount === null
      ? `AI read "${line.raw}" as ${reply.food}, with no amount`
      : `AI read "${line.raw}" as ${[fmt(reply.amount), reply.unit, reply.food].filter(Boolean).join(' ')}`
  const base: DraftLine = {
    ...line,
    name: reply.food,
    unit: reply.unit,
    // The AI's unit is the line's own now, not a serving an earlier pick set.
    labelServing: undefined,
    food: m.food,
    slot: m.food ? slotFor(m.food.fdcId) : undefined,
    match: { confidence: m.confidence, via: m.via, reason: m.reason, candidates: m.candidates },
    matchAssumptions: m.assumptions,
    assumptions: [...line.assumptions.filter((a) => !AI_NOTE.test(a)), read, ...[...reply.notes, ...reply.assumptions].map((a) => `AI: ${a}`)],
  }
  if (reply.amount === null) return { ...base, amount: undefined, counted: false, why: 'No amount given' }
  return withAmount(base, reply.amount)
}

/**
 * The lines with a Worker reply applied to `asked`, the line as it was when the person clicked.
 * If that line has changed since (an edit, another reply, a different recipe), the reply is dropped
 * and the lines come back untouched, so a late reply never undoes newer state.
 */
export function applyIfUnchanged(lines: DraftLine[], asked: DraftLine, apply: (line: DraftLine) => DraftLine): DraftLine[] {
  const i = lines.findIndex((l) => l.id === asked.id)
  if (i === -1 || lines[i] !== asked) return lines
  return lines.map((l, j) => (j === i ? apply(l) : l))
}

/** A count ("1 Chobani ... cup") becomes servings when the picked brand or AI estimate has exactly one serving portion. */
export function withBrandServing(line: DraftLine, food: Food): DraftLine {
  if (line.unit !== '' || line.amount === undefined) return line
  const servings = food.portions.filter((p) => p.label !== 'ml')
  if (servings.length !== 1) return line
  const { label, grams } = servings[0]
  // An AI-named serving like "oz" or "g" would be read as that unit, not as the serving: skip it.
  if (food.source === 'estimate') {
    const check = toGrams(food, 1, label)
    // toGrams rounds to 4 decimals, so compare at that precision.
    if (!('grams' in check) || Math.abs(check.grams - grams) > 1e-4) return line
  }
  const n = line.amount
  // An AI estimate's serving is a guess, and says so; a brand's comes from its label.
  const kind = food.source === 'estimate' ? 'AI-estimated serving' : 'label serving'
  const note = n === 1 ? `1 counted as one ${kind} (${grams} g)` : `${fmt(n)} counted as ${fmt(n)} ${kind}s (${grams} g each)`
  // A food-choice note: the next pick replaces it, along with the unit it set.
  return { ...line, unit: label, labelServing: true, matchAssumptions: [...line.matchAssumptions, note] }
}

/** The line with a food the person picked: its own notes, its slot, and, for a brand or AI estimate, its serving. */
export function pickFood(line: DraftLine, food: Food, matcher: Matcher): DraftLine {
  // Undo a serving unit an earlier brand or AI estimate pick set, so the count is read again for this food.
  const base: DraftLine = line.labelServing ? { ...line, unit: '', labelServing: undefined } : line
  const missing = food.source === 'manual' ? [] : matcher.missingCore(food)
  const picked: DraftLine = {
    ...base,
    food,
    slot: slotOnPick(food),
    matchAssumptions: pickNotes(food, missing),
    match: { ...base.match, via: 'user', confidence: 'high', reason: 'Picked by you' },
  }
  return food.source === 'label' || food.source === 'estimate' ? withBrandServing(picked, food) : picked
}

/** The notes a picked food brings, each naming its real source. */
export function pickNotes(food: Food, missing: string[]): string[] {
  if (food.source === 'manual') return [`${food.name}: values entered by you from a label`]
  const notes: string[] = []
  if (food.source === 'estimate') {
    notes.push(`${food.name}: AI estimate, not from USDA or a label: check the package`)
    if (missing.length > 0) notes.push(`${food.name}: the AI estimate gives no ${missing.join(', ')}; counted as 0`)
    return notes
  }
  if (food.per100ml) notes.push(`${food.name}: label values are per 100 ml; counted as 1 ml = 1 g`)
  if (missing.length > 0) notes.push(`${food.name}: USDA lists no ${missing.join(', ')}; counted as 0`)
  return notes
}

/** The names of counted lines whose food is an AI estimate. */
export function estimateLines(lines: DraftLine[]): string[] {
  return lines.filter((l) => l.counted && l.food?.source === 'estimate').map((l) => l.name)
}
