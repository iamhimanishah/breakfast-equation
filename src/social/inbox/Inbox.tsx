import { useEffect, useId, useRef, useState } from 'react'
import { ApiError, faceUrl, messageOf, openRecipe, type InboxCard, type OpenedRecipe } from '../api.ts'
import Head from '../Head.tsx'
import { Page } from '../pages.tsx'
import { usePrefersReducedMotion } from '../reduced-motion.ts'
import StoryViewer from '../viewer/StoryViewer.tsx'
import { useInbox } from './useInbox.ts'
import './inbox.css'

/** As long as the card's CSS transition. */
const FADE_MS = 450
const WATCHED = "Recipe watched. It's gone now."

/** A card the shared poll no longer has, kept by the page where it stood: while it plays, then while it fades. */
type Held = { card: InboxCard; at: number }

/** The recipes waiting for this person, each a sealed card that plays once in the viewer. */
export default function Inbox() {
  const { cards, remove } = useInbox()
  const reduced = usePrefersReducedMotion()
  const [opening, setOpening] = useState<string | null>(null)
  const [watching, setWatching] = useState<(Held & { recipe: OpenedRecipe }) | null>(null)
  const [fading, setFading] = useState<Held | null>(null)
  const [said, setSaid] = useState('')
  // The place in the list whose card takes focus once a card has gone, or null.
  const [focusAt, setFocusAt] = useState<{ at: number } | null>(null)
  const busy = useRef(false)
  const list = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const fadeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(fadeTimer.current), [])

  // After the viewer has handed focus back to its opener, which is on its way out.
  useEffect(() => {
    if (!focusAt) return
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>('.seal:not(.seal-fading)') ?? [])]
    const target = buttons[Math.min(focusAt.at, buttons.length - 1)] ?? root.current?.querySelector<HTMLElement>('h1')
    target?.focus()
  }, [focusAt])

  const held = [watching, fading].filter((h): h is Held => h !== null).sort((a, b) => a.at - b.at)
  const shown = cards.filter((c) => !held.some((h) => h.card.id === c.id))
  for (const h of held) shown.splice(Math.min(h.at, shown.length), 0, h.card)

  async function watch(card: InboxCard) {
    // One open at a time: a second tap, or a tap on another card, waits for this one.
    if (busy.current) return
    busy.current = true
    setOpening(card.id)
    setSaid('')
    const at = shown.findIndex((c) => c.id === card.id)
    try {
      const recipe = await openRecipe(card.id)
      remove(card.id)
      setWatching({ card, at, recipe })
    } catch (e) {
      setSaid(messageOf(e))
      if (e instanceof ApiError && e.code === 'gone') {
        remove(card.id)
        setFocusAt({ at })
      }
    } finally {
      busy.current = false
      setOpening(null)
    }
  }

  function closed() {
    if (!watching) return
    const { card, at } = watching
    setWatching(null)
    setSaid(WATCHED)
    clearTimeout(fadeTimer.current)
    if (reduced) setFading(null)
    else {
      setFading({ card, at })
      fadeTimer.current = setTimeout(() => setFading(null), FADE_MS)
    }
    setFocusAt({ at })
  }

  return (
    <div ref={root}>
      <Page title="Inbox" lede="Each recipe plays once. Then it's gone.">
        {shown.length > 0 ? (
          <div ref={list} className="inbox-list">
            {shown.map((card) => (
              <Seal
                key={card.id}
                card={card}
                opening={opening === card.id}
                fading={fading?.card.id === card.id}
                onOpen={() => void watch(card)}
              />
            ))}
          </div>
        ) : (
          <div className="card empty">
            <h2 className="empty-title">All caught up</h2>
            <p>No recipes waiting.</p>
          </div>
        )}
        <p className="inbox-status" role="status">
          {said}
        </p>
      </Page>
      {watching && (
        <StoryViewer key={watching.card.id} title={watching.recipe.title} from={watching.recipe.from} steps={watching.recipe.steps} onClose={closed} />
      )}
    </div>
  )
}

type SealProps = { card: InboxCard; opening: boolean; fading: boolean; onOpen(): void }

/** One recipe, unopened. A fading card has been watched, so it is out of reach. */
function Seal({ card: { title, from }, opening, fading, onOpen }: SealProps) {
  const hintId = useId()
  return (
    <button
      type="button"
      className={fading ? 'seal seal-fading' : 'seal'}
      aria-label={`Watch ${title} from ${from.name}`}
      aria-describedby={hintId}
      aria-disabled={opening || undefined}
      inert={fading || undefined}
      onClick={onOpen}
    >
      <Head src={from.faceKey ? faceUrl(from.id, from.faceKey) : null} size={52} />
      <span className="seal-words">
        <span className="seal-from">
          From{' '}
          <span className="seal-name" dir="auto">
            {from.name}
          </span>
        </span>
        <span className="seal-title">
          <bdi dir="auto">{title}</bdi>
        </span>
        <span id={hintId} className="seal-hint">
          Tap to watch. You can only watch once.
        </span>
      </span>
      <span className="seal-lock" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" focusable="false">
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
      </span>
    </button>
  )
}
