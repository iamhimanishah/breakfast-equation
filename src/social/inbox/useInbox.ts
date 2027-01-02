import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, faceUrl, getInbox, type InboxCard } from '../api.ts'
import { pushToast } from '../toasts.ts'

const POLL_MS = 30_000

export type Inbox = {
  /** Newest first. Every card is unread: opening one deletes it. */
  cards: InboxCard[]
  unread: number
  /** Polls now, unless a poll is already on its way. */
  refresh(): Promise<void>
  /** Takes a card away for good, once it has been opened. */
  remove(id: string): void
}

/** Filled by the shell, so every page shares one poll. */
export const InboxContext = createContext<Inbox | null>(null)

export function useInbox(): Inbox {
  const inbox = useContext(InboxContext)
  if (!inbox) throw new Error('useInbox needs the Shell')
  return inbox
}

const visible = () => document.visibilityState === 'visible'

/**
 * Polls the inbox every 30 s while the page is visible, and once at once when it becomes visible again.
 * A failed poll is silent and tried again at the next tick; a 401 stops it, as the person is signed out.
 * Each card not seen before gives one toast, except on the first poll, which only notes what is there.
 */
/** `ownerId`: the signed-in person, whose toasts these are. */
export function useInboxPoll(ownerId: string): Inbox {
  const [cards, setCards] = useState<InboxCard[]>([])
  // Null until the first poll has answered.
  const seen = useRef<Set<string> | null>(null)
  const removed = useRef(new Set<string>())
  const busy = useRef(false)
  const stopped = useRef(false)
  const live = useRef(false)
  // The page came back into view while a poll was on its way, so one more is owed when that settles.
  const owed = useRef(false)
  // Polls now and restarts the 30 s rhythm. Set by the effect while the shell is mounted.
  const restart = useRef<() => void>(() => {})

  // `owe`: on the page's return, a poll that finds one on its way is run once that settles.
  const poll = useCallback(async (owe = false) => {
    if (stopped.current) return
    if (busy.current) {
      if (owe) owed.current = true
      return
    }
    busy.current = true
    try {
      const list = (await getInbox()).filter((c) => !removed.current.has(c.id))
      if (!live.current) return
      const before = seen.current
      for (const { id, title, from } of list) {
        if (before && !before.has(id)) pushToast(ownerId, { kind: 'recipe', name: from.name, title, face: from.faceKey && faceUrl(from.id, from.faceKey) })
      }
      seen.current = new Set([...(before ?? []), ...list.map((c) => c.id)])
      setCards(list)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'signed_out') stopped.current = true
    } finally {
      busy.current = false
      if (owed.current) {
        owed.current = false
        if (live.current) restart.current()
      }
    }
  }, [ownerId])
  const refresh = useCallback(() => poll(), [poll])

  const remove = useCallback((id: string) => {
    removed.current.add(id)
    setCards((now) => now.filter((c) => c.id !== id))
  }, [])

  useEffect(() => {
    live.current = true
    let timer: ReturnType<typeof setInterval> | undefined
    const start = (owe = false) => {
      clearInterval(timer)
      timer = undefined
      if (!visible()) return
      void poll(owe)
      timer = setInterval(() => void poll(), POLL_MS)
    }
    const onVisibility = () => start(true)
    restart.current = start
    start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      live.current = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [poll])

  return useMemo(() => ({ cards, unread: cards.length, refresh, remove }), [cards, refresh, remove])
}
