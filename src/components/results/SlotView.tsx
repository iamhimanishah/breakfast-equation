import { useId } from 'react'
import { SLOT_LABELS, SLOTS, slotSummary, type DraftLine, type Slot } from '../../engine/index.ts'

/** The six slots of the breakfast equation, filled by this recipe. Changing a slot changes no number. */
export function SlotView({ lines, onLines }: { lines: DraftLine[]; onLines: (lines: DraftLine[]) => void }) {
  const id = useId()
  const summary = slotSummary(lines)
  // Placing a row places every row of the same typed line ("2-0", "2-1").
  const place = (line: DraftLine, slot: Slot | undefined) => {
    const typed = line.id.split('-')[0]
    onLines(lines.map((l) => (l.id.split('-')[0] === typed ? { ...l, slot } : l)))
  }
  const unslottedLines = summary.unslotted.filter((l, i, all) => all.findIndex((x) => x.id.split('-')[0] === l.id.split('-')[0]) === i)
  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="results-sub">
        The six slots
      </h3>
      <ul className="slots">
        {summary.slots.map((s) => (
          <li key={s.slot} className={`slot${s.warning ? ' slot-warn' : ''}`}>
            <span className="slot-name">{SLOT_LABELS[s.slot]}</span>
            <span>{s.picks.length > 0 ? s.picks.join('; ') : 'Empty'}</span>
            {s.warning && s.picks.length > 0 && <span className="slot-note">{s.warning}</span>}
            {s.picks.length === 0 && <span className="slot-note">Add one for balance</span>}
          </li>
        ))}
      </ul>
      {unslottedLines.length > 0 && (
        <div className="unslotted">
          <span className="slot-name">Not in a slot</span>
          {unslottedLines.map((l) => (
            <label key={l.id} className="unslotted-item">
              <span>{l.name}</span>
              <select value="" onChange={(e) => place(l, e.target.value as Slot)}>
                <option value="">Pick a slot</option>
                {SLOTS.map((s) => (
                  <option key={s} value={s}>
                    {SLOT_LABELS[s]}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
      <p className="hint small">Part 1: one pick per slot, up to two fruits. Slots don't change any number.</p>
    </section>
  )
}
