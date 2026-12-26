import { useId, type RefObject } from 'react'

type Choice = { label: string; run?(): void }

type Props = {
  ref: RefObject<HTMLDialogElement | null>
  title: string
  text: string
  secondary: Choice
  primary: Choice
  /** After any close, Escape included. */
  onClose(): void
}

/** A question with two answers. Escape gives neither. Open it with showModal on the ref. */
export default function ConfirmDialog({ ref, title, text, secondary, primary, onClose }: Props) {
  const titleId = useId()
  const button = (choice: Choice, look: string) => (
    <button
      type="button"
      className={`btn ${look} btn-wide`}
      onClick={() => {
        ref.current?.close()
        choice.run?.()
      }}
    >
      {choice.label}
    </button>
  )

  return (
    <dialog ref={ref} className="dialog" aria-labelledby={titleId} onClose={onClose}>
      <h2 id={titleId}>{title}</h2>
      <p>{text}</p>
      <div className="onboard-actions">
        {button(secondary, 'btn-secondary')}
        {button(primary, 'btn-primary')}
      </div>
    </dialog>
  )
}
