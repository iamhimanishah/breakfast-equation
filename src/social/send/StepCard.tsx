import { useEffect, useId, useRef, type ChangeEvent } from 'react'
import Figure from '../figure/Figure.tsx'
import { looksEmpty } from '../name.ts'
import { usePrefersReducedMotion } from '../reduced-motion.ts'
import { actionFor, STEP_ACTIONS, type StepAction } from './breakdown.ts'
import { MAX_STEP_TEXT } from './limits.ts'
import { useStepMedia, type StepMedia } from './step-media-context.ts'
import type { StepRow } from './useDraft.ts'

type Props = {
  step: StepRow
  number: number
  head: string | null
  /** The only step there is, so it can't be deleted. */
  only: boolean
  onChange(patch: Partial<StepRow>): void
  onRemove(): void
}

/** One step: the chef acting it out, its text, action and optional photo. A new one has only its text until that is saved. */
export default function StepCard({ step, number, head, only, onChange, onRemove }: Props) {
  const headingId = useId()
  const actionId = useId()

  return (
    <div className="card step-card" role="group" aria-labelledby={headingId}>
      <div className="step-tile">
        <Figure action={step.action} head={head} size={150} label={`You, ${step.action}`} />
      </div>
      <div className="step-body">
        <h3 id={headingId} className="step-num" tabIndex={-1}>
          Step {number}
        </h3>
        <StepText step={step} onChange={onChange} onRemove={onRemove} />
        {step.text !== '' && (
          <>
            <div className="step-action">
              <label htmlFor={actionId}>Action</label>
              <select id={actionId} className="field" value={step.action} onChange={(e) => onChange({ action: e.target.value as StepAction })}>
                {STEP_ACTIONS.map((action) => (
                  <option key={action} value={action}>
                    {action[0].toUpperCase() + action.slice(1)}
                  </option>
                ))}
              </select>
            </div>
            <div className="step-foot">
              <PhotoOrVideo step={step} onChange={onChange} />
              <button
                type="button"
                className="btn btn-quiet btn-sm step-delete"
                aria-disabled={only || undefined}
                onClick={() => {
                  if (!only) onRemove()
                }}
              >
                Delete step
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** The text with Edit, or its open editor. */
function StepText({ step: { text, edit }, onChange, onRemove }: Pick<Props, 'step' | 'onChange' | 'onRemove'>) {
  const field = useRef<HTMLTextAreaElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const counterId = useId()
  const open = edit !== null
  const wasOpen = useRef(open)

  // Edit moves focus to the end of the text, Save and Cancel back to Edit. An editor found open takes none.
  useEffect(() => {
    if (open && !wasOpen.current) {
      field.current?.focus()
      field.current?.setSelectionRange(field.current.value.length, field.current.value.length)
    } else if (!open && wasOpen.current) editButton.current?.focus()
    wasOpen.current = open
  }, [open])

  if (edit === null) {
    return (
      <>
        <div className="step-text-row">
          <p className="step-text">{text}</p>
          <button ref={editButton} type="button" className="link-btn" onClick={() => onChange({ edit: text })}>
            Edit
          </button>
        </div>
        {text.length > MAX_STEP_TEXT && (
          <p className="friends-error">
            This step is {text.length} characters. Shorten it to {MAX_STEP_TEXT} or less.
          </p>
        )}
      </>
    )
  }

  const isNew = text === ''
  const typed = edit.trim().replace(/\s*\n\s*/g, ' ')
  const tooLong = typed.length > MAX_STEP_TEXT
  const blocked = tooLong || looksEmpty(typed)

  function save() {
    if (!blocked) onChange({ text: typed, edit: null, ...(isNew && { action: actionFor(typed) }) })
  }

  function cancel() {
    if (isNew) onRemove()
    else onChange({ edit: null })
  }

  return (
    <div
      className="step-edit"
      onKeyDown={(e) => {
        // While composing (Japanese, say), Escape only closes the keyboard's suggestions.
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) cancel()
      }}
    >
      {/* No maxLength: it would cut a paste without saying so. */}
      <textarea
        ref={field}
        className="field"
        rows={4}
        aria-label="Step text"
        aria-invalid={tooLong || undefined}
        aria-describedby={counterId}
        value={edit}
        onChange={(e) => onChange({ edit: e.target.value })}
      />
      {/* The counter is silent. This is said once, as the limit is passed. */}
      <p className="friends-error" aria-live="polite">
        {tooLong && `Shorten it to ${MAX_STEP_TEXT} or less.`}
      </p>
      <div className="step-edit-foot">
        <span id={counterId} className={tooLong ? 'step-count step-count-over' : 'step-count'}>
          {typed.length} / {MAX_STEP_TEXT}
        </span>
        <button type="button" className="btn btn-quiet btn-sm" onClick={cancel}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary btn-sm" aria-disabled={blocked || undefined} onClick={save}>
          Save
        </button>
      </div>
    </div>
  )
}

/** What a step's file is doing, in words. `lost` is a file that went with a reload, or expired before the send. */
function statusOf(file: StepMedia | undefined, lost: boolean): string {
  switch (file?.status) {
    case 'preparing':
      return 'Getting it ready'
    case 'uploading':
      return 'Uploading'
    case 'ready':
      return file.type === 'image' ? 'Photo added' : 'Video added'
    case 'failed':
      return file.message
    default:
      return lost ? "Your photo or video wasn't kept. Add it again." : ''
  }
}

/** The step's photo or video. One button adds, cancels or removes it, so the focus always has a place to stay. */
function PhotoOrVideo({ step, onChange }: Pick<Props, 'step' | 'onChange'>) {
  const { media, attach, remove } = useStepMedia()
  const reducedMotion = usePrefersReducedMotion()
  const picker = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const statusId = useId()
  const file: StepMedia | undefined = media[step.id]
  const lost = !file && step.media
  const failed = file?.status === 'failed'
  const empty = !file || failed

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0]
    // Emptied, so the same file can be picked again.
    e.target.value = ''
    if (!picked) return
    attach(step.id, picked)
    // For a step that lost its file in a reload this changes no mark, but has the draft saved as it opened then:
    // with a file here again, the next visit couldn't tell that the last attempt's are gone.
    onChange({ media: true })
  }

  function takeAway() {
    remove(step.id)
    onChange({ media: false })
  }

  return (
    <div className="step-media">
      {file?.status === 'ready' &&
        (file.type === 'image' ? (
          <img className="step-thumb" src={file.url} alt="Your photo for this step" />
        ) : (
          // The key makes a new element when the setting changes: autoplay only counts as a video loads.
          <video
            key={String(reducedMotion)}
            className="step-thumb"
            src={file.url}
            aria-label="Your video for this step"
            muted
            loop
            playsInline
            autoPlay={!reducedMotion}
          />
        ))}
      <p id={statusId} className={failed ? 'friends-error' : lost ? 'friends-hint' : 'step-status'} aria-live="polite">
        {statusOf(file, lost)}
      </p>
      {file?.status === 'uploading' && <progress aria-labelledby={statusId} value={file.progress} />}
      <input ref={picker} type="file" accept="image/*,video/*" hidden onChange={onPick} />
      <button ref={button} type="button" className="btn btn-quiet btn-sm" onClick={empty ? () => picker.current?.click() : takeAway}>
        {empty ? (
          <>
            Add your photo or video <span className="step-optional">(optional)</span>
          </>
        ) : file.status === 'ready' ? (
          'Remove'
        ) : (
          'Cancel'
        )}
      </button>
      {lost && (
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={() => {
            onChange({ media: false })
            button.current?.focus()
          }}
        >
          Dismiss
        </button>
      )}
    </div>
  )
}
