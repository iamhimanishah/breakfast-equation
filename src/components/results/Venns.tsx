import { feeds, MACRO_TARGETS, MICROS_TO_LIGHT, type LineResult, type Venn1 } from '../../engine/index.ts'
import { MACRO_DECIMALS, formatNumber as fmt } from '../format'

const CIRCLES = [
  { cx: 95, cy: 90 },
  { cx: 165, cy: 90 },
  { cx: 130, cy: 150 },
]

function ThreeCircles({ labels, lit, colors, title }: { labels: string[]; lit: boolean[]; colors: string[]; title: string }) {
  return (
    <svg viewBox="0 0 260 240" className="venn" role="img" aria-label={title}>
      {CIRCLES.map((c, i) => (
        <circle
          key={labels[i]}
          cx={c.cx}
          cy={c.cy}
          r="62"
          fill={colors[i]}
          fillOpacity={lit[i] ? 0.35 : 0.06}
          stroke={colors[i]}
          strokeOpacity={lit[i] ? 1 : 0.35}
          strokeWidth="3"
          strokeDasharray={lit[i] ? undefined : '6 6'}
        />
      ))}
      <text x="62" y="70" className="venn-label">{labels[0]}</text>
      <text x="158" y="70" className="venn-label">{labels[1]}</text>
      <text x="130" y="200" textAnchor="middle" className="venn-label">{labels[2]}</text>
    </svg>
  )
}

const COLORS = ['#4B5FD6', '#4CAF7A', '#E0607E']

/** The macros, micros and fiber Venn (Part 1), lit by this recipe. */
export function BalanceVenn({ v, protein, fiber }: { v: Venn1; protein: number; fiber: number }) {
  const lit = [v.protein, v.micros, v.fiber]
  return (
    <section className="card" aria-labelledby="balance-title">
      <h3 id="balance-title" className="results-sub">
        Balance: {v.lit} of 3 lit
      </h3>
      <ThreeCircles
        labels={['Protein', 'Micros', 'Fiber']}
        lit={lit}
        colors={COLORS}
        title={`Venn diagram: protein ${v.protein ? 'lit' : 'not lit'}, micros ${v.micros ? 'lit' : 'not lit'}, fiber ${v.fiber ? 'lit' : 'not lit'}`}
      />
      <ul className="notes">
        <li>
          Protein: {fmt(protein, MACRO_DECIMALS.protein)} g, target {MACRO_TARGETS.protein.amount} g. {v.protein ? 'Lit' : 'Not yet'}
        </li>
        <li>
          Micros: {v.microHits} of 12, needs {MICROS_TO_LIGHT}. {v.micros ? 'Lit' : 'Not yet'}
        </li>
        <li>
          Fiber: {fmt(fiber, MACRO_DECIMALS.fiber)} g, target {MACRO_TARGETS.fiber.amount} g. {v.fiber ? 'Lit' : 'Not yet'}
        </li>
      </ul>
    </section>
  )
}

type Region = 'all three' | 'protein and carbs' | 'protein and fat' | 'carbs and fat' | 'protein only' | 'carbs only' | 'fat only'
const REGIONS: Region[] = ['all three', 'protein and carbs', 'protein and fat', 'carbs and fat', 'protein only', 'carbs only', 'fat only']

function regionOf(f: { protein: boolean; carbs: boolean; fat: boolean }): Region | undefined {
  const key = [f.protein && 'protein', f.carbs && 'carbs', f.fat && 'fat'].filter(Boolean) as string[]
  if (key.length === 3) return 'all three'
  if (key.length === 2) return `${key[0]} and ${key[1]}` as Region
  if (key.length === 1) return `${key[0]} only` as Region
  return undefined
}

/** Which ingredients feed protein, carbs and fat (Part 1's second Venn). Per serving. */
export function FeedsVenn({ lines, servings }: { lines: LineResult[]; servings: number }) {
  const byRegion = new Map<Region, string[]>()
  const none: string[] = []
  for (const line of lines) {
    const perServing = Object.fromEntries(Object.entries(line.nutrients).map(([k, v]) => [k, (v ?? 0) / servings]))
    const region = regionOf(feeds(perServing))
    if (region) byRegion.set(region, [...(byRegion.get(region) ?? []), line.name])
    else none.push(line.name)
  }
  const has = (word: string) => REGIONS.some((r) => r.includes(word) && byRegion.has(r))
  return (
    <section className="card" aria-labelledby="feeds-title">
      <h3 id="feeds-title" className="results-sub">
        Who feeds what
      </h3>
      <ThreeCircles
        labels={['Protein', 'Carbs', 'Fat']}
        lit={[has('protein') || has('all'), has('carbs') || has('all'), has('fat') || has('all')]}
        colors={['#4B5FD6', '#E0607E', '#4CAF7A']}
        title="Venn diagram of protein, carbs and fat; the ingredients in each part are listed below"
      />
      <ul className="notes">
        {REGIONS.filter((r) => byRegion.has(r)).map((r) => (
          <li key={r}>
            <strong>{r[0].toUpperCase() + r.slice(1)}:</strong> {byRegion.get(r)!.join(', ')}
          </li>
        ))}
        {none.length > 0 && (
          <li>
            <strong>Too little to count:</strong> {none.join(', ')}
          </li>
        )}
      </ul>
      <p className="hint small">
        An ingredient feeds a circle when that macro gives at least 12% of its own calories and at least 1 g per serving.
      </p>
    </section>
  )
}
