/**
 * Blueberry chef mascot. A kawaii line-art blueberry in a chef's toque, drawn flat
 * so it reads at any size. Keep the `mood` prop and the same four moods, and the rest
 * of the app won't change.
 */
import type { Mood } from './mascot-moods'

const MOOD_LABEL: Record<Mood, string> = {
  sleepy: 'Sleepy blueberry chef: no balance circle lit yet',
  okay: 'Okay blueberry chef: one of three balance circles lit',
  happy: 'Happy blueberry chef: two of three balance circles lit',
  champion: 'Champion blueberry chef: all three balance circles lit',
}

const OUT = '#232a5c'
const BODY = '#44519b'
const CHEEK = '#e88aa0'
const HAT = '#fcf8f0'
const SHINE = '#e9f0ff'

function Face({ mood }: { mood: Mood }) {
  switch (mood) {
    case 'sleepy':
      return (
        <>
          <g stroke={OUT} fill="none" strokeLinecap="round">
            <path d="M76 108 q8 7 16 0" strokeWidth="4.5" />
            <path d="M108 108 q8 7 16 0" strokeWidth="4.5" />
            <path d="M92 128 q8 5 16 0" strokeWidth="4" />
          </g>
          <text x="150" y="150" fontFamily="Fredoka, sans-serif" fontSize="17" fill="#cfd4f0">
            z
          </text>
          <text x="163" y="136" fontFamily="Fredoka, sans-serif" fontSize="12" fill="#cfd4f0">
            z
          </text>
        </>
      )
    case 'okay':
      return (
        <>
          <ellipse cx="84" cy="110" rx="4" ry="6" fill={OUT} />
          <ellipse cx="116" cy="110" rx="4" ry="6" fill={OUT} />
          <path d="M93 128 h14" stroke={OUT} strokeWidth="4.5" strokeLinecap="round" />
        </>
      )
    case 'happy':
      return (
        <>
          <ellipse cx="84" cy="108" rx="4.2" ry="6.2" fill={OUT} />
          <ellipse cx="116" cy="108" rx="4.2" ry="6.2" fill={OUT} />
          <circle cx="85.6" cy="105.4" r="1.6" fill="#fff" />
          <circle cx="117.6" cy="105.4" r="1.6" fill="#fff" />
          <path d="M90 125 q10 13 20 0 q-10 7 -20 0z" fill={OUT} />
        </>
      )
    case 'champion':
      return (
        <>
          <path d="M80 103 l2.6 5.4 6 .9 -4.3 4.2 1 6 -5.3 -3 -5.3 3 1 -6 -4.3 -4.2 6 -.9z" fill={OUT} />
          <path d="M118 103 l2.6 5.4 6 .9 -4.3 4.2 1 6 -5.3 -3 -5.3 3 1 -6 -4.3 -4.2 6 -.9z" fill={OUT} />
          <path d="M88 123 q12 16 24 0 q-12 9 -24 0z" fill={OUT} />
        </>
      )
  }
}

export function Mascot({ mood, size = 160 }: { mood: Mood; size?: number }) {
  const armsUp = mood === 'happy' || mood === 'champion'
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      role="img"
      aria-label={MOOD_LABEL[mood]}
      className={`mascot mascot-${mood}`}
    >
      {mood === 'champion' && (
        <g fill="#ffce93">
          <path d="M46 150 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2z" />
          <path d="M156 150 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2z" />
        </g>
      )}
      {/* arms: raised when the recipe is going well */}
      {armsUp ? (
        <>
          <g stroke={OUT} strokeWidth="5" strokeLinecap="round" fill="none">
            <path d="M150 120 l17 -15" />
            <path d="M50 120 l-17 -15" />
          </g>
          <circle cx="169" cy="103" r="5" fill={BODY} stroke={OUT} strokeWidth="3" />
          <circle cx="31" cy="103" r="5" fill={BODY} stroke={OUT} strokeWidth="3" />
        </>
      ) : (
        <>
          <g stroke={OUT} strokeWidth="5" strokeLinecap="round" fill="none">
            <path d="M152 134 l15 9" />
            <path d="M48 134 l-15 9" />
          </g>
          <circle cx="169" cy="145" r="5" fill={BODY} stroke={OUT} strokeWidth="3" />
          <circle cx="31" cy="145" r="5" fill={BODY} stroke={OUT} strokeWidth="3" />
        </>
      )}
      {/* legs */}
      <g stroke={OUT} strokeWidth="5" strokeLinecap="round" fill="none">
        <path d="M90 170 l-4 13" />
        <path d="M80 184 h11" />
        <path d="M110 170 l4 13" />
        <path d="M109 184 h11" />
      </g>
      {/* body */}
      <circle cx="100" cy="114" r="56" fill={BODY} stroke={OUT} strokeWidth="6" />
      <path d="M66 94 q8 -24 34 -27 q-20 9 -27 28 q-4 1 -7 -1z" fill={SHINE} opacity="0.5" />
      <circle cx="80" cy="92" r="4.5" fill={SHINE} opacity="0.65" />
      {/* chef toque */}
      <g stroke={OUT} strokeWidth="5" strokeLinejoin="round">
        <circle cx="82" cy="52" r="15" fill={HAT} />
        <circle cx="118" cy="52" r="15" fill={HAT} />
        <circle cx="100" cy="42" r="18" fill={HAT} />
        <rect x="77" y="58" width="46" height="18" rx="5" fill={HAT} />
      </g>
      <path d="M83 61 q17 6 34 0" stroke="#e7e1d0" strokeWidth="3" fill="none" />
      {/* cheeks */}
      <ellipse cx="72" cy="126" rx="8" ry="5" fill={CHEEK} opacity={mood === 'sleepy' ? 0.5 : 1} />
      <ellipse cx="128" cy="126" rx="8" ry="5" fill={CHEEK} opacity={mood === 'sleepy' ? 0.5 : 1} />
      <Face mood={mood} />
    </svg>
  )
}
