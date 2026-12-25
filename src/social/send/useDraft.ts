import { useEffect, useReducer, useState } from 'react'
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
export type Draft = {
  stage: 1 | 2 | 3 | 4
  title: string
  text: string
  ingredients: IngredientRow[]
  ingFrom: MadeFrom | null
  steps: StepRow[]
  stepsFrom: MadeFrom | null
  recipients: string[]
}

/** A change to the draft. As a function it builds on the newest draft, where the one last shown may be behind. */
export type DraftChange = Partial<Draft> | ((draft: Draft) => Partial<Draft>)

const VERSION = 1
const SAVE_AFTER_MS = 300

const freshDraft = (): Draft => ({
  stage: 1,
  title: '',
  text: '',
  ingredients: [],
  ingFrom: null,
  steps: [],
  stepsFrom: null,
  recipients: [],
})

export const isFresh = (draft: Draft) => JSON.stringify(draft) === JSON.stringify(freshDraft())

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

const isStored = shaped({
  v: (v) => v === VERSION,
  stage: (v) => v === 1 || v === 2 || v === 3 || v === 4,
  title: isString,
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

/** One person's draft while the page holds it. It takes no change once it is closed. */
function openDraft(userId: string) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let unsaved = false
  const store = {
    userId,
    draft: load(userId),
    closed: false,
    set(draft: Draft) {
      store.draft = draft
      unsaved = true
      clearTimeout(timer)
      timer = setTimeout(store.flush, SAVE_AFTER_MS)
    },
    flush() {
      clearTimeout(timer)
      if (!unsaved) return
      unsaved = false
      save(userId, store.draft)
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

/** One person's unsent recipe, kept on this device. */
export function useDraft(userId: string) {
  const [held, setStore] = useState(() => openDraft(userId))
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  let store = held
  // Another person: their draft, from this render on.
  if (held.userId !== userId) {
    store = openDraft(userId)
    setStore(store)
  }

  // Closed when the page goes away or the person changes, so an update or clear held from then
  // does nothing.
  useEffect(() => store.open(), [store])

  function set(draft: Draft) {
    store.set(draft)
    redraw()
  }

  return {
    draft: store.draft,
    update(change: DraftChange) {
      if (!store.closed) set({ ...store.draft, ...(typeof change === 'function' ? change(store.draft) : change) })
    },
    clear() {
      if (store.closed) return
      set(freshDraft())
      store.flush()
    },
  }
}
