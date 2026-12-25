import { useEffect, useId, useRef } from 'react'
import { useAuth } from '../auth-context.ts'
import IngredientsStage from './IngredientsStage.tsx'
import RecipeStage from './RecipeStage.tsx'
import { isFresh, useDraft } from './useDraft.ts'

const STAGES = ['Recipe', 'Ingredients', 'Steps', 'Send to']

/** Title and text, ingredients, steps, then who gets it. Shown at /send. */
export default function Send() {
  const { me } = useAuth()
  // The route only exists for a signed-in person.
  const { draft, update, clear } = useDraft(me!.id)
  const stageBox = useRef<HTMLDivElement>(null)
  const titleField = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const startOver = useRef<HTMLButtonElement>(null)
  const shownStage = useRef(draft.stage)
  const cleared = useRef(false)
  const titleId = useId()

  // After Start over, focus goes to the empty title. After any other change of stage, to its heading.
  useEffect(() => {
    if (cleared.current) titleField.current?.focus()
    else if (shownStage.current !== draft.stage) stageBox.current?.querySelector('h2')?.focus()
    cleared.current = false
    shownStage.current = draft.stage
  })

  return (
    <>
      <h1 className="page-title" tabIndex={-1}>
        Send a recipe
      </h1>
      <p className="page-lede">Your chef acts out each step. Friends get one watch.</p>

      <div className="send-bar">
        <ol className="stepper" aria-label="Progress">
          {STAGES.map((label, i) => {
            const at = i + 1
            return (
              <li
                key={label}
                className={at === draft.stage ? 'stp stp-on' : at < draft.stage ? 'stp stp-done' : 'stp'}
                aria-current={at === draft.stage ? 'step' : undefined}
              >
                <span className="stp-num">{at}</span>
                <span className="stp-label">{label}</span>
              </li>
            )
          })}
        </ol>
        <p className="sr-only">Step {draft.stage} of 4</p>
        {!isFresh(draft) && (
          <button ref={startOver} type="button" className="link-btn send-reset" onClick={() => dialog.current?.showModal()}>
            Start over
          </button>
        )}
      </div>

      <div ref={stageBox}>
        {draft.stage === 1 ? (
          <RecipeStage draft={draft} update={update} titleRef={titleField} />
        ) : draft.stage === 2 ? (
          <IngredientsStage draft={draft} update={update} />
        ) : (
          <div className="card send-card">
            <h2 className="send-heading" tabIndex={-1}>
              Your {draft.steps.length} {draft.steps.length === 1 ? 'step' : 'steps'}
            </h2>
            <div className="send-actions">
              <button type="button" className="btn btn-secondary" onClick={() => update({ stage: 2 })}>
                Back
              </button>
            </div>
          </div>
        )}
      </div>

      <dialog
        ref={dialog}
        className="dialog"
        aria-labelledby={titleId}
        // Kept: back to the button. Cleared: the button is gone, and the effect above moves focus.
        onClose={() => startOver.current?.focus()}
      >
        <h2 id={titleId}>Start over?</h2>
        <p>This clears the recipe on this page.</p>
        <div className="onboard-actions">
          <button type="button" className="btn btn-secondary btn-wide" onClick={() => dialog.current?.close()}>
            Keep it
          </button>
          <button
            type="button"
            className="btn btn-primary btn-wide"
            onClick={() => {
              cleared.current = true
              dialog.current?.close()
              clear()
            }}
          >
            Start over
          </button>
        </div>
      </dialog>
    </>
  )
}
