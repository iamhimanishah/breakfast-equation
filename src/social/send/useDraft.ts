import { useEffect, useRef, useState } from 'react'
import { STEP_ACTIONS, type DraftStep } from './breakdown.ts'

export type IngredientRow = { id: string; name: string; qty: string; unit: string }
export type StepRow = DraftStep & { id: string }
export type Draft = {
  stage: 1 | 2 | 3 | 4
  title: string
  text: string
  ingredients: IngredientRow[]
  /** The text the rows were made from, and the one the steps were. */
  ingFrom: string | null
  steps: StepRow[]
  stepsFrom: string | null
  recipients: string[]
}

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
const isFrom: Check = (v) => v === null || typeof v === 'string'
const listOf = (check: Check): Check => (v) => Array.isArray(v) && v.every(check)

/** An object with exactly these keys, each passing its check. */
const shaped = (checks: Record<string, Check>): Check => (v) =>
  typeof v === 'object' &&
  v !== null &&
  Object.keys(v).length === Object.keys(checks).length &&
  Object.entries(checks).every(([key, check]) => key in v && check((v as Record<string, unknown>)[key]))

const isStored = shaped({
  v: (v) => v === VERSION,
  stage: (v) => v === 1 || v === 2 || v === 3 || v === 4,
  title: isString,
  text: isString,
  ingredients: listOf(shaped({ id: isString, name: isString, qty: isString, unit: isString })),
  ingFrom: isFrom,
  steps: listOf(shaped({ id: isString, text: isString, action: (v) => (STEP_ACTIONS as readonly unknown[]).includes(v) })),
  stepsFrom: isFrom,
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

/** One person's unsent recipe, kept on this device. */
export function useDraft(userId: string) {
  const [state, setState] = useState(() => ({ userId, draft: load(userId) }))
  let shown = state
  // Another person: their draft, from this render on.
  if (state.userId !== userId) {
    shown = { userId, draft: load(userId) }
    setState(shown)
  }
  // The newest draft with its owner, ahead of the next render, for saving.
  const latest = useRef(shown)
  const unsaved = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  function flush() {
    clearTimeout(timer.current)
    if (!unsaved.current) return
    unsaved.current = false
    save(latest.current.userId, latest.current.draft)
  }

  function set(draft: Draft) {
    latest.current = { userId, draft }
    setState(latest.current)
    unsaved.current = true
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_AFTER_MS)
  }

  // The cleanup saves what is left when the page goes away or the person changes.
  useEffect(() => {
    // Read again, now that the cleanup below has saved the person before.
    latest.current = { userId, draft: load(userId) }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
    // Only a change of person. flush reads refs, so the one made then stays right.
  }, [userId])

  return {
    draft: shown.draft,
    update: (patch: Partial<Draft>) => set({ ...latest.current.draft, ...patch }),
    clear() {
      set(freshDraft())
      flush()
    },
  }
}
