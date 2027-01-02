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
export function useInboxPoll(): Inbox {
  const [cards, setCards] = useState<InboxCard[]>([])
  // Null until the first poll has answered.
  const seen = useRef<Set<string> | null>(null)
  const removed = useRef(new Set<string>())
  const busy = useRef(false)
  const stopped = useRef(false)
  const live = useRef(false)

  const refresh = useCallback(async () => {
    if (busy.current || stopped.current) return
    busy.current = true
    try {
      const list = (await getInbox()).filter((c) => !removed.current.has(c.id))
      if (!live.current) return
      const before = seen.current
      for (const { id, title, from } of list) {
        if (before && !before.has(id)) pushToast({ kind: 'recipe', name: from.name, title, face: from.faceKey && faceUrl(from.id, from.faceKey) })
      }
      seen.current = new Set([...(before ?? []), ...list.map((c) => c.id)])
      setCards(list)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'signed_out') stopped.current = true
    } finally {
      busy.current = false
    }
  }, [])

  const remove = useCallback((id: string) => {
    removed.current.add(id)
    setCards((now) => now.filter((c) => c.id !== id))
  }, [])

  useEffect(() => {
    live.current = true
    let timer: ReturnType<typeof setInterval> | undefined
    const start = () => {
      clearInterval(timer)
      timer = undefined
      if (!visible()) return
      void refresh()
      timer = setInterval(() => void refresh(), POLL_MS)
    }
    start()
    document.addEventListener('visibilitychange', start)
    return () => {
      live.current = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', start)
    }
  }, [refresh])

  return useMemo(() => ({ cards, unread: cards.length, refresh, remove }), [cards, refresh, remove])
}
