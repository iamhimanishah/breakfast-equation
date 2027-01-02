import type { InboxCard, OpenedRecipe } from '../api.ts'

/**
 * An open that settled while no Inbox page was there to show it. The server has already deleted a
 * recipe it opened, so it is kept here until the same person's Inbox mounts again, or they sign out.
 */
export type Kept = { ownerId: string; card: InboxCard } & ({ recipe: OpenedRecipe } | { error: unknown })

let kept: Kept | null = null
/** The Inbox page mounted now, which takes a result at once. */
let listener: { ownerId: string; take(k: Kept): void } | null = null
/** Bumped at sign-out, so an open still on its way then is not kept for later. */
let generation = 0
/** The card being opened and where it stood, across the page leaving and coming back: one open at a time. */
let inFlight: { card: InboxCard; at: number } | null = null

export const openingNow = () => inFlight?.card.id ?? null
/** That card itself, for the page to keep showing when the server's list no longer has it. */
export const openingCard = () => inFlight

/** Marks an open as started. The returned function hands its result on once it has settled. */
export function startOpen(card: InboxCard, ownerId: string, at = 0): (result: { recipe: OpenedRecipe } | { error: unknown }) => 'taken' | 'kept' | 'dropped' {
  inFlight = { card, at }
  const started = generation
  return (result) => {
    if (inFlight?.card.id === card.id) inFlight = null
    if (started !== generation) return 'dropped'
    const k: Kept = { ownerId, card, ...result }
    if (listener?.ownerId === ownerId) {
      listener.take(k)
      return 'taken'
    }
    kept = k
    return 'kept'
  }
}

/**
 * Called by the Inbox page while it is mounted. Gives it what was kept for `ownerId` at once, and any
 * later result. A result kept for anyone else is thrown away, never shown.
 */
export function watchKept(ownerId: string, take: (k: Kept) => void): () => void {
  const me = { ownerId, take }
  listener = me
  const waiting = kept
  kept = null
  if (waiting?.ownerId === ownerId) take(waiting)
  return () => {
    if (listener === me) listener = null
  }
}

/** At sign-out: nothing of one person's is kept for the next. */
export function clearKept(): void {
  kept = null
  inFlight = null
  generation += 1
}
