import { useId, useRef, type RefObject } from 'react'
import { looksEmpty } from '../name.ts'
import { EXAMPLE } from './breakdown.ts'
import ConfirmDialog from './ConfirmDialog.tsx'
import { MAX_RECIPE_TEXT, MAX_RECIPE_TITLE } from './limits.ts'
import { ingredientRows, refillTitle } from './prefill.ts'
import type { Draft, IngredientRow } from './useDraft.ts'

/** Whether two lists of rows say the same, whatever their ids. */
function sameRows(a: IngredientRow[], b: IngredientRow[]) {
  return a.length === b.length && a.every((r, i) => r.name === b[i].name && r.qty === b[i].qty && r.unit === b[i].unit)
}

type Props = { draft: Draft; update(patch: Partial<Draft>): void; titleRef: RefObject<HTMLInputElement | null> }

/** Stage 1: the title and the pasted recipe. */
export default function RecipeStage({ draft, update, titleRef }: Props) {
  const textField = useRef<HTMLTextAreaElement>(null)
  const titleId = useId()
  const textId = useId()
  const messageId = useId()
  const nextButton = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const blank = looksEmpty(draft.text)
  const { length } = draft.text.trim()
  const tooLong = length > MAX_RECIPE_TEXT
  const blocked = blank || tooLong

  const { ingFrom } = draft
  /** The title to go on with: the typed one, or one filled in from the text. */
  function titles(): Pick<Draft, 'title' | 'filledTitle'> {
    const { title, filledTitle, text } = draft
    if (!looksEmpty(title) && title !== filledTitle) return { title: title.trim(), filledTitle }
    const filled = refillTitle(title, text, ingFrom?.text ?? '')
    return { title: filled, filledTitle: filled }
  }

  /** On to stage 2 with the text counted as handled, and with new rows when some are given. */
  function goOn(ingredients?: IngredientRow[]) {
    const { title, filledTitle } = titles()
    update({ title, filledTitle, stage: 2, ingFrom: { text: draft.text, title }, ...(ingredients && { ingredients }) })
  }

  const rowsFromText = () => ingredientRows(draft.text, titles().title)

  function next() {
    if (blocked) return
    if (ingFrom === null) return goOn(rowsFromText())
    // The rows stay, so what they were made from does too.
    if (ingFrom.text === draft.text) return update({ ...titles(), stage: 2 })
    // What matters is what the text gives: rows are only replaced when that changed.
    const before = ingredientRows(ingFrom.text, ingFrom.title)
    const after = rowsFromText()
    if (sameRows(before, after)) goOn()
    else if (sameRows(draft.ingredients, before)) goOn(after)
    else dialog.current?.showModal()
  }

  return (
    <div className="card send-card">
      <h2 className="sr-only" tabIndex={-1}>
        Recipe
      </h2>
      <div>
        <label className="lbl" htmlFor={titleId}>
          Recipe title
        </label>
        <input
          ref={titleRef}
          id={titleId}
          className="field"
          value={draft.title}
          maxLength={MAX_RECIPE_TITLE}
          placeholder="What are you making?"
          autoComplete="off"
          onChange={(e) => update({ title: e.target.value })}
        />
      </div>
      <div>
        <div className="send-text-head">
          <label className="lbl" htmlFor={textId}>
            Recipe
          </label>
          {/* Only while empty, so it never replaces a typed recipe. */}
          {blank && (
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              onClick={() => {
                update({ title: EXAMPLE.title, filledTitle: EXAMPLE.title, text: EXAMPLE.text })
                textField.current?.focus()
              }}
            >
              Use example
            </button>
          )}
        </div>
        {/* No maxLength: it would cut a paste without saying so. */}
        <textarea
          ref={textField}
          id={textId}
          className="field"
          rows={11}
          value={draft.text}
          placeholder="Paste a recipe here: ingredients first, then the method."
          aria-invalid={tooLong || undefined}
          aria-describedby={messageId}
          onChange={(e) => update({ text: e.target.value })}
        />
        <p id={messageId} className="friends-error" aria-live="polite">
          {tooLong &&
            `Recipes can be up to ${MAX_RECIPE_TEXT.toLocaleString('en-US')} characters. This one is ${length.toLocaleString('en-US')}.`}
        </p>
      </div>
      <div className="send-actions send-actions-end">
        <button ref={nextButton} type="button" className="btn btn-primary" aria-disabled={blocked || undefined} onClick={next}>
          Next: ingredients
        </button>
      </div>
      <ConfirmDialog
        ref={dialog}
        title="Update the ingredients?"
        text="You changed the recipe text. Updating replaces the changes you made to the list."
        secondary={{ label: 'Keep my list', run: () => goOn() }}
        primary={{ label: 'Update', run: () => goOn(rowsFromText()) }}
        onClose={() => nextButton.current?.focus()}
      />
    </div>
  )
}
