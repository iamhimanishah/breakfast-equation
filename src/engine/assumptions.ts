import type { Food } from './types.ts'

export interface AssumptionGroup {
  /** Unique within one result: two lines typed the same still get different keys. */
  key: string
  /** The line's name as typed, or the prefix as written when no line matches, or "General". */
  food: string
  fdcId?: number
  source?: Food['source']
  notes: string[]
}

const norm = (s: string) => s.toLowerCase().trim()

/** A recipe line as grouping needs it: its notes, when given, say which line a note came from. */
export interface GroupLine {
  name: string
  food?: Food
  assumptions?: string[]
  matchAssumptions?: string[]
  /** False for a line that isn't counted; its notes never place another line's note. */
  counted?: boolean
  /** The line as typed: the parts of a split line share it, and so do lines typed the same way. */
  raw?: string
  /** Set on each part of a split line ("strawberries and blueberries"). */
  split?: { index: number; of: number }
}

/**
 * Groups "<food>: <note>" assumptions by food, in first-seen order.
 * - A note the parts of one split line share (its split, its range) goes in a group named after
 *   the whole typed line, even after a part is unticked.
 * - Otherwise a note goes under the one counted line whose own notes hold it ("oats: ..." under
 *   "organic oats"), even a note with no prefix ("1 counted as one label serving").
 * - Otherwise a prefix matches a line by its food's exact USDA name, then by its typed name, its
 *   food's USDA name, or the start of either ("pea protein" matches "pea protein powder").
 * - When two lines are typed the same and hold different foods, a note naming only that typed name
 *   gets its own group, unless no counted line holds it, it isn't about an unticked line typed that
 *   way, and a food is named exactly like it.
 * - A note with no colon that starts with a line's USDA name ("X lists no zinc") goes under that
 *   line. Other notes with no prefix go under "General", last.
 * A food's "lists no" notes merge into one.
 */
export function groupAssumptions(assumptions: string[], lines: GroupLine[]): AssumptionGroup[] {
  const groups = new Map<string, AssumptionGroup>()
  const general: string[] = []
  const add = (key: string, food: string, line: GroupLine | undefined, note: string) => {
    const group = groups.get(key) ?? {
      key,
      food,
      ...(line?.food ? { fdcId: line.food.fdcId, source: line.food.source } : {}),
      notes: [],
    }
    if (!group.notes.includes(note)) group.notes.push(note)
    groups.set(key, group)
  }
  // Two lines typed the same can hold different foods: keep their notes apart by fdcId.
  const lineKey = (l: GroupLine) => `line:${norm(l.name)}:${l.food?.fdcId ?? ''}`
  const names = (l: GroupLine) => [norm(l.name), ...(l.food ? [norm(l.food.name)] : [])]
  for (const a of assumptions) {
    const holders = lines.filter((l) => l.matchAssumptions?.includes(a) || l.assumptions?.includes(a))
    // A split line's own notes (the split, a range) are in every part's `assumptions`: they belong to the
    // whole typed line, even after a part is unticked. A part's food notes (`matchAssumptions`) stay with
    // it, even when the line is typed twice. Two lines typed the same way aren't parts: no split mark.
    const parts = lines.filter((l) => l.assumptions?.includes(a))
    const wholeLine = parts.length > 1 && parts.every((l) => l.split !== undefined && l.raw === parts[0].raw)
    // The one counted line whose own notes declare this exact note owns it ("milk: 2% milk assumed"
    // belongs to "warm milk", not "almond milk").
    const owners = holders.filter((l) => l.counted !== false)
    const owner = !wholeLine && owners.length === 1 ? owners[0] : undefined
    const at = a.indexOf(': ')
    // Some engine notes read "<USDA name> lists no zinc; ..." with no colon.
    const named = at > 0 ? undefined : lines.find((l) => l.food && norm(a).startsWith(`${norm(l.food.name)} `))
    if (at <= 0 && !named?.food) {
      // No "<food>: " prefix: under the one line that made it ("1 counted as one label serving"), else General.
      if (owner) add(lineKey(owner), owner.name, owner, a)
      else if (!general.includes(a)) general.push(a)
      continue
    }
    // A quoted prefix names a whole typed line ('"strawberries and blueberries": split evenly').
    const head = named?.food ? named.food.name : a.slice(0, at).replace(/^"(.+)"$/, '$1')
    const prefix = norm(head)
    const note = named?.food ? a.slice(named.food.name.length + 1) : a.slice(at + 2)
    // A note named after a food belongs to that food's line, not an earlier line whose name it starts with.
    const exact = lines.find((l) => l.food && norm(l.food.name) === prefix)
    // Two lines typed the same ("yogurt") with different foods: a note naming only that typed name can't be placed.
    const typed = lines.filter((l) => norm(l.name) === prefix)
    const ambiguous = new Set(typed.map((l) => l.food?.fdcId)).size > 1
    // With an ambiguous name, a food named like it ("YOGURT", an AI estimate "skyr") takes only notes no
    // counted line holds and that aren't about an unticked line typed that way ("skyr: not counted").
    const uncounted = lines.some((l) => l.counted === false && l.raw !== undefined && norm(l.raw) === prefix)
    const line = wholeLine
      ? undefined
      : (owner ??
        named ??
        (ambiguous
          ? owners.length === 0 && !uncounted
            ? exact
            : undefined
          : (exact ??
            lines.find((l) => names(l).some((n) => n === prefix || n.startsWith(`${prefix} `) || prefix.startsWith(`${n} `))))))
    if (line) add(lineKey(line), line.name, line, note)
    else add(`text:${prefix}`, head, undefined, note)
  }
  const merged = [...groups.values()].map((g) => ({ ...g, notes: mergeMissing(g.notes, g.source === 'estimate') }))
  return general.length > 0 ? [...merged, { key: 'general', food: 'General', notes: general }] : merged
}

const MISSING = /^(?:USDA |the AI estimate )?(?:lists|gives) no (.+); counted as 0$/

/**
 * Folds a food's "lists no X; counted as 0" notes (from the matcher, the engine and an AI estimate's pick)
 * into one, where the first was. For an AI estimate the merged note says the values come from the estimate.
 */
function mergeMissing(notes: string[], estimate: boolean): string[] {
  const names: string[] = []
  for (const n of notes) for (const name of MISSING.exec(n)?.[1].split(', ') ?? []) if (!names.includes(name)) names.push(name)
  if (names.length === 0) return notes
  const first = notes.findIndex((n) => MISSING.test(n))
  const rest = notes.filter((n) => !MISSING.test(n))
  rest.splice(first, 0, `${estimate ? 'the AI estimate gives no' : 'lists no'} ${names.join(', ')}; counted as 0`)
  return rest
}
