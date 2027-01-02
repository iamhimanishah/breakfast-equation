import { useSyncExternalStore } from 'react'

/**
 * What a toast tells: a recipe that came in (with the sender's face, if any), a recipe opened as the
 * Inbox was left and now waiting there, a recipe just watched and now gone, or a send that failed
 * after its page was left.
 */
export type ToastNews =
  | { kind: 'recipe'; name: string; title: string; face?: string | null }
  | { kind: 'ready'; name: string; face?: string | null }
  | { kind: 'watched'; name: string; title: string }
  | { kind: 'unsent'; names: string[] }
export type Toast = ToastNews & { id: number }

/** At most this many show at a time; a new one pushes out the oldest. */
const MAX_SHOWN = 3

let toasts: readonly Toast[] = []
let lastId = 0
const listeners = new Set<() => void>()
const evictListeners = new Set<(ids: number[]) => void>()
/** The signed-in person whose shell is showing, or null. A toast for anyone else is dropped. */
let owner: string | null = null

function set(next: readonly Toast[]) {
  toasts = next
  for (const listener of listeners) listener()
}

/** Set by the Shell from the signed-in person while it is mounted, and back to null when it goes. */
export function setToastOwner(id: string | null): void {
  owner = id
}

/** Shows the news to `ownerId` only: it is dropped unless that is who is signed in here now. */
export function pushToast(ownerId: string, news: ToastNews): void {
  if (owner === null || ownerId !== owner) return
  const next = [...toasts, { ...news, id: ++lastId }]
  const evicted = next.slice(0, -MAX_SHOWN).map((t) => t.id)
  // Told before they go, while they are still in the page.
  if (evicted.length > 0) for (const listener of evictListeners) listener(evicted)
  set(next.slice(-MAX_SHOWN))
}

/** Calls `listener` with the ids the cap is about to push out, before they leave the page. */
export function onEvict(listener: (ids: number[]) => void): () => void {
  evictListeners.add(listener)
  return () => evictListeners.delete(listener)
}

export function closeToast(id: number): void {
  if (toasts.some((t) => t.id === id)) set(toasts.filter((t) => t.id !== id))
}

/** Drops them all, so nothing of one person's is shown to the next to sign in. */
export function clearToasts(): void {
  if (toasts.length > 0) set([])
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useToasts(): readonly Toast[] {
  return useSyncExternalStore(subscribe, () => toasts)
}
