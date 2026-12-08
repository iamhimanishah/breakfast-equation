import { ALIASES, type Slot } from '../data/aliases.ts'
import type { DraftLine } from './draft.ts'
import type { Food } from './types.ts'

export type { Slot }

export const SLOTS: readonly Slot[] = ['flavor', 'base', 'fruit', 'seeds', 'nut', 'protein']

export const SLOT_LABELS: Record<Slot, string> = {
  flavor: 'Flavor',
  base: 'Base',
  fruit: 'Fruit',
  seeds: 'Seeds',
  nut: 'Nut',
  protein: 'Protein',
}

const BY_FDC_ID = new Map<number, Slot>()
for (const alias of Object.values(ALIASES)) {
  if (alias.slot && !BY_FDC_ID.has(alias.fdcId)) BY_FDC_ID.set(alias.fdcId, alias.slot)
}

/** The slot a shortlist food fills, if any. */
export function slotFor(fdcId: number): Slot | undefined {
  return BY_FDC_ID.get(fdcId)
}

/** The slot a line gets when the person picks a food for it: the food's own shortlist slot, or none for a searched or hand-entered food (it starts as "Not in a slot"). */
export function slotOnPick(food: Pick<Food, 'fdcId' | 'source'>): Slot | undefined {
  return food.source === 'manual' ? undefined : slotFor(food.fdcId)
}

/** Part 1 allows up to two fruits; the other slots take one pick (several proteins are fine, as in Part 1's example). */
const FRUIT_LIMIT = 2

export interface SlotSummary {
  /** Each pick is one typed line: `id` is its typed-line id, `name` joins its split rows. */
  slots: { slot: Slot; picks: { id: string; name: string }[]; warning?: string }[]
  /** Counted rows with no slot, one entry per typed line, for the person to place. */
  unslotted: { id: string; name: string }[]
}

/** The typed line a row came from: split rows ("2-0", "2-1") share one. */
export const typedLine = (line: DraftLine) => line.id.split('-')[0]

export function slotSummary(lines: DraftLine[]): SlotSummary {
  const counted = lines.filter((l) => l.counted)
  const picks = new Map<Slot, Map<string, string[]>>(SLOTS.map((s) => [s, new Map()]))
  const unslotted = new Map<string, string[]>()
  for (const line of counted) {
    if (!line.slot) {
      unslotted.set(typedLine(line), [...(unslotted.get(typedLine(line)) ?? []), line.name])
      continue
    }
    const group = picks.get(line.slot)!
    const key = typedLine(line)
    group.set(key, [...(group.get(key) ?? []), line.name])
  }
  return {
    slots: SLOTS.map((slot) => {
      const names = [...picks.get(slot)!].map(([id, parts]) => ({ id, name: parts.join(', ') }))
      const warning =
        names.length === 0
          ? 'Empty: add one for balance'
          : slot === 'fruit' && names.length > FRUIT_LIMIT
            ? `${names.length} fruits: Part 1 allows up to two`
            : undefined
      return { slot, picks: names, ...(warning ? { warning } : {}) }
    }),
    unslotted: [...unslotted].map(([id, parts]) => ({ id, name: parts.join(', ') })),
  }
}

/** Puts a typed line's unslotted rows into `slot`. Rows of the same line already in a slot stay where they are. */
export function placeLine(lines: DraftLine[], typed: string, slot: Slot): DraftLine[] {
  return lines.map((l) => (typedLine(l) === typed && l.counted && !l.slot ? { ...l, slot } : l))
}

/** Takes a typed line's rows out of `slot`, leaving its rows in other slots alone. */
export function removeFromSlot(lines: DraftLine[], typed: string, slot: Slot): DraftLine[] {
  return lines.map((l) => (typedLine(l) === typed && l.slot === slot ? { ...l, slot: undefined } : l))
}
