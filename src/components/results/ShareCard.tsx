import { useEffect, useMemo, useRef, useState } from 'react'
import type { DraftLine, RecipeResult } from '../../engine/index.ts'
import { Mascot } from '../Mascot'
import { shareCardData } from './share-card-data'
import { drawShareCard } from './share-card-draw'

type Made = { url: string; file: File; canShare: boolean }

/** A 1080 x 1080 PNG of the results, made in the browser, to download or share. */
export function ShareCard({ title, result, lines }: { title?: string; result: RecipeResult; lines: DraftLine[] }) {
  const data = useMemo(() => shareCardData({ title, result, lines }), [title, result, lines])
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

  const alt =
    `Share card: ${/[!.]$/.test(data.headline) ? data.headline : `${data.headline}.`} ${data.title}. Per serving: ${data.kcal} kcal, ${data.protein} g protein, ` +
    `${data.fiber} g fiber, ${data.microHits} of 12 micronutrients at target.` +
    (data.notices.length > 0 ? ` ${data.notices.join('. ')}.` : '')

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
          <img className="share-preview" src={made.url} alt={alt} width={1080} height={1080} />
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
        <p role="status">The card couldn't be made in this browser. The numbers above are the same.</p>
      ) : (
        <p role="status">Making your card...</p>
      )}
    </section>
  )
}
