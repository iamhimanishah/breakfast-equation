import { useEffect, useMemo, useRef, useState } from 'react'
import type { RecipeResult } from '../../engine/index.ts'
import { Mascot } from '../Mascot'
import { shareCardAlt, shareCardData } from './share-card-data'
import { drawShareCard } from './share-card-draw'

type Made = { url: string; file: File; canShare: boolean }

/** A 1080 x 1080 PNG of the results, made in the browser, to download or share. */
export function ShareCard({ title, result, hasEstimate }: { title?: string; result: RecipeResult; hasEstimate: boolean }) {
  // Keyed on what the card shows, so placing a food in a slot doesn't redraw it.
  const data = useMemo(() => shareCardData({ title, result, hasEstimate }), [title, result, hasEstimate])
  const mascotRef = useRef<HTMLDivElement>(null)
  // Each outcome remembers the card text it was made from, so a stale card never shows.
  const [outcome, setOutcome] = useState<{ data: typeof data; made?: Made; failed?: boolean }>()
  const made = outcome?.data === data ? outcome.made : undefined
  const failed = outcome?.data === data && outcome.failed === true

  useEffect(() => {
    let cancelled = false
    let url: string | undefined
    const svg = mascotRef.current?.querySelector('svg')?.outerHTML ?? ''
    const canvas = document.createElement('canvas')
    drawShareCard(canvas, data, svg)
      .then(() => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png')))
      .then((blob) => {
        if (cancelled) return
        if (!blob) throw new Error('no image')
        const file = new File([blob], data.fileName, { type: 'image/png' })
        url = URL.createObjectURL(blob)
        const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
        setOutcome({ data, made: { url, file, canShare } })
      })
      .catch(() => {
        if (!cancelled) setOutcome({ data, failed: true })
      })
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [data])

  const share = async () => {
    if (!made) return
    try {
      await navigator.share({ files: [made.file], title: data.title })
    } catch {
      // Closing the share sheet, or a browser that refuses: the card and Download stay.
    }
  }

  return (
    <section className="card share-card" aria-labelledby="share-title">
      <h3 id="share-title" className="results-sub">
        Share card
      </h3>
      <div hidden aria-hidden="true" ref={mascotRef}>
        <Mascot mood={data.mood} size={200} />
      </div>
      {made ? (
        <>
          <img className="share-preview" src={made.url} alt={shareCardAlt(data)} width={1080} height={1080} />
          <div className="actions">
            <a className="button-link" href={made.url} download={data.fileName}>
              Download image
            </a>
            {made.canShare && (
              <button type="button" className="ghost" onClick={share}>
                Share
              </button>
            )}
          </div>
        </>
      ) : failed ? (
        <p role="status">Your browser couldn't make the image. All the numbers are on this page.</p>
      ) : (
        // The preview's own square, so the page doesn't jump by the card's height when it appears.
        // On narrow screens the Download row still arrives with the card, a small shift.
        <p className="share-preview share-placeholder" role="status">
          Making your card...
        </p>
      )}
    </section>
  )
}
