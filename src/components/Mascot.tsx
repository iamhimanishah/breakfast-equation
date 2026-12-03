/**
 * Placeholder blueberry mascot. Swap this SVG for hand-drawn art later:
 * keep the `mood` prop and the same four moods, and the rest of the app won't change.
 */
export type Mood = 'sleepy' | 'okay' | 'happy' | 'champion'

export const MOODS: Mood[] = ['sleepy', 'okay', 'happy', 'champion']

const MOOD_LABEL: Record<Mood, string> = {
  sleepy: 'Sleepy berry: this recipe needs more balance',
  okay: 'Okay berry: getting there',
  happy: 'Happy berry: well balanced',
  champion: 'Champion berry: hits almost every target',
}

function Eyes({ mood }: { mood: Mood }) {
  if (mood === 'sleepy') {
    return (
      <g stroke="#1E1B2E" strokeWidth="4" strokeLinecap="round" fill="none">
        <path d="M70 108 q10 6 20 0" />
        <path d="M110 108 q10 6 20 0" />
      </g>
    )
  }
  if (mood === 'champion') {
    return (
      <g fill="#1E1B2E">
        <path d="M80 98 l3 7 7 1 -5 5 1 7 -6 -3 -6 3 1 -7 -5 -5 7 -1z" />
        <path d="M120 98 l3 7 7 1 -5 5 1 7 -6 -3 -6 3 1 -7 -5 -5 7 -1z" />
      </g>
    )
  }
  return (
    <g fill="#1E1B2E">
      <circle cx="80" cy="106" r="7" />
      <circle cx="120" cy="106" r="7" />
      <circle cx="82" cy="103" r="2.2" fill="#fff" />
      <circle cx="122" cy="103" r="2.2" fill="#fff" />
    </g>
  )
}

function Mouth({ mood }: { mood: Mood }) {
  const common = { stroke: '#1E1B2E', strokeWidth: 4, strokeLinecap: 'round' as const, fill: 'none' }
  switch (mood) {
    case 'sleepy':
      return <ellipse cx="100" cy="134" rx="5" ry="6" fill="#1E1B2E" />
    case 'okay':
      return <path d="M88 132 h24" {...common} />
    case 'happy':
      return <path d="M84 128 q16 16 32 0" {...common} />
    case 'champion':
      return <path d="M82 126 q18 22 36 0 z" fill="#1E1B2E" />
  }
}

export function Mascot({ mood, size = 160 }: { mood: Mood; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      role="img"
      aria-label={MOOD_LABEL[mood]}
      className={`mascot mascot-${mood}`}
    >
      {/* leaf */}
      <path d="M100 38 C108 18 132 14 148 22 C138 38 118 42 100 38 Z" fill="#4CAF7A" />
      {/* body */}
      <circle cx="100" cy="115" r="68" fill="#4B5FD6" />
      {/* crown: the star-shaped blossom end on top of a blueberry */}
      <path d="M84 50 L94 56 L100 44 L106 56 L116 50 L112 62 L88 62 Z" fill="#2E3A87" />
      <ellipse cx="74" cy="84" rx="16" ry="11" fill="#A8B2F0" opacity="0.55" />
      {/* cheeks */}
      <circle cx="64" cy="126" r="9" fill="#E0607E" opacity={mood === 'sleepy' ? 0.25 : 0.6} />
      <circle cx="136" cy="126" r="9" fill="#E0607E" opacity={mood === 'sleepy' ? 0.25 : 0.6} />
      <Eyes mood={mood} />
      <Mouth mood={mood} />
      {mood === 'sleepy' && (
        <text x="150" y="70" fontFamily="Fredoka, sans-serif" fontSize="22" fill="#2E3A87">
          z z
        </text>
      )}
      {mood === 'champion' && (
        <g fill="#F2C14E">
          <circle cx="36" cy="60" r="5" />
          <circle cx="168" cy="72" r="4" />
          <circle cx="160" cy="40" r="3" />
        </g>
      )}
    </svg>
  )
}
