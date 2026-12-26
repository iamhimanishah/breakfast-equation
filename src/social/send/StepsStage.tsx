import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { breakdownWithAi, faceUrl, messageOf } from '../api.ts'
import { useAuth } from '../auth-context.ts'
import { actionFor } from './breakdown.ts'
import { MAX_STEP_TEXT, MAX_STEPS } from './limits.ts'
import { recipeSteps } from './prefill.ts'
import { useStepMedia } from './step-media-context.ts'
import StepCard from './StepCard.tsx'
import type { Draft, DraftChange, StepRow } from './useDraft.ts'

/** Below this many steps the AI offers to help. */
const ENOUGH_STEPS = 5
const EDITING = "Save or cancel the step you're editing."

type Props = {
  draft: Draft
  update(change: DraftChange): void
  /** Why the person was sent back here. */
  notice?: string
}

/** Stage 3: the steps as cards to change, and the AI's help when there are few. */
export default function StepsStage({ draft, update, notice = '' }: Props) {
  const me = useAuth().me!
  const { media, remove, busy } = useStepMedia()
  const { steps } = draft
  const [asking, setAsking] = useState(false)
  // Why the AI didn't help, or why it can't be asked yet.
  const [aiNote, setAiNote] = useState('')
  const [shownNotice, setShownNotice] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  // Finds what gets focus once a change has rendered.
  const focusNext = useRef<(() => HTMLElement | null | undefined) | null>(null)
  // False once this stage is gone, so that a late answer from the AI is dropped.
  const here = useRef(false)
  const headingId = useId()
  const whyId = useId()
  const editing = steps.some((s) => s.edit !== null)
  // A new step counts from its first Save, so there is always one that has a text.
  const only = steps.filter((s) => s.text !== '').length === 1

  // Counted as when the steps were made: under another title, the title line can be a step.
  const from = draft.stepsFrom ?? draft
  const fewFromRules = useMemo(() => recipeSteps(from.text, from.title).length < ENOUGH_STEPS, [from.text, from.title])

  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])

  // Put in once its region is on the page, so that it is announced.
  useEffect(() => queueMicrotask(() => setShownNotice(notice)), [notice])

  // A layout effect: a plain one of an earlier render (uploads cause many) could run after a click
  // and use up its focus before the change is on the page.
  useLayoutEffect(() => {
    focusNext.current?.()?.focus()
    focusNext.current = null
  })

  // The card marks its step when a file is picked, so that it can say after a reload that it is gone.
  // One that failed was never there, so its mark goes. Only as it fails, not whenever the steps
  // change: with a file for the step in another tab, the two would go on correcting each other.
  const unmarkFailed = useEffectEvent(() => {
    const failed = steps.filter((s) => s.media && media[s.id]?.status === 'failed').map((s) => s.id)
    // Only those, onto the newest steps: a key or Remove may have been pressed since these were shown.
    if (failed.length) update((now) => ({ steps: now.steps.map((s) => (failed.includes(s.id) ? { ...s, media: false } : s)) }))
  })
  useEffect(() => unmarkFailed(), [media])

  const inCard = (index: number, selector: string) => list.current?.children[index]?.querySelector<HTMLElement>(selector)

  const change = (id: string, patch: Partial<StepRow>) =>
    update((now) => ({ steps: now.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))

  function add() {
    focusNext.current = () => inCard(steps.length, 'textarea')
    update((now) => ({ steps: [...now.steps, { id: crypto.randomUUID(), text: '', action: actionFor(''), media: false, edit: '' }] }))
  }

  /** Delete step, or Cancel on a new one, which goes back to the button that added it. */
  function removeStep(index: number) {
    const { id, text } = steps[index]
    focusNext.current = text === '' ? () => addButton.current : () => inCard(Math.min(index, steps.length - 2), 'h3')
    remove(id)
    update((now) => ({ steps: now.steps.filter((s) => s.id !== id) }))
  }

  /** Puts the AI's steps in place of these. Each takes over the id of the step it replaces, and so its photo. */
  async function askAi() {
    if (asking) return
    setAiNote(editing ? EDITING : '')
    if (editing) return
    setAsking(true)
    try {
      const made = await breakdownWithAi({ title: draft.title, text: draft.text })
      if (!here.current) return
      focusNext.current = () => heading.current
      for (const { id } of steps.slice(made.length)) remove(id)
      update((now) => ({
        steps: made.map(({ text, action }, i) => ({
          id: now.steps[i]?.id ?? crypto.randomUUID(),
          text,
          action,
          media: now.steps[i]?.media ?? false,
          edit: null,
        })),
      }))
    } catch (e) {
      setAiNote(messageOf(e))
    }
    setAsking(false)
  }

  /** Why the steps can't be sent as they are, or ''. */
  function whyBlocked(): string {
    if (busy) return 'Wait for uploads to finish.'
    if (asking) return 'Wait for the AI to finish.'
    if (editing) return EDITING
    const tooLong = steps.findIndex((s) => s.text.length > MAX_STEP_TEXT)
    return tooLong < 0 ? '' : `Shorten step ${tooLong + 1} to ${MAX_STEP_TEXT} characters first.`
  }
  const why = whyBlocked()

  return (
    <div className="steps">
      <div className="steps-head">
        <h2 ref={heading} id={headingId} className="send-heading" tabIndex={-1}>
          Your {steps.length} {steps.length === 1 ? 'step' : 'steps'}
        </h2>
        <p>Change any action with its dropdown.</p>
      </div>
      <p className="friends-error" aria-live="polite">
        {shownNotice}
      </p>
      <details className="card recipe-text">
        <summary>Your recipe text</summary>
        <p>{draft.text}</p>
      </details>
      {fewFromRules && steps.length < ENOUGH_STEPS && (
        <div className="card ai-offer">
          <p>
            Only {steps.length} {steps.length === 1 ? 'step' : 'steps'}. Want help making 5 to 8? It replaces the steps below.
          </p>
          <button type="button" className="btn btn-secondary btn-sm" aria-disabled={asking || editing || undefined} onClick={() => void askAi()}>
            {asking ? 'Asking the AI' : 'Use AI'}
          </button>
          <p className="friends-error" aria-live="polite">
            {aiNote === EDITING && !editing ? '' : aiNote}
          </p>
        </div>
      )}
      {/* Off while the AI works, so that its steps can't replace a change made meanwhile. */}
      <fieldset className="step-set" disabled={asking} aria-labelledby={headingId}>
        <div ref={list} className="step-list">
          {steps.map((step, i) => (
            <StepCard
              key={step.id}
              step={step}
              number={i + 1}
              head={me.faceKey ? faceUrl(me.id, me.faceKey) : null}
              only={only}
              onChange={(patch) => change(step.id, patch)}
              onRemove={() => removeStep(i)}
            />
          ))}
        </div>
        {steps.length < MAX_STEPS && (
          <button ref={addButton} type="button" className="btn btn-quiet btn-sm" onClick={add}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Add a step
          </button>
        )}
      </fieldset>
      <div className="send-actions">
        <button type="button" className="btn btn-secondary" onClick={() => update({ stage: 2 })}>
          Back
        </button>
        <p id={whyId} className="send-why" aria-live="polite">
          {why}
        </p>
        <button
          type="button"
          className="btn btn-primary"
          aria-disabled={why !== '' || undefined}
          aria-describedby={whyId}
          onClick={() => {
            if (!why) update({ stage: 4 })
          }}
        >
          Next: choose friends
        </button>
      </div>
    </div>
  )
}
