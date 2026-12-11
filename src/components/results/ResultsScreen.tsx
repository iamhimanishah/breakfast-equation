import { useState } from 'react'
import {
  DEFAULT_TARGETS,
  groupAssumptions,
  MACRO_TARGETS,
  MICRO_KEYS,
  moodFor,
  NUTRIENT_LABELS,
  venn1,
  type DraftLine,
  type RecipeResult,
  estimateLines,
} from '../../engine/index.ts'
import { Mascot } from '../Mascot'
import { ProgressRing } from '../ProgressRing'
import { sourceUrl } from '../food-labels'
import { MACRO_DECIMALS, formatAgainstTarget, formatNumber as fmt } from '../format'
import { HEADLINE } from './share-card-data'
import { ShareCard } from './ShareCard'
import { SlotView } from './SlotView'
import { BalanceVenn, FeedsVenn } from './Venns'

export function ResultsScreen({
  title,
  result,
  lines,
  servings,
  assumptions,
  onLines,
  onBack,
}: {
  title?: string
  result: RecipeResult
  lines: DraftLine[]
  servings: number
  assumptions: string[]
  onLines: (lines: DraftLine[]) => void
  onBack: () => void
}) {
  const [whole, setWhole] = useState(false)
  const per = result.perServing
  const shown = whole ? result.totals : per
  const v = venn1(per, result.hits)
  const mood = moodFor(v.lit)
  const litNames = [v.protein && 'protein', v.micros && 'micros', v.fiber && 'fiber'].filter(Boolean)
  const groups = groupAssumptions([...assumptions, ...result.assumptions], lines)
  const divide = whole ? 1 : servings
  const estimated = estimateLines(lines)

  return (
    <div className="results-screen">
      <section className="card results-hero" aria-labelledby="results-title">
        <Mascot mood={mood} size={120} />
        <div className="results-hero-text">
          {title && <p className="hint small">{title}{servings !== 1 ? ` · makes ${fmt(servings)} servings` : ''}</p>}
          <h2 id="results-title">{HEADLINE[mood]}</h2>
          <p>
            {litNames.length === 3
              ? 'All three balance circles lit: protein, micros and fiber.'
              : litNames.length === 0
                ? 'No balance circle lit yet.'
                : `${litNames.length} of 3 balance circles lit: ${litNames.join(' and ')}.`}{' '}
            {fmt(per.kcal, MACRO_DECIMALS.kcal)} kcal per serving, against about {MACRO_TARGETS.kcal.amount} for one breakfast.
          </p>
          {!result.complete && (
            <p className="results-warn" role="note">
              Some lines were left out (see below), so these numbers are incomplete.
            </p>
          )}
          {estimated.length > 0 && (
            <p className="results-warn" role="note">
              Uses an AI estimate for {estimated.join(', ')}. Check the package for real numbers.
            </p>
          )}
        </div>
        <div className="toggle" role="group" aria-label="Show numbers for">
          <button type="button" aria-pressed={!whole} onClick={() => setWhole(false)}>
            Per serving
          </button>
          <button type="button" aria-pressed={whole} onClick={() => setWhole(true)}>
            Whole recipe
          </button>
        </div>
      </section>

      <ShareCard title={title} result={result} hasEstimate={estimated.length > 0} />

      <section aria-label={whole ? 'Calories and macros, whole recipe' : 'Calories and macros, per serving'} className="macro-cards">
        {(['kcal', 'protein', 'fiber', 'carbs', 'fat'] as const).map((key) => {
          const target = key === 'protein' || key === 'fiber' ? MACRO_TARGETS[key] : undefined
          const pct = target ? Math.min(1, per[key] / target.amount) : 0
          const unit = key === 'kcal' ? 'kcal' : 'g'
          return (
            <div key={key} className="macro-card">
              <span className="macro-label">{NUTRIENT_LABELS[key]}</span>
              <span className="macro-value">
                {fmt(shown[key], MACRO_DECIMALS[key])} {unit}
              </span>
              {target && (
                <div className="bar" aria-hidden="true">
                  <div style={{ width: `${pct * 100}%` }} className={per[key] >= target.amount ? 'bar-met' : ''} />
                </div>
              )}
              <span className="macro-note">
                {target ? (
                  <a href={target.sourceUrl} target="_blank" rel="noreferrer">
                    {`Target ${target.amount} g per serving: ${per[key] >= target.amount ? 'hit' : `${Math.min(99, Math.floor(pct * 100))}%`}`}
                  </a>
                ) : key === 'kcal' ? (
                  <a href={MACRO_TARGETS.kcal.sourceUrl} target="_blank" rel="noreferrer">
                    {`Reference ${MACRO_TARGETS.kcal.amount} kcal per serving, not scored`}
                  </a>
                ) : (
                  'No target in Part 1'
                )}
              </span>
            </div>
          )
        })}
      </section>

      <details className="card targets-basis">
        <summary>Where these targets come from</summary>
        <ul>
          {(['protein', 'fiber', 'kcal'] as const).map((key) => (
            <li key={key}>
              <strong>
                {NUTRIENT_LABELS[key].charAt(0).toUpperCase() + NUTRIENT_LABELS[key].slice(1)}, {MACRO_TARGETS[key].amount}{' '}
                {MACRO_TARGETS[key].unit}:
              </strong>{' '}
              {MACRO_TARGETS[key].basis}.{' '}
              <a href={MACRO_TARGETS[key].sourceUrl} target="_blank" rel="noreferrer">
                Source
                <span className="visually-hidden"> for the {NUTRIENT_LABELS[key]} target</span>
              </a>
            </li>
          ))}
        </ul>
      </details>

      <section className="card" aria-labelledby="micros-title">
        <div className="micros-head">
          <h3 id="micros-title" className="results-sub">
            Micronutrients: {v.microHits} of 12 targets
          </h3>
          {result.polyphenols && <span className="badge-poly">+ Polyphenol badge</span>}
        </div>
        <div className="rings">
          {MICRO_KEYS.map((key) => {
            const t = DEFAULT_TARGETS[key]
            const f = formatAgainstTarget(per[key], t.amount)
            return (
              <ProgressRing
                key={key}
                size={84}
                value={per[key] / t.amount}
                label={NUTRIENT_LABELS[key]}
                detail={`${f.value} / ${f.target} ${t.unit}`}
              />
            )
          })}
        </div>
        <p className="hint small">
          Targets are 25% of the daily value for women 19 to 50, from the{' '}
          <a href="https://ods.od.nih.gov/factsheets/list-all/" target="_blank" rel="noreferrer">
            NIH fact sheets
          </a>
          .{result.polyphenols && ' The polyphenol badge is not one of the 12: USDA has no polyphenol data, so it comes from the food list in the article.'}
        </p>
      </section>

      <div className="venns">
        <BalanceVenn v={v} protein={per.protein} fiber={per.fiber} />
        <FeedsVenn lines={result.lines} servings={servings} />
      </div>

      <SlotView lines={lines} onLines={onLines} />

      <section className="card" aria-labelledby="table-title">
        <h3 id="table-title" className="results-sub">
          Ingredients, {whole ? 'whole recipe' : 'per serving'}
        </h3>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Ingredients table">
          <table className="results">
            <thead>
              <tr>
                <th scope="col">Ingredient</th>
                <th scope="col">Grams</th>
                <th scope="col">kcal</th>
                <th scope="col">Protein</th>
                <th scope="col">Carbs</th>
                <th scope="col">Fat</th>
                <th scope="col">Fiber</th>
              </tr>
            </thead>
            <tbody>
              {result.lines.map((l, i) => (
                <tr key={`${l.name}-${i}`}>
                  <th scope="row">
                    {l.name}
                    {l.source === 'estimate' && <span className="badge badge-estimate table-badge">AI estimate</span>}
                  </th>
                  <td>{fmt(l.grams / divide, 1)}</td>
                  <td>{fmt((l.nutrients.kcal ?? 0) / divide)}</td>
                  <td>{fmt((l.nutrients.protein ?? 0) / divide, 1)}</td>
                  <td>{fmt((l.nutrients.carbs ?? 0) / divide, 1)}</td>
                  <td>{fmt((l.nutrients.fat ?? 0) / divide, 1)}</td>
                  <td>{fmt((l.nutrients.fiber ?? 0) / divide, 1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {estimated.length > 0 && <p className="hint small">AI estimate, not from USDA or a label: check the package.</p>}
        </div>
      </section>

      {result.errors.length > 0 && (
        <section className="card" aria-labelledby="left-out-title">
          <h3 id="left-out-title" className="results-sub">
            Left out
          </h3>
          <ul className="notes">
            {result.errors.map((e, i) => (
              <li key={`${e.name}-${i}`}>
                {e.name}: {e.message}
              </li>
            ))}
          </ul>
        </section>
      )}

      {groups.length > 0 && (
        <section className="card" aria-labelledby="assumptions-title">
          <h3 id="assumptions-title" className="results-sub">
            Assumptions, by food
          </h3>
          <ul className="assumption-groups">
            {groups.map((g) => {
              const link = g.fdcId !== undefined && g.source ? sourceUrl({ fdcId: g.fdcId, source: g.source }) : undefined
              return (
                <li key={g.key}>
                  {link ? (
                    <a href={link} target="_blank" rel="noreferrer" className="assumption-food">
                      {g.food}
                      <span className="visually-hidden"> (opens USDA page)</span>
                    </a>
                  ) : (
                    <span className="assumption-food">{g.food}</span>
                  )}
                  <ul>
                    {g.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <div className="actions">
        <button type="button" className="ghost" onClick={onBack}>
          Back to the ingredients
        </button>
      </div>
    </div>
  )
}
