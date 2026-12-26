import { useEffect, useId, useRef, useState } from 'react'
import { faceUrl, getFeed, messageOf, type FeedItem, type FeedPage } from './api.ts'
import { useAuth } from './auth-context.ts'
import Head from './Head.tsx'
import { exactWhen, formatWhen } from './time.ts'

const POLL_MS = 30_000

/**
 * Runs `tick` every `ms` while the tab is visible, and once right away when it becomes visible again.
 * Nothing runs while hidden or after unmount.
 */
function useWhileVisible(tick: () => void, ms: number, enabled: boolean) {
  const latest = useRef(tick)
  useEffect(() => {
    latest.current = tick
  })

  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(run, ms)
    }
    const run = () => {
      latest.current()
      schedule()
    }
    const onChange = () => {
      clearTimeout(timer)
      if (document.visibilityState === 'visible') run()
    }
    if (document.visibilityState === 'visible') schedule()
    document.addEventListener('visibilitychange', onChange)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onChange)
    }
  }, [ms, enabled])
}

/** Friends' shares, newest first, with Show more and a "New items" pill from a quiet refresh. Shown at /. */
export default function Feed() {
  const { me } = useAuth()
  const [items, setItems] = useState<FeedItem[] | null>(null)
  const [next, setNext] = useState<string | null>(null)
  const [loadError, setLoadError] = useState('')
  // A newer first page from a poll, waiting for the "New items" pill.
  const [fresh, setFresh] = useState<FeedPage | null>(null)
  const [moreBusy, setMoreBusy] = useState(false)
  const [moreError, setMoreError] = useState('')
  // The clock the relative times are read against, moved on by each poll.
  const [now, setNow] = useState(() => Date.now())
  const list = useRef<HTMLUListElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  // The row to focus once the list has rendered: 0 after the pill, the first new one after Show more.
  const focusRow = useRef<number | null>(null)
  // Bumped whenever the list is replaced, so a late Show more or poll reply is dropped.
  const version = useRef(0)
  const alive = useRef(true)
  const headingId = useId()

  function show(first: FeedPage) {
    version.current++
    setNow(Date.now())
    setItems(first.items)
    setNext(first.next)
    setFresh(null)
    setMoreError('')
  }

  async function load() {
    setLoadError('')
    try {
      const first = await getFeed()
      if (alive.current) show(first)
    } catch (e) {
      if (alive.current) setLoadError(messageOf(e))
    }
  }

  useEffect(() => {
    alive.current = true
    getFeed().then(
      (first) => alive.current && show(first),
      (e: unknown) => alive.current && setLoadError(messageOf(e)),
    )
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    const at = focusRow.current
    if (at === null || !items) return
    focusRow.current = null
    // With no rows (New items led to an empty feed), the heading keeps focus off the body.
    if (items.length === 0) heading.current?.focus()
    else list.current?.querySelectorAll<HTMLElement>(':scope > li')[at]?.focus()
  })

  const shownTop = items?.[0]?.id ?? null
  useWhileVisible(
    () => {
      const seen = version.current
      getFeed().then(
        (first) => {
          if (!alive.current || seen !== version.current) return
          setNow(Date.now())
          setFresh((first.items[0]?.id ?? null) !== shownTop ? first : null)
        },
        // A failed refresh stays quiet; the next one tries again.
        () => {},
      )
    },
    POLL_MS,
    items !== null,
  )

  async function showMore() {
    if (moreBusy || !next || !items) return
    const seen = version.current
    setMoreBusy(true)
    setMoreError('')
    try {
      const more = await getFeed(next)
      if (!alive.current || seen !== version.current) return
      focusRow.current = items.length
      setItems([...items, ...more.items])
      setNext(more.next)
    } catch (e) {
      if (alive.current && seen === version.current) setMoreError(messageOf(e))
    } finally {
      if (alive.current) setMoreBusy(false)
    }
  }

  function showFresh() {
    if (!fresh) return
    focusRow.current = 0
    show(fresh)
  }

  if (!me) return null

  return (
    <>
      <h1 ref={heading} id={headingId} className="page-title" tabIndex={-1}>
        Feed
      </h1>
      <p className="page-lede">What your friends cooked and shared. Just titles. The recipes stay a surprise.</p>

      {/* Polite, so the pill is announced when it appears without taking focus. */}
      <div className="feed-fresh" aria-live="polite">
        {fresh && (
          <button type="button" className="btn btn-primary btn-sm feed-pill" onClick={showFresh}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
            New items
          </button>
        )}
      </div>

      {!items ? (
        <div className="friends-status">
          <p className={loadError ? 'friends-error' : 'page-lede'} role={loadError ? undefined : 'status'} aria-live="polite">
            {loadError || 'Loading'}
          </p>
          {loadError && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              Retry
            </button>
          )}
        </div>
      ) : items.length === 0 ? (
        <div className="card empty">
          <p>Nothing here yet. When friends share recipes, they show up here.</p>
        </div>
      ) : (
        <>
          <ul ref={list} className="card feed-list" aria-labelledby={headingId}>
            {items.map((i) => {
              const own = i.sender.id === me.id
              return (
                <li key={i.id} className="row feed-row" tabIndex={-1}>
                  <Head src={i.sender.faceKey ? faceUrl(i.sender.id, i.sender.faceKey) : null} size={44} />
                  <div className="row-text">
                    <p className="feed-line">
                      <b>{own ? 'You' : i.sender.name}</b> shared <b><bdi>{i.title}</bdi></b> with {i.recipientCount}{' '}
                      {i.recipientCount === 1 ? 'friend' : 'friends'}
                    </p>
                    <time className="row-sub" dateTime={new Date(i.createdAt).toISOString()} title={exactWhen(i.createdAt)}>
                      {formatWhen(i.createdAt, now)}
                    </time>
                  </div>
                </li>
              )
            })}
          </ul>
          {next && (
            <div className="feed-more">
              <button type="button" className="btn btn-secondary" aria-disabled={moreBusy || undefined} onClick={() => void showMore()}>
                Show more
              </button>
            </div>
          )}
          <p className="friends-error feed-more-error" aria-live="polite">
            {moreError}
          </p>
        </>
      )}
    </>
  )
}
