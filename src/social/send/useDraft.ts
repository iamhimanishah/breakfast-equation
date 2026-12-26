import { useEffect, useEffectEvent, useReducer, useState } from 'react'
import { STEP_ACTIONS, type DraftStep } from './breakdown.ts'

export type IngredientRow = { id: string; name: string; qty: string; unit: string }
export type StepRow = DraftStep & {
  id: string
  /** It has a photo or video. The file itself is not kept here, so a reload loses it. */
  media: boolean
  /** The text in its open editor, not saved to the step yet, or null while that is closed. */
  edit: string | null
}
/** What a list was made from. The same text can give another list under another title. */
export type MadeFrom = { text: string; title: string }
/** The last press of Send. Pressed again for the same, it uses the same id, so that the Worker takes both for one send. */
export type Attempt = {
  id: string
  /** What went out as JSON, without the files. */
  recipe: string
  /** The key of each step's file as JSON, or null once a reload has lost them. Any others then count as the same. */
  media: string | null
  /** Who it went to, less those who are no longer friends. */
  to: string[]
}
export type Draft = {
  stage: 1 | 2 | 3 | 4
  title: string
  /** The title the page put in itself, or ''. While it is still the title, that of another recipe takes its place. */
  filledTitle: string
  text: string
  ingredients: IngredientRow[]
  ingFrom: MadeFrom | null
  steps: StepRow[]
  stepsFrom: MadeFrom | null
  recipients: string[]
  attempt: Attempt | null
}

/** A change to the draft. As a function it builds on the newest draft, where the one last shown may be behind. */
export type DraftChange = Partial<Draft> | ((draft: Draft) => Partial<Draft>)

const VERSION = 1
const SAVE_AFTER_MS = 300

const freshDraft = (): Draft => ({
  stage: 1,
  title: '',
  filledTitle: '',
  text: '',
  ingredients: [],
  ingFrom: null,
  steps: [],
  stepsFrom: null,
  recipients: [],
  attempt: null,
})

const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b)
/** Nothing in it for the person to lose. */
export const isFresh = (draft: Draft) => same({ ...draft, filledTitle: '' }, freshDraft())

type Check = (value: unknown) => boolean
const isString: Check = (v) => typeof v === 'string'
const isStringOrNull: Check = (v) => v === null || typeof v === 'string'
const listOf = (check: Check): Check => (v) => Array.isArray(v) && v.every(check)

/** An object with exactly these keys, each passing its check. */
const shaped = (checks: Record<string, Check>): Check => (v) =>
  typeof v === 'object' &&
  v !== null &&
  Object.keys(v).length === Object.keys(checks).length &&
  Object.entries(checks).every(([key, check]) => key in v && check((v as Record<string, unknown>)[key]))

const isMadeFrom = shaped({ text: isString, title: isString })
const isMadeFromOrNull: Check = (v) => v === null || isMadeFrom(v)
const isAttempt = shaped({ id: isString, recipe: isString, media: isStringOrNull, to: listOf(isString) })

const isStored = shaped({
  v: (v) => v === VERSION,
  stage: (v) => v === 1 || v === 2 || v === 3 || v === 4,
  title: isString,
  filledTitle: isString,
  text: isString,
  ingredients: listOf(shaped({ id: isString, name: isString, qty: isString, unit: isString })),
  ingFrom: isMadeFromOrNull,
  steps: listOf(
    shaped({
      id: isString,
      text: isString,
      action: (v) => (STEP_ACTIONS as readonly unknown[]).includes(v),
      media: (v) => typeof v === 'boolean',
      edit: isStringOrNull,
    }),
  ),
  stepsFrom: isMadeFromOrNull,
  recipients: listOf(isString),
  attempt: (v) => v === null || isAttempt(v),
})

const keyFor = (userId: string) => `be-send-draft:${userId}`

// Storage can be missing, full or refused. The page then works without keeping the draft.
function load(userId: string): Draft {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(keyFor(userId)) ?? 'null')
    if (!isStored(stored)) return freshDraft()
    const { v: _, ...draft } = stored as Draft & { v: number }
    return draft
  } catch {
    return freshDraft()
  }
}

function save(userId: string, draft: Draft) {
  try {
    if (isFresh(draft)) localStorage.removeItem(keyFor(userId))
    else localStorage.setItem(keyFor(userId), JSON.stringify({ v: VERSION, ...draft }))
  } catch {
    // Not kept.
  }
}

/** Removes the kept draft if it is what went out, for a send whose page was left before the answer. */
export function dropSentDraft(userId: string, isSent: (kept: Draft) => boolean): boolean {
  if (!isSent(load(userId))) return false
  save(userId, freshDraft())
  return true
}

/** One person's draft while the page holds it. It takes no change once it is closed. */
function openDraft(userId: string, opening: Opening) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let unsaved = false
  // As it is on the device.
  let kept = load(userId)
  const store = {
    userId,
    draft: opening(kept),
    closed: false,
    set(draft: Draft) {
      store.draft = draft
      // Not every update changes something: the friends may load with nobody gone.
      if (!unsaved && same(draft, kept)) return
      unsaved = true
      // At once, so that no other tab saves an older draft over it. A run of changes, as in typing, waits for a pause.
      if (timer) clearTimeout(timer)
      else store.flush()
      timer = setTimeout(() => {
        timer = undefined
        store.flush()
      }, SAVE_AFTER_MS)
    },
    flush() {
      if (!unsaved) return
      unsaved = false
      kept = store.draft
      save(userId, kept)
    },
    /** Takes over what another tab has saved, unless there is something to save here first. */
    follow(opening: Opening) {
      if (unsaved) return
      kept = load(userId)
      store.draft = opening(kept)
    },
    /** Takes changes and saves on pagehide. What it returns saves the rest and closes the draft. */
    open() {
      store.closed = false
      window.addEventListener('pagehide', store.flush)
      return () => {
        window.removeEventListener('pagehide', store.flush)
        store.flush()
        store.closed = true
      }
    },
  }
  return store
}

/** How a kept draft is to open, for a page that can't open it as it was. */
type Opening = (kept: Draft) => Draft

/** One person's unsent recipe, kept on this device. */
export function useDraft(userId: string, opening: Opening = (kept) => kept) {
  const [held, setStore] = useState(() => openDraft(userId, opening))
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  let store = held
  // Another person: their draft, from this render on.
  if (held.userId !== userId) {
    store = openDraft(userId, opening)
    setStore(store)
  }

  // Closed when the page goes away or the person changes, so an update or clear held from then
  // does nothing.
  useEffect(() => store.open(), [store])

  // Another tab has saved or removed the draft.
  const onStorage = useEffectEvent(({ key }: StorageEvent) => {
    if (key !== keyFor(userId)) return
    store.follow(opening)
    redraw()
  })
  useEffect(() => {
    const listener = (e: StorageEvent) => onStorage(e)
    window.addEventListener('storage', listener)
    return () => window.removeEventListener('storage', listener)
  }, [])

  function set(draft: Draft) {
    store.set(draft)
    redraw()
  }

  return {
    draft: store.draft,
    update(change: DraftChange) {
      if (store.closed) return
      set({ ...store.draft, ...(typeof change === 'function' ? change(store.draft) : change) })
    },
    /** Empties it, or only if `when` holds for the newest draft. */
    clear(when: (draft: Draft) => boolean = () => true) {
      if (store.closed || !when(store.draft)) return
      set(freshDraft())
      store.flush()
    },
  }
}
