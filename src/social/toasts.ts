import { useSyncExternalStore } from 'react'

/** What a toast tells: a recipe that came in (with the sender's face, if any), or a send that failed after its page was left. */
export type ToastNews = { kind: 'recipe'; name: string; title: string; face?: string | null } | { kind: 'unsent'; names: string[] }
export type Toast = ToastNews & { id: number }

/** At most this many show at a time; a new one pushes out the oldest. */
const MAX_SHOWN = 3

let toasts: readonly Toast[] = []
let lastId = 0
const listeners = new Set<() => void>()

function set(next: readonly Toast[]) {
  toasts = next
  for (const listener of listeners) listener()
}

export function pushToast(news: ToastNews): void {
  set([...toasts, { ...news, id: ++lastId }].slice(-MAX_SHOWN))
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
