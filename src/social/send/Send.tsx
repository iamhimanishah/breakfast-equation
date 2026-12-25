import { useLayoutEffect, useRef } from 'react'
import { useAuth } from '../auth-context.ts'
import ConfirmDialog from './ConfirmDialog.tsx'
import IngredientsStage from './IngredientsStage.tsx'
import RecipeStage from './RecipeStage.tsx'
import { useStepMedia } from './step-media-context.ts'
import StepsStage from './StepsStage.tsx'
import { isFresh, useDraft } from './useDraft.ts'

const STAGES = ['Recipe', 'Ingredients', 'Steps', 'Send to']

/** Title and text, ingredients, steps, then who gets it. Shown at /send. */
export default function Send() {
  const { me } = useAuth()
  // The route only exists for a signed-in person.
  const { draft, update, clear } = useDraft(me!.id)
  const { clear: clearMedia } = useStepMedia()
  const stageBox = useRef<HTMLDivElement>(null)
  const titleField = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const startOver = useRef<HTMLButtonElement>(null)
  const shownStage = useRef(draft.stage)
  const cleared = useRef(false)

  // After Start over, focus goes to the empty title. After any other change of stage, to its heading.
  // A layout effect, as in StepsStage: uploads can render this page at any time.
  useLayoutEffect(() => {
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
        ) : draft.stage === 3 ? (
          <StepsStage draft={draft} update={update} />
        ) : (
          <div className="card send-card">
            <h2 className="send-heading" tabIndex={-1}>
              Who gets {draft.title}?
            </h2>
            <div className="send-actions">
              <button type="button" className="btn btn-secondary" onClick={() => update({ stage: 3 })}>
                Back
              </button>
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        ref={dialog}
        title="Start over?"
        text="This clears the recipe on this page."
        secondary={{ label: 'Keep it' }}
        primary={{
          label: 'Start over',
          run: () => {
            cleared.current = true
            clear()
            clearMedia()
          },
        }}
        // Kept: back to the button. Cleared: the button is gone, and the effect above moves focus.
        onClose={() => startOver.current?.focus()}
      />
    </>
  )
}
