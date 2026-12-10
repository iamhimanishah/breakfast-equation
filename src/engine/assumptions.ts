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

/**
 * Groups "<food>: <note>" assumptions by food, in first-seen order. A prefix matches a line by its
 * typed name, its food's USDA name, or the start of either ("pea protein" matches "pea protein
 * powder"). A note with no colon that starts with a line's USDA name ("X lists no zinc") goes
 * under that line. Other notes with no prefix go under "General", last. A food's "lists no" notes merge into one.
 */
export function groupAssumptions(assumptions: string[], lines: { name: string; food?: Food }[]): AssumptionGroup[] {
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
    // Two lines typed the same ("yogurt") with different foods: a note naming only that can't be placed.
    const typed = lines.filter((l) => norm(l.name) === prefix)
    const ambiguous = new Set(typed.map((l) => l.food?.fdcId)).size > 1
    const line = ambiguous
      ? undefined
      : (named ??
        // A note named after a food belongs to that food's line, not an earlier line whose name it starts with.
        lines.find((l) => l.food && norm(l.food.name) === prefix) ??
        lines.find((l) => {
          const names = [norm(l.name), ...(l.food ? [norm(l.food.name)] : [])]
          return names.some((n) => n === prefix || n.startsWith(`${prefix} `) || prefix.startsWith(`${n} `))
        }))
    // Two lines typed the same ("yogurt") can hold different foods: keep their notes apart.
    const key = line ? `line:${norm(line.name)}:${line.food?.fdcId ?? ''}` : `text:${prefix}`
    const group = groups.get(key) ?? {
      key,
      food: line ? line.name : head,
      ...(line?.food ? { fdcId: line.food.fdcId, source: line.food.source } : {}),
      notes: [],
    }
    if (!group.notes.includes(note)) group.notes.push(note)
    groups.set(key, group)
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
