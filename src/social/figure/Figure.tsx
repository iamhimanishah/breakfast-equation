import { useState, useSyncExternalStore, type CSSProperties } from 'react'
import { BlueberryHead } from '../Mascot.tsx'
import { ACTION_DRAWINGS, INK, isAction } from './actions.ts'
import './figure.css'

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

// matchMedia is missing in jsdom, hence the optional calls.
function subscribe(onChange: () => void) {
  const query = window.matchMedia?.(REDUCED_MOTION)
  query?.addEventListener('change', onChange)
  return () => query?.removeEventListener('change', onChange)
}

function usePrefersReducedMotion() {
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(REDUCED_MOTION).matches ?? false)
}

// An inline <style> applies to the whole page, so each rule is limited to its own action's figure.
// Keyframe steps (0%, 100%) do not start with a dot and are left alone.
function scopeCss(css: string, scope: string) {
  return css.replace(
    /(^|\})(\.[^{}]+)\{/g,
    (_, before: string, selectors: string) =>
      `${before}${selectors.split(',').map((s) => `.${scope} ${s}`).join(',')}{`,
  )
}

function ArmMotion({ angles, dur }: { angles: number[]; dur: number }) {
  const last = angles.length - 1
  return (
    <animateTransform
      attributeName="transform"
      type="rotate"
      values={angles.map((a) => `${a} 120 105`).join(';')}
      keyTimes={angles.map((_, i) => (i / last).toFixed(3)).join(';')}
      keySplines={angles.slice(1).map(() => '0.45 0 0.55 1').join(';')}
      calcMode="spline"
      dur={`${dur}s`}
      repeatCount="indefinite"
    />
  )
}

type Props = {
  action: string
  head: string | null
  size?: number
  label?: string
  /** Hold the key pose, as with reduced motion. */
  still?: boolean
  /** Added to the figure's box, so a parent's CSS can size it. */
  className?: string
}

export default function Figure({ action, head, size = 216, label, still: forceStill, className }: Props) {
  const name = isAction(action) ? action : 'wave'
  const { r, l = [20, 20], dur = 1.6, held, props = '', css = '', still, stillCss = '' } = ACTION_DRAWINGS[name]
  const prefersReduced = usePrefersReducedMotion()
  const reduced = forceStill || prefersReduced
  const [failedHead, setFailedHead] = useState<string | null>(null)

  const left = reduced ? (l[still] ?? l[0]) : l[0]
  const right = reduced ? r[still] : r[0]
  // The still class keeps a held figure's rules off a moving figure of the same action.
  const scope = reduced ? `fig-still.fig-act-${name}` : `fig-act-${name}`
  const style = reduced
    ? `${scopeCss(css + stillCss, scope)}.${scope} *{animation:none!important}`
    : scopeCss(css, scope)

  return (
    <div
      className={className ? `fig ${className}` : 'fig'}
      // A variable, not width and height, so CSS can size the figure without !important.
      style={{ '--fig-size': `${size}px` } as CSSProperties}
      role={label ? 'img' : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
    >
      <svg className={`fig-body ${scope.replace('.', ' ')}`} viewBox="34 10 216 216" focusable="false">
        {style && <style>{style}</style>}
        <g
          stroke={INK}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="#fff"
          dangerouslySetInnerHTML={{ __html: props }}
        />
        <g stroke={INK} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <line x1="120" y1="86" x2="120" y2="160" />
          <line x1="120" y1="160" x2="104" y2="214" />
          <line x1="120" y1="160" x2="136" y2="214" />
          <g transform={`rotate(${left} 120 105)`}>
            {!reduced && <ArmMotion angles={l} dur={dur} />}
            <line x1="120" y1="105" x2="120" y2="152" />
          </g>
          <g transform={`rotate(${right} 120 105)`}>
            {!reduced && <ArmMotion angles={r} dur={dur} />}
            <line x1="120" y1="105" x2="120" y2="152" />
            {held && (
              <g
                transform={`rotate(${-r[0]} 120 105)`}
                strokeWidth="3"
                fill="#fff"
                dangerouslySetInnerHTML={{ __html: held }}
              />
            )}
          </g>
        </g>
      </svg>
      {head && head !== failedHead ? (
        <img className="fig-head" src={head} alt="" onError={() => setFailedHead(head)} />
      ) : (
        <BlueberryHead className="fig-head" />
      )}
    </div>
  )
}
