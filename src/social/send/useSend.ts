import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { parseRecipe } from '../../engine/parse.ts'
import { ApiError, messageOf, sendRecipe, type Person, type SendInput } from '../api.ts'
import { looksEmpty } from '../name.ts'
import { pushToast } from '../toasts.ts'
import { MAX_SERVINGS } from './limits.ts'
import { useStepMedia, type StepMedia } from './step-media-context.ts'
import { dropSentDraft, type Attempt, type Draft, type useDraft } from './useDraft.ts'

/** The draft as it went out, for the confirmation, and who got it. */
export type SentDraft = { draft: Draft; to: Person[] }
/** Why a send didn't work, for the stage where that can be put right. */
export type SendFailure = { stage: 3 | 4; badRecipients: boolean; message: string }

type Answer = { to: Person[] } | { error: unknown }
type Take = (answer: Answer) => void
/** A send, and how the page takes its answer. `answer` is null until that comes. `names` are whom it is for. */
type Running = { id: string; names: string[]; answer: Answer | null; take: Take }

/** The sends without an answer yet, by id. One can outlast its page, which can even be open again by then. */
const onTheWay = new Map<string | undefined, Running>()

/** The failures that came after their page was left, by send id. The page says them when it opens again. */
const unsaid = new Map<string, Answer>()

export const isOnTheWay = ({ attempt }: Draft) => onTheWay.has(attempt?.id)

function start(input: SendInput, names: string[], take: Take) {
  const running: Running = { id: input.id, names, answer: null, take }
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

/** What goes out, less the files and friends, as text to compare. */
const recipeOf = (draft: Draft) => JSON.stringify(inputOf(draft, {}))

/** Whether the attempt was to send this recipe to these friends, in any order. */
const isFor = ({ recipe, to }: Attempt, draft: Draft, friends: string[]) =>
  recipe === recipeOf(draft) && to.length === friends.length && to.every((id) => friends.includes(id))

/** Whether this is still what went out under the id. Another tab may have changed it since, or be about to on an earlier stage. */
const isSent = (id: string) => (draft: Draft) => draft.attempt?.id === id && draft.stage === 4 && isFor(draft.attempt, draft, draft.recipients)

/** Sends the draft, and holds what became of that for the page. */
export function useSend(userId: string, { draft, update, clear }: ReturnType<typeof useDraft>) {
  const { media, clear: clearMedia } = useStepMedia()
  const [sent, setSent] = useState<SentDraft | null>(null)
  const [failure, setFailure] = useState<SendFailure | null>(null)
  // False once the page is gone.
  const here = useRef(false)
  // The photos belong to a recipe that went out. A page that is just going no longer gets that from `sent`.
  const photosSent = useRef(false)
  // Only changes along with the draft, `sent` or `failure`, so the page is always drawn again.
  const running = onTheWay.get(draft.attempt?.id)
  // Said once: it goes with its stage.
  if (failure && failure.stage !== draft.stage) setFailure(null)

  const onOpen = useEffectEvent(() => {
    here.current = true
    const id = draft.attempt?.id ?? ''
    const failed = unsaid.get(id)
    // Said once, also when it came while this page was drawn, and so is in `running` too.
    unsaid.delete(id)
    if (running) handOver(running, (answer) => take(running.id, answer, running.names))
    else if (failed) take(id, failed)
  })
  const onLeave = useEffectEvent(() => {
    // After useDraft's own cleanup, so the draft is saved and closed by now.
    here.current = false
    letPhotosGo()
  })
  useEffect(() => {
    onOpen()
    return () => onLeave()
  }, [])

  /** They stay for a preview of what was sent, until the page moves on or is left. The recipe owns the uploads. */
  function letPhotosGo() {
    if (photosSent.current) clearMedia({ keepUploads: true })
    photosSent.current = false
  }

  /** `names` are the picked friends', for the toast if it fails after the page is left. */
  function send(recipientIds: string[], names: string[]) {
    const input = inputOf(draft, media)
    const files = JSON.stringify(input.steps.map((step) => step.media?.key ?? null))
    let id = ''
    // From the newest draft, so that two quick presses find the same id and are one send.
    update(({ attempt: last }) => {
      const again = last !== null && isFor(last, draft, recipientIds) && (last.media === null || last.media === files)
      id = again ? last.id : crypto.randomUUID()
      return { attempt: { id, recipe: recipeOf(draft), media: files, to: recipientIds } }
    })
    if (onTheWay.has(id)) return
    setFailure(null)
    start({ id, ...input, recipientIds }, names, (answer) => take(id, answer, names))
  }

  function take(id: string, answer: Answer, names: string[] = []) {
    if (!here.current) {
      // What went out is not offered again. After a failure everything stays as it was, until the page opens again and says why.
      // A toast tells of it meanwhile, on whatever page is open.
      if ('error' in answer) {
        unsaid.set(id, answer)
        pushToast(userId, { kind: 'unsent', names })
      } else if (dropSentDraft(userId, isSent(id))) clearMedia({ keepUploads: true })
      return
    }
    if ('to' in answer) {
      setSent({ draft, to: answer.to })
      photosSent.current = true
      clear(isSent(id))
      return
    }
    const code = answer.error instanceof ApiError ? answer.error.code : null
    // An upload has expired. The steps stay marked, so their cards say which photos to add again.
    const badMedia = code === 'bad_media'
    if (badMedia) {
      clearMedia()
      // Not if another tab has started over since.
      update(({ attempt }) => (attempt?.id === id ? { stage: 3 } : {}))
    }
    setFailure({ stage: badMedia ? 3 : 4, badRecipients: code === 'bad_recipients', message: messageOf(answer.error) })
  }

  function sendAnother() {
    setSent(null)
    letPhotosGo()
  }

  return { sending: running !== undefined, sent, failure, send, sendAnother }
}
