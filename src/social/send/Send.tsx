import { useLayoutEffect, useRef } from 'react'
import { faceUrl } from '../api.ts'
import { useAuth } from '../auth-context.ts'
import ConfirmDialog from './ConfirmDialog.tsx'
import FriendsStage from './FriendsStage.tsx'
import IngredientsStage from './IngredientsStage.tsx'
import RecipeStage from './RecipeStage.tsx'
import Sent from './Sent.tsx'
import { useStepMedia } from './step-media-context.ts'
import StepsStage from './StepsStage.tsx'
import { isFresh, useDraft } from './useDraft.ts'
import { isOnTheWay, useSend } from './useSend.ts'

const STAGES = ['Recipe', 'Ingredients', 'Steps', 'Send to']

/** Title and text, ingredients, steps, then who gets it. Shown at /send. */
export default function Send() {
  // The route only exists for a signed-in person.
  const me = useAuth().me!
  const { media, clear: clearMedia } = useStepMedia()
  const { draft, update, clear } = useDraft(me.id, (kept) => {
    const marked = kept.steps.filter((s) => s.media)
    // Photos don't outlive a reload. The steps' cards say so, where stage 4 would leave them out without a word.
    const incomplete = marked.some((s) => media[s.id]?.status !== 'ready')
    // Without the ones that are gone, or with others in their place, it is still the same send: friends may have it already.
    const lost = marked.some((s) => !media[s.id])
    return {
      ...kept,
      stage: kept.stage === 4 && incomplete && !isOnTheWay(kept) ? 3 : kept.stage,
      attempt: kept.attempt && lost ? { ...kept.attempt, media: null } : kept.attempt,
    }
  })
  const { sending, sent, failure, send, sendAnother } = useSend(me.id, { draft, update, clear })
  const stageBox = useRef<HTMLDivElement>(null)
  const titleField = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const startOver = useRef<HTMLButtonElement>(null)
  const shownStage = useRef(draft.stage)
  const cleared = useRef(false)

  // After Start over and Send another, focus goes to the empty title. After any other change of stage, to its
  // heading, or after a send to the confirmation's.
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

      {!sent && (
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
            <button
              ref={startOver}
              type="button"
              className="link-btn send-reset"
              aria-disabled={sending || undefined}
              onClick={() => {
                if (!sending) dialog.current?.showModal()
              }}
            >
              Start over
            </button>
          )}
        </div>
      )}

      <div ref={stageBox}>
        {sent ? (
          <Sent
            to={sent.to}
            head={me.faceKey ? faceUrl(me.id, me.faceKey) : null}
            onAnother={() => {
              cleared.current = true
              sendAnother()
            }}
          />
        ) : draft.stage === 1 ? (
          <RecipeStage draft={draft} update={update} titleRef={titleField} />
        ) : draft.stage === 2 ? (
          <IngredientsStage draft={draft} update={update} />
        ) : draft.stage === 3 ? (
          <StepsStage draft={draft} update={update} notice={failure?.message} />
        ) : (
          <FriendsStage draft={draft} update={update} sending={sending} failure={failure} onSend={send} />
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
