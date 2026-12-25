import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { parseRecipe } from '../../engine/parse.ts'
import { ApiError, messageOf, sendRecipe, type Person, type SendInput } from '../api.ts'
import { looksEmpty } from '../name.ts'
import { useStepMedia, type StepMedia } from './step-media-context.ts'
import { dropSentDraft, type Draft, type useDraft } from './useDraft.ts'

const MAX_SERVINGS = 50

/** The draft as it went out, for the confirmation, and who got it. */
export type SentDraft = { draft: Draft; to: Person[] }
/** Why a send didn't work, for the stage where that can be put right. */
export type SendFailure = { stage: 3 | 4; badRecipients: boolean; message: string }

type Answer = { to: Person[] } | { error: unknown }
type Take = (answer: Answer) => void
/** A send, and how the page takes its answer. `answer` is null until that comes. */
type Running = { id: string; answer: Answer | null; take: Take }

/** The sends without an answer yet, by id. One can outlast its page, which can even be open again by then. */
const onTheWay = new Map<Draft['sendId'], Running>()

export const isOnTheWay = (sendId: Draft['sendId']) => onTheWay.has(sendId)

function start(input: SendInput, take: Take) {
  const running: Running = { id: input.id, answer: null, take }
  onTheWay.set(input.id, running)
  const settle = (answer: Answer) => {
    onTheWay.delete(input.id)
    running.answer = answer
    running.take(answer)
  }
  sendRecipe(input).then(
    (to) => settle({ to }),
    (error: unknown) => settle({ error }),
  )
}

/** Gives the answer to a page that was opened since: when it comes, or now if it came while that page was drawn. */
function handOver(running: Running, take: Take) {
  running.take = take
  if (running.answer) take(running.answer)
}

/** The draft as the Worker takes it. */
function inputOf({ title, text, ingredients, steps }: Draft, media: Readonly<Record<string, StepMedia>>): Omit<SendInput, 'id' | 'recipientIds'> {
  const { servings = 0 } = parseRecipe(text)
  return {
    title: title.trim(),
    ingredients: ingredients
      .filter(({ name }) => !looksEmpty(name))
      .map(({ name, qty, unit }) => ({ name: name.trim(), qty: qty.trim(), unit: unit.trim() })),
    steps: steps.map((step) => {
      const file = media[step.id]
      return { text: step.text, action: step.action, ...(file?.status === 'ready' && { media: { key: file.key, type: file.type } }) }
    }),
    ...(Number.isInteger(servings) && servings >= 1 && servings <= MAX_SERVINGS && { servings }),
  }
}

/** Sends the draft, and holds what became of that for the page. */
export function useSend(userId: string, { draft, update, clear }: ReturnType<typeof useDraft>) {
  const { media, clear: clearMedia } = useStepMedia()
  const [sent, setSent] = useState<SentDraft | null>(null)
  const [failure, setFailure] = useState<SendFailure | null>(null)
  // False once the page is gone.
  const here = useRef(false)
  // Only changes along with the draft, `sent` or `failure`, so the page is always drawn again.
  const running = onTheWay.get(draft.sendId)
  // Said once: it goes with its stage.
  if (failure && failure.stage !== draft.stage) setFailure(null)

  const onOpen = useEffectEvent(() => {
    here.current = true
    if (running) handOver(running, (answer) => take(running.id, answer))
  })
  useEffect(() => {
    onOpen()
    return () => {
      // After useDraft's own cleanup, so the draft is saved and closed by now.
      here.current = false
    }
  }, [])

  // The photos stay for a preview of what was sent, until the page moves on or is left. The recipe owns the uploads.
  const letPhotosGo = useEffectEvent(() => clearMedia({ keepUploads: true }))
  useEffect(() => (sent ? () => letPhotosGo() : undefined), [sent])

  function send(recipientIds: string[]) {
    // Read from the newest draft, so that two quick presses find the same id and are one send.
    let id = ''
    update((now) => {
      id = now.sendId ?? crypto.randomUUID()
      return { sendId: id }
    })
    if (isOnTheWay(id)) return
    setFailure(null)
    start({ id, ...inputOf(draft, media), recipientIds }, (answer) => take(id, answer))
  }

  function take(id: string, answer: Answer) {
    if (!here.current) {
      // What went out is not offered again. After a failure everything stays as it was.
      if ('to' in answer && dropSentDraft(userId, id)) clearMedia({ keepUploads: true })
      return
    }
    if ('to' in answer) {
      setSent({ draft, to: answer.to })
      clear()
      return
    }
    const code = answer.error instanceof ApiError ? answer.error.code : null
    // An upload has expired. The steps stay marked, so their cards say which photos to add again.
    const badMedia = code === 'bad_media'
    if (badMedia) {
      clearMedia()
      update({ stage: 3 })
    }
    setFailure({ stage: badMedia ? 3 : 4, badRecipients: code === 'bad_recipients', message: messageOf(answer.error) })
  }

  return { sending: running !== undefined, sent, failure, send, sendAnother: () => setSent(null) }
}
