/** A progress ring that fills like an XP bar. `value` is 0 to 1 or more; above 1 it turns green. */
export function ProgressRing({
  value,
  label,
  detail,
  size = 96,
}: {
  value: number
  label: string
  detail?: string
  size?: number
}) {
  const stroke = 10
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = Math.max(0, Math.min(1, value))
  const met = value >= 1
  // Never round a miss up to 100%: 99.99% reads 99%.
  const shown = met ? Math.round(value * 100) : Math.min(99, Math.floor(value * 100))
  return (
    <figure className="ring" style={{ width: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--bloom-soft)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={met ? 'var(--leaf)' : 'var(--berry)'}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dashoffset 0.8s ease' }}
        />
        <text
          x="50%"
          y="50%"
          dominantBaseline="central"
          textAnchor="middle"
          fontFamily="Fredoka, sans-serif"
          fontWeight="600"
          fontSize={size * 0.22}
          fill="var(--berry-deep)"
        >
          {shown}%
        </text>
      </svg>
      <figcaption>
        <strong>{label}</strong>
        <span className="visually-hidden">
          {`, ${shown}% of target${met ? ', target met' : ''}. `}
        </span>
        {detail && <span>{detail}</span>}
      </figcaption>
    </figure>
  )
}
