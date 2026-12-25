import { useId, useRef, type RefObject } from 'react'
import { EXAMPLE } from './breakdown.ts'
import { fillTitle, ingredientRows } from './prefill.ts'
import type { Draft } from './useDraft.ts'

const MAX_TEXT = 4000

type Props = { draft: Draft; update(patch: Partial<Draft>): void; titleRef: RefObject<HTMLInputElement | null> }

/** Stage 1: the title and the pasted recipe. */
export default function RecipeStage({ draft, update, titleRef }: Props) {
  const textField = useRef<HTMLTextAreaElement>(null)
  const titleId = useId()
  const textId = useId()
  const messageId = useId()
  const { length } = draft.text.trim()
  const tooLong = length > MAX_TEXT
  const blocked = length === 0 || tooLong

  function next() {
    if (blocked) return
    const title = fillTitle(draft.title, draft.text)
    // Rows already made from this text are kept, with any edits.
    if (draft.ingredients.length && draft.ingFrom === draft.text) update({ title, stage: 2 })
    else update({ title, stage: 2, ingredients: ingredientRows(draft.text, title), ingFrom: draft.text })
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
          maxLength={80}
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
          {length === 0 && (
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              onClick={() => {
                update({ title: EXAMPLE.title, text: EXAMPLE.text })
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
            `Recipes can be up to ${MAX_TEXT.toLocaleString('en-US')} characters. This one is ${length.toLocaleString('en-US')}.`}
        </p>
      </div>
      <div className="send-actions send-actions-end">
        <button type="button" className="btn btn-primary" aria-disabled={blocked || undefined} onClick={next}>
          Next: ingredients
        </button>
      </div>
    </div>
  )
}
