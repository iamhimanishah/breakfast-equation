import { useEffect, useMemo, useRef } from 'react'
import { breakDown } from './breakdown.ts'
import { countIngredients, emptyRow, MAX_ROWS, titleLine } from './prefill.ts'
import type { Draft, IngredientRow } from './useDraft.ts'

const stepsFrom = (text: string, title: string) => breakDown(text, titleLine(text, title))

const FIELDS = [
  { key: 'name', label: 'Name', hint: 'Ingredient', max: 80 },
  { key: 'qty', label: 'Quantity', hint: 'Qty', max: 20 },
  { key: 'unit', label: 'Unit', hint: 'Unit', max: 20 },
] as const

type Props = { draft: Draft; update(patch: Partial<Draft>): void }

/** Stage 2: the ingredient rows, then "Break it down". */
export default function IngredientsStage({ draft, update }: Props) {
  const rows = draft.ingredients
  const list = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  // Where focus goes once the rows have changed.
  const focusAfter = useRef<{ row: number; on: 'input' | 'button' } | null>(null)
  const full = rows.length >= MAX_ROWS
  const found = useMemo(() => (draft.ingFrom === null ? 0 : countIngredients(draft.ingFrom, draft.title)), [draft.ingFrom, draft.title])

  // Both say why the list is full: more were found than fit, or no more can be added.
  const atLimit = found > MAX_ROWS ? `Only the first ${MAX_ROWS} ingredients fit.` : `A recipe can have up to ${MAX_ROWS} ingredients.`

  useEffect(() => {
    const target = focusAfter.current
    if (!target) return
    focusAfter.current = null
    const element = list.current?.children[target.row]?.querySelector<HTMLElement>(target.on)
    ;(element ?? addButton.current)?.focus()
  })

  function edit(id: string, patch: Partial<IngredientRow>) {
    update({ ingredients: rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) })
  }

  function add() {
    if (full) return
    focusAfter.current = { row: rows.length, on: 'input' }
    update({ ingredients: [...rows, emptyRow()] })
  }

  function remove(index: number) {
    focusAfter.current = { row: index, on: 'button' }
    update({ ingredients: rows.filter((_, i) => i !== index) })
  }

  function onBreakDown() {
    const { text, title, steps } = draft
    if (steps.length && draft.stepsFrom === text) return update({ stage: 3 })
    const next = stepsFrom(text, title)
    // A changed text that gives the same steps keeps the ones held. Steps can't be edited yet, so
    // different ones replace them without asking.
    const same = steps.length && draft.stepsFrom !== null && JSON.stringify(next) === JSON.stringify(stepsFrom(draft.stepsFrom, title))
    update({ stage: 3, stepsFrom: text, ...(!same && { steps: next.map((s) => ({ ...s, id: crypto.randomUUID() })) }) })
  }

  return (
    <div className="card send-card">
      <h2 className="send-heading" tabIndex={-1}>
        Ingredients for {draft.title}
      </h2>
      <p className="send-hint">Fix anything that looks off. Add, remove or change quantities.</p>
      {/* Column names for the eye; each field has its own label. */}
      <div className="ing-row ing-head" aria-hidden="true">
        <span>Ingredient</span>
        <span>Qty</span>
        <span>Unit</span>
      </div>
      <div ref={list} className="ing-list">
        {rows.map((row, i) => (
          <div key={row.id} className="ing-row" role="group" aria-label={`Ingredient ${i + 1}`}>
            {FIELDS.map((f) => (
              <input
                key={f.key}
                className={`field ing-${f.key}`}
                aria-label={f.label}
                placeholder={f.hint}
                maxLength={f.max}
                autoComplete="off"
                value={row[f.key]}
                onChange={(e) => edit(row.id, { [f.key]: e.target.value })}
              />
            ))}
            <button
              type="button"
              className="icon-btn ing-remove"
              aria-label={`Remove ${row.name.trim() || `ingredient ${i + 1}`}`}
              onClick={() => remove(i)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
        ))}
      </div>
      <p className="friends-hint" aria-live="polite">
        {full && atLimit}
      </p>
      <div>
        <button ref={addButton} type="button" className="btn btn-quiet btn-sm" aria-disabled={full || undefined} onClick={add}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
            <path d="M12 5v14M5 12h14" />
          </svg>
          Add ingredient
        </button>
      </div>
      <div className="send-actions">
        <button type="button" className="btn btn-secondary" onClick={() => update({ stage: 1 })}>
          Back
        </button>
        <button type="button" className="btn btn-primary" onClick={onBreakDown}>
          Break it down
        </button>
      </div>
    </div>
  )
}
