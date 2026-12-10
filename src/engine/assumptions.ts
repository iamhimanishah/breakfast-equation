import type { Food } from './types.ts'

export interface AssumptionGroup {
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
}

/**
 * Groups "<food>: <note>" assumptions by food, in first-seen order.
 * A note goes under the one counted line whose own notes hold it ("oats: ..." under "organic oats").
 * Otherwise its prefix matches a line by its typed name, its food's USDA name, or the start of
 * either ("pea protein" matches "pea protein powder"). A note with no colon that starts with a
 * line's USDA name ("X lists no zinc") goes under that line. Other notes with no prefix go under
 * "General", last. A food's "lists no" notes merge into one.
 */
export function groupAssumptions(assumptions: string[], lines: GroupLine[]): AssumptionGroup[] {
  const groups = new Map<string, AssumptionGroup>()
  const general: string[] = []
  for (const a of assumptions) {
    const at = a.indexOf(': ')
    // Some engine notes read "<USDA name> lists no zinc; ..." with no colon.
    const named = at > 0 ? undefined : lines.find((l) => l.food && norm(a).startsWith(`${norm(l.food.name)} `))
    if (at <= 0 && !named?.food) {
      if (!general.includes(a)) general.push(a)
      continue
    }
    const head = named?.food ? named.food.name : a.slice(0, at)
    const prefix = norm(head)
    const note = named?.food ? a.slice(head.length + 1) : a.slice(at + 2)
    const names = (l: GroupLine) => [norm(l.name), ...(l.food ? [norm(l.food.name)] : [])]
    // The line that made the note: "milk: 2% milk assumed" belongs to "warm milk", not "almond milk".
    // Only when exactly one counted line holds it: a split line's parts share one note.
    const owners = lines.filter((l) => l.counted !== false && (l.matchAssumptions?.includes(a) || l.assumptions?.includes(a)))
    const line =
      (owners.length === 1 ? owners[0] : undefined) ??
      named ??
      lines.find((l) => names(l).some((n) => n === prefix || n.startsWith(`${prefix} `) || prefix.startsWith(`${n} `)))
    const key = line ? `line:${norm(line.name)}` : `text:${prefix}`
    const group = groups.get(key) ?? {
      food: line ? line.name : head,
      ...(line?.food ? { fdcId: line.food.fdcId, source: line.food.source } : {}),
      notes: [],
    }
    if (!group.notes.includes(note)) group.notes.push(note)
    groups.set(key, group)
  }
  const merged = [...groups.values()].map((g) => ({ ...g, notes: mergeMissing(g.notes) }))
  return general.length > 0 ? [...merged, { food: 'General', notes: general }] : merged
}

const MISSING = /^(?:USDA )?lists no (.+); counted as 0$/

/** Folds a food's "lists no X; counted as 0" notes (from the matcher and the engine) into one, where the first was. */
function mergeMissing(notes: string[]): string[] {
  const names: string[] = []
  for (const n of notes) for (const name of MISSING.exec(n)?.[1].split(', ') ?? []) if (!names.includes(name)) names.push(name)
  if (names.length === 0) return notes
  const first = notes.findIndex((n) => MISSING.test(n))
  const rest = notes.filter((n) => !MISSING.test(n))
  rest.splice(first, 0, `lists no ${names.join(', ')}; counted as 0`)
  return rest
}
