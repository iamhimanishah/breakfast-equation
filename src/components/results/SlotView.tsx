import { useEffect, useId, useRef, useState } from 'react'
import { SLOT_LABELS, SLOTS, slotSummary, typedLine, type DraftLine, type Slot } from '../../engine/index.ts'

/** The six slots of the breakfast equation, filled by this recipe. Changing a slot changes no number. */
export function SlotView({ lines, onLines }: { lines: DraftLine[]; onLines: (lines: DraftLine[]) => void }) {
  const id = useId()
  const summary = slotSummary(lines)
  // The slot chosen in each unslotted line's picker, waiting for its Place button.
  const [chosen, setChosen] = useState<Record<string, Slot>>({})
  const [status, setStatus] = useState('')
  // After a line moves, focus goes to its new control: its Remove button or its picker.
  const focusNext = useRef<string | null>(null)
  useEffect(() => {
    if (!focusNext.current) return
    document.getElementById(focusNext.current)?.focus()
    focusNext.current = null
  }, [lines])

  const choose = (typed: string, slot: Slot | '') =>
    setChosen((c) => {
      const next = { ...c }
      if (slot) next[typed] = slot
      else delete next[typed]
      return next
    })

  const removeId = (typed: string) => `${id}-remove-${typed}`
  const pickerId = (typed: string) => `${id}-picker-${typed}`

  // Setting a slot sets it on every row of the same typed line ("2-0", "2-1").
  const setSlot = (typed: string, slot: Slot | undefined) =>
    onLines(lines.map((l) => (typedLine(l) === typed ? { ...l, slot } : l)))

  const place = (typed: string, name: string) => {
    const slot = chosen[typed]
    if (!slot) return
    focusNext.current = removeId(typed)
    choose(typed, '')
    setStatus(`${name} placed in ${SLOT_LABELS[slot]}.`)
    setSlot(typed, slot)
  }

  const remove = (typed: string, name: string, slot: Slot) => {
    focusNext.current = pickerId(typed)
    setStatus(`${name} taken out of ${SLOT_LABELS[slot]}. It is now under Not in a slot.`)
    setSlot(typed, undefined)
  }

  const unslottedLines = summary.unslotted.filter((l, i, all) => all.findIndex((x) => typedLine(x) === typedLine(l)) === i)
  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="results-sub">
        The six slots
      </h3>
      <ul className="slots">
        {summary.slots.map((s) => (
          <li key={s.slot} className={`slot${s.warning ? ' slot-warn' : ''}`}>
            <span className="slot-name">{SLOT_LABELS[s.slot]}</span>
            {s.picks.length > 0 ? (
              <ul className="slot-picks">
                {s.picks.map((p) => (
                  <li key={p.id}>
                    <span>{p.name}</span>
                    <button
                      type="button"
                      id={removeId(p.id)}
                      className="small slot-remove"
                      aria-label={`Take ${p.name} out of ${SLOT_LABELS[s.slot]}`}
                      onClick={() => remove(p.id, p.name, s.slot)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <span>Empty</span>
            )}
            {s.warning && s.picks.length > 0 && <span className="slot-note">{s.warning}</span>}
            {s.picks.length === 0 && <span className="slot-note">Add one for balance</span>}
          </li>
        ))}
      </ul>
      {unslottedLines.length > 0 && (
        <div className="unslotted">
          <span className="slot-name">Not in a slot</span>
          {unslottedLines.map((l) => {
            const typed = typedLine(l)
            return (
              <div key={typed} className="unslotted-item">
                <label htmlFor={pickerId(typed)}>{l.name}</label>
                <select
                  id={pickerId(typed)}
                  value={chosen[typed] ?? ''}
                  onChange={(e) => choose(typed, e.target.value as Slot | '')}
                >
                  <option value="">Pick a slot</option>
                  {SLOTS.map((s) => (
                    <option key={s} value={s}>
                      {SLOT_LABELS[s]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="small"
                  disabled={!chosen[typed]}
                  aria-label={`Place ${l.name}`}
                  onClick={() => place(typed, l.name)}
                >
                  Place
                </button>
              </div>
            )
          })}
        </div>
      )}
      <p role="status" className="visually-hidden">
        {status}
      </p>
      <p className="hint small">Part 1: one pick per slot, up to two fruits. Slots don't change any number.</p>
    </section>
  )
}
