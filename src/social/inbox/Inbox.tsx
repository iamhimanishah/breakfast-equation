import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { ApiError, faceUrl, messageOf, openRecipe, type InboxCard, type OpenedRecipe } from '../api.ts'
import { useAuth } from '../auth-context.ts'
import Head from '../Head.tsx'
import { Page } from '../pages.tsx'
import { usePrefersReducedMotion } from '../reduced-motion.ts'
import { pushToast } from '../toasts.ts'
import StoryViewer from '../viewer/StoryViewer.tsx'
import { openingCard, openingNow, startOpen, watchKept, type Kept } from './kept.ts'
import { useInbox } from './useInbox.ts'
import './inbox.css'

/** As long as the card's CSS transition. */
const FADE_MS = 450

/** A card the shared poll no longer has, kept by the page where it stood: while it opens, plays, then fades. */
type Held = { card: InboxCard; at: number }

/** The recipes waiting for this person, each a sealed card that plays once in the viewer. */
export default function Inbox() {
  const { cards, refresh, remove } = useInbox()
  const ownerId = useAuth().me?.id ?? ''
  const reduced = usePrefersReducedMotion()
  // An open can still be on its way from before the page was left.
  const [opening, setOpening] = useState<string | null>(openingNow)
  const [watching, setWatching] = useState<(Held & { recipe: OpenedRecipe }) | null>(null)
  const [fading, setFading] = useState<Held | null>(null)
  const [said, setSaid] = useState('')
  // The place in the list whose card takes focus once a card has gone, or null.
  const [focusAt, setFocusAt] = useState<{ at: number } | null>(null)
  // The card this page opened and where it stood, so its result goes back to that place.
  const tapped = useRef<{ id: string; at: number } | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const fadeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(fadeTimer.current), [])
  // The last poll can be up to 30 s old. A poll already on its way is not asked for twice.
  useEffect(() => void refresh(), [refresh])

  // An open's result: this page's own, or one that settled while the page was away. A kept recipe
  // plays at once; a kept error is said once.
  const settled = useEffectEvent((k: Kept) => {
    setOpening(null)
    const here = tapped.current?.id === k.card.id ? tapped.current.at : null
    tapped.current = null
    // This Shell's own remove: the one the tap closed over may belong to a Shell that has since gone.
    if ('recipe' in k || isGone(k.error)) remove(k.card.id)
    if ('recipe' in k) {
      setWatching({ card: k.card, at: here ?? 0, recipe: k.recipe })
      return
    }
    setSaid(messageOf(k.error))
    if (here !== null && isGone(k.error)) setFocusAt({ at: here })
  })
  useEffect(() => watchKept(ownerId, settled), [ownerId])

  // After the viewer has handed focus back to its opener, which is on its way out.
  useEffect(() => {
    if (!focusAt) return
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>('.seal:not(.seal-fading)') ?? [])]
    const target = buttons[Math.min(focusAt.at, buttons.length - 1)] ?? root.current?.querySelector<HTMLElement>('h1')
    target?.focus()
  }, [focusAt])

  // The server takes a recipe as soon as it is asked for, so a refresh can drop its card before the answer.
  const onItsWay = opening === null ? null : openingCard()
  const awaited = onItsWay && !cards.some((c) => c.id === onItsWay.card.id) ? onItsWay : null
  const held = [awaited, watching, fading].filter((h): h is Held => h !== null).sort((a, b) => a.at - b.at)
  const shown = cards.filter((c) => !held.some((h) => h.card.id === c.id))
  for (const h of held) shown.splice(Math.min(h.at, shown.length), 0, h.card)

  async function watch(card: InboxCard) {
    // One open at a time, even across leaving the page and coming back.
    if (openingNow() !== null) return
    const at = shown.findIndex((c) => c.id === card.id)
    tapped.current = { id: card.id, at }
    setOpening(card.id)
    setSaid('')
    const settle = startOpen(card, ownerId, at)
    let result: { recipe: OpenedRecipe } | { error: unknown }
    try {
      result = { recipe: await openRecipe(card.id) }
    } catch (error) {
      result = { error }
    }
    // Opened here or anywhere else: the card is gone from the server either way.
    if ('recipe' in result || isGone(result.error)) remove(card.id)
    // Off the page: the recipe waits for the Inbox, and a toast says so.
    if (settle(result) === 'kept' && 'recipe' in result) {
      const { from } = result.recipe
      pushToast(ownerId, { kind: 'ready', name: from.name, face: from.faceKey && faceUrl(from.id, from.faceKey) })
    }
  }

  function closed() {
    if (!watching) return
    const { card, at, recipe } = watching
    setWatching(null)
    // Said by the polite toast region, not here as well, and it takes no focus.
    pushToast(ownerId, { kind: 'watched', title: recipe.title, name: recipe.from.name })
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
                still={reduced}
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

const isGone = (e: unknown) => e instanceof ApiError && e.code === 'gone'

type SealProps = { card: InboxCard; opening: boolean; still: boolean; fading: boolean; onOpen(): void }

/**
 * One recipe, unopened. A fading card has been watched, so it is out of reach. While its open is on its
 * way it says Opening, in its name too; `still`: with reduced motion that word does not pulse.
 */
function Seal({ card: { title, from }, opening, still, fading, onOpen }: SealProps) {
  const hintId = useId()
  return (
    <button
      type="button"
      className={fading ? 'seal seal-fading' : 'seal'}
      aria-label={`Watch ${title} from ${from.name}${opening ? ', opening' : ''}`}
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
      {opening && (
        <span className={still ? 'seal-opening' : 'seal-opening seal-opening-pulse'} aria-hidden="true">
          Opening
        </span>
      )}
      <span className="seal-lock" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" focusable="false">
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
        </svg>
      </span>
    </button>
  )
}
