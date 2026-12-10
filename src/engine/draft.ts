import type { Ingredient } from './analyze.ts'
import { normalize, type Match, type Matcher } from './match.ts'
import type { ParsedLine, ParsedRecipe } from './parse.ts'
import { slotFor, type Slot } from './slots.ts'
import type { Food } from './types.ts'

/** One editable row on the confirm screen. */
export interface DraftLine {
  id: string
  raw: string
  /** The food words used for matching. */
  name: string
  /** Set when one typed line was split into several foods. */
  split?: { index: number; of: number }
  /** The Part 1 slot this food fills: from the shortlist, or picked by the person. */
  slot?: Slot
  amount?: number
  unit: string
  notes: string[]
  food?: Food
  match: Pick<Match, 'confidence' | 'reason' | 'candidates'> & { via: Match['via'] | 'user' }
  counted: boolean
  /** Why the line isn't counted, when it isn't. */
  why?: string
  /** From parsing the line (ranges, splits). */
  assumptions: string[]
  /** From the food choice (shortlist notes, missing values). Replaced when the food changes. */
  matchAssumptions: string[]
  /** The unit is a serving (a brand's label serving or an AI estimate's) that a pick set on a count; the next pick may undo it. */
  labelServing?: boolean
}

/** Uses a food's qualified portion ("tbsp, ground") when the line names the qualifier. */
function portionUnit(food: Food | undefined, unit: string, words: string[]): string {
  if (!food || !unit) return unit
  const wanted = new Set(words)
  const portion = food.portions.find((p) => {
    const [base, qualifier] = p.label.toLowerCase().split(/,\s*/)
    return base === unit && qualifier !== undefined && normalize(qualifier).every((w) => wanted.has(w))
  })
  return portion ? portion.label : unit
}

// Portion qualifiers a split line can share: "sliced" in "sliced bananas and strawberries".
const SHARED_QUALIFIERS = new Set(['sliced', 'chopped', 'diced', 'whole', 'ground', 'halved', 'mashed', 'slivered', 'shredded', 'cubed', 'crushed', 'pureed'])

function row(
  line: ParsedLine,
  id: string,
  name: string,
  amount: number | undefined,
  m: Match,
  extra: string[],
  sharedWords: string[] = [],
): DraftLine {
  // "Marked optional" wins: adding an amount later must not tick an optional line.
  const why = line.optional ? 'Marked optional' : line.amount === undefined ? 'No amount given' : undefined
  // This row's own words (a split row's part, not its siblings'), plus the line's notes.
  const words = [...normalize([name, ...line.notes].join(' ')), ...sharedWords]
  return {
    id,
    raw: line.raw,
    name,
    amount,
    unit: portionUnit(m.food, line.unit, words),
    notes: line.notes,
    food: m.food,
    slot: m.food ? slotFor(m.food.fdcId) : undefined,
    match: { confidence: m.confidence, via: m.via, reason: m.reason, candidates: m.candidates },
    counted: why === undefined,
    why,
    assumptions: [...line.assumptions, ...extra],
    matchAssumptions: m.assumptions,
  }
}

/** "mixed blueberries, blackberries and raspberries" as parts, when every part is on the shortlist. */
function splitList(name: string, matcher: Matcher): { part: string; m: Match }[] | undefined {
  if (!/,|\band\b|&/.test(name)) return undefined
  const parts = name
    .replace(/^mixed\s+/i, '')
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*/i)
    .map((p) => p.trim())
    .filter(Boolean)
  if (parts.length < 2) return undefined
  const matches = parts.map((part) => ({ part, m: matcher.matchAlias(part) }))
  if (matches.some((x) => x.m === undefined)) return undefined
  return matches as { part: string; m: Match }[]
}

export function draftRecipe(recipe: ParsedRecipe, matcher: Matcher): DraftLine[] {
  return recipe.lines.flatMap((line, i) => {
    const parts = splitList(line.name, matcher)
    if (parts) {
      const note = `"${line.name}": split evenly into ${parts.length} parts`
      const amount = line.amount === undefined ? undefined : line.amount / parts.length
      // Qualifiers written once at the front reach later parts that name none of their own.
      const leading: string[] = []
      for (const w of normalize(line.name.replace(/^mixed\s+/i, ''))) {
        if (!SHARED_QUALIFIERS.has(w)) break
        leading.push(w)
      }
      return parts.map(({ part, m }, k) => ({
        ...row(line, `${i}-${k}`, part, amount, m, [note], normalize(part).some((w) => SHARED_QUALIFIERS.has(w)) ? [] : leading),
        split: { index: k + 1, of: parts.length },
      }))
    }
    return [row(line, `${i}`, line.name, line.amount, matcher.match(line.name), [])]
  })
}

/**
 * A line with a new amount. Editing an amount never unticks a line; a line that was left out
 * only for having no amount is ticked once it has one.
 */
export function withAmount(line: DraftLine, amount: number | undefined): DraftLine {
  // A range's "used the midpoint" note only holds while the midpoint is still the amount.
  const assumptions = amount === line.amount ? line.assumptions : line.assumptions.filter((a) => !RANGE_NOTE.test(a))
  if (amount !== undefined && !line.counted && line.why === 'No amount given') {
    return { ...line, amount, assumptions, counted: true, why: undefined }
  }
  return { ...line, amount, assumptions }
}

// The parser's note for a range: "maple syrup: 2 to 3 tbsp given; used 2.5".
const RANGE_NOTE = / given; used [\d.]+$/

/** The person ticked or unticked the line: their choice replaces any automatic reason. */
export function withCounted(line: DraftLine, counted: boolean): DraftLine {
  return { ...line, counted, why: counted ? undefined : 'Unticked by you' }
}

/** Ticked lines go to the engine even without an amount, so the engine lists them as left out. */
export function toIngredients(lines: DraftLine[]): Ingredient[] {
  return lines.map((l) => ({
    name: l.name || l.raw,
    food: l.food,
    amount: l.amount ?? Number.NaN,
    unit: l.unit,
    counted: l.counted,
  }))
}

/** Assumptions from parsing and matching, for lines as they stand. Deduplicated, in order. */
export function draftAssumptions(lines: DraftLine[]): string[] {
  const out = new Set<string>()
  for (const l of lines) {
    if (l.counted) [...l.assumptions, ...l.matchAssumptions].forEach((a) => out.add(a))
    else out.add(`${l.raw}: not counted (${l.why ?? 'unticked'})`)
  }
  return [...out]
}
