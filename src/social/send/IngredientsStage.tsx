import { useLayoutEffect, useMemo, useRef } from 'react'
import type { DraftStep } from './breakdown.ts'
import ConfirmDialog from './ConfirmDialog.tsx'
import { MAX_AMOUNT, MAX_INGREDIENT_NAME, MAX_INGREDIENTS } from './limits.ts'
import { countIngredients, emptyRow, recipeSteps } from './prefill.ts'
import { useStepMedia } from './step-media-context.ts'
import type { Draft, IngredientRow } from './useDraft.ts'

/** Whether two lists of steps say and act the same. */
function sameSteps(a: DraftStep[], b: DraftStep[]) {
  return a.length === b.length && a.every((s, i) => s.text === b[i].text && s.action === b[i].action)
}

const FIELDS = [
  { key: 'name', label: 'Name', hint: 'Ingredient', max: MAX_INGREDIENT_NAME },
  { key: 'qty', label: 'Quantity', hint: 'Qty', max: MAX_AMOUNT },
  { key: 'unit', label: 'Unit', hint: 'Unit', max: MAX_AMOUNT },
] as const

type Props = { draft: Draft; update(patch: Partial<Draft>): void }

/** Stage 2: the ingredient rows, then "Break it down". */
export default function IngredientsStage({ draft, update }: Props) {
  const { ingredients: rows, ingFrom } = draft
  const list = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const breakButton = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const { clear: clearMedia } = useStepMedia()
  // Where focus goes once the rows have changed.
  const focusAfter = useRef<{ row: number; on: 'input' | 'button' } | null>(null)
  const full = rows.length >= MAX_INGREDIENTS
  const found = useMemo(() => (ingFrom === null ? 0 : countIngredients(ingFrom.text, ingFrom.title)), [ingFrom])

  // Both say why the list is full: more were found than fit, or no more can be added.
  const atLimit = found > MAX_INGREDIENTS ? `Only the first ${MAX_INGREDIENTS} ingredients fit.` : `A recipe can have up to ${MAX_INGREDIENTS} ingredients.`

  // A layout effect, as in StepsStage: uploads can render this stage at any time.
  useLayoutEffect(() => {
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

  /** On to stage 3 with the text counted as handled, and with new steps when some are given. */
  function goOn(steps?: DraftStep[]) {
    if (steps) clearMedia()
    update({
      stage: 3,
      stepsFrom: { text: draft.text, title: draft.title },
      ...(steps && { steps: steps.map((s) => ({ ...s, id: crypto.randomUUID(), media: false, edit: null })) }),
    })
  }

  function onBreakDown() {
    const { text, title, steps, stepsFrom } = draft
    // The steps stay, so what they were made from does too.
    if (steps.length && stepsFrom?.text === text) return update({ stage: 3 })
    const after = recipeSteps(text, title)
    if (!steps.length || stepsFrom === null) return goOn(after)
    // What matters is what the text gives: steps are only replaced when that changed.
    const before = recipeSteps(stepsFrom.text, stepsFrom.title)
    const changed = !sameSteps(steps, before) || steps.some((s) => s.media || s.edit !== null)
    if (sameSteps(after, before)) goOn()
    else if (changed) dialog.current?.showModal()
    else goOn(after)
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
        <button ref={breakButton} type="button" className="btn btn-primary" onClick={onBreakDown}>
          Break it down
        </button>
      </div>
      <ConfirmDialog
        ref={dialog}
        title="Update the steps?"
        text="You changed the recipe text. Updating replaces the changes and photos on your steps."
        secondary={{ label: 'Keep my steps', run: () => goOn() }}
        primary={{ label: 'Update', run: () => goOn(recipeSteps(draft.text, draft.title)) }}
        onClose={() => breakButton.current?.focus()}
      />
    </div>
  )
}
