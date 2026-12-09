/**
 * The winter night scene behind the whole app: a fixed full-page background image,
 * a tint for text legibility, two depth layers of falling snow, and a vignette.
 * All of it is decorative (aria-hidden) and sits behind the page content.
 *
 * Snow is paused entirely under prefers-reduced-motion by the global rule in index.css,
 * and these layers set display:none there too, so no flakes are drawn.
 */
import { useMemo, type CSSProperties } from 'react'

const BG = `${import.meta.env.BASE_URL}winter-bg.jpeg`

type Flake = {
  left: string
  size: number
  opacity: number
  duration: number
  delay: number
  drift: number
}

function makeFlakes(
  count: number,
  sizeMin: number,
  sizeMax: number,
  opacityMin: number,
  opacityMax: number,
  durMin: number,
  durMax: number,
): Flake[] {
  return Array.from({ length: count }, () => ({
    left: `${Math.random() * 100}vw`,
    size: sizeMin + Math.random() * (sizeMax - sizeMin),
    opacity: opacityMin + Math.random() * (opacityMax - opacityMin),
    duration: durMin + Math.random() * (durMax - durMin),
    delay: -Math.random() * durMax,
    drift: Math.random() * 110 - 55,
  }))
}

function Snow({ flakes, layer }: { flakes: Flake[]; layer: 'snow-far' | 'snow-near' }) {
  return (
    <div className={`snow ${layer}`} aria-hidden="true">
      {flakes.map((f, i) => {
        const style = {
          left: f.left,
          width: f.size,
          height: f.size,
          opacity: f.opacity,
          animationDuration: `${f.duration}s`,
          animationDelay: `${f.delay}s`,
          '--drift': `${f.drift}px`,
        } as CSSProperties
        return <span key={i} className="flake" style={style} />
      })}
    </div>
  )
}

export function WinterBackground() {
  // Thick, translucent snow: many soft flakes, bigger and nearer in the front layer.
  const far = useMemo(() => makeFlakes(40, 4, 9, 0.18, 0.38, 12, 20), [])
  const near = useMemo(() => makeFlakes(26, 7, 15, 0.25, 0.5, 7, 13), [])
  return (
    <div aria-hidden="true">
      <div className="winter-bg" style={{ backgroundImage: `url("${BG}")` }} />
      <div className="winter-tint" />
      <Snow flakes={far} layer="snow-far" />
      <div className="winter-vignette" />
      <Snow flakes={near} layer="snow-near" />
    </div>
  )
}
