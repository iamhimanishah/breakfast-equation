import { ALIASES, type Slot } from '../data/aliases.ts'
import type { DraftLine } from './draft.ts'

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

/** Part 1 allows up to two fruits; the other slots take one pick (several proteins are fine, as in Part 1's example). */
const FRUIT_LIMIT = 2

export interface SlotSummary {
  slots: { slot: Slot; picks: string[]; warning?: string }[]
  /** Counted lines with no slot, for the person to place. */
  unslotted: DraftLine[]
}

/** The typed line a row came from: split rows ("2-0", "2-1") share one. */
const typedLine = (line: DraftLine) => line.id.split('-')[0]

export function slotSummary(lines: DraftLine[]): SlotSummary {
  const counted = lines.filter((l) => l.counted)
  const picks = new Map<Slot, Map<string, string[]>>(SLOTS.map((s) => [s, new Map()]))
  const unslotted: DraftLine[] = []
  for (const line of counted) {
    if (!line.slot) {
      unslotted.push(line)
      continue
    }
    const group = picks.get(line.slot)!
    const key = typedLine(line)
    group.set(key, [...(group.get(key) ?? []), line.name])
  }
  return {
    slots: SLOTS.map((slot) => {
      const names = [...picks.get(slot)!.values()].map((parts) => parts.join(', '))
      const warning =
        names.length === 0
          ? 'Empty: add one for balance'
          : slot === 'fruit' && names.length > FRUIT_LIMIT
            ? `${names.length} fruits: Part 1 allows up to two`
            : undefined
      return { slot, picks: names, ...(warning ? { warning } : {}) }
    }),
    unslotted,
  }
}
