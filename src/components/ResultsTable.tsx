import { DEFAULT_TARGETS, MICRO_KEYS, NUTRIENT_LABELS, type NutrientKey, type RecipeResult } from '../engine/index.ts'

const MACROS: { key: NutrientKey; unit: string }[] = [
  { key: 'kcal', unit: 'kcal' },
  { key: 'protein', unit: 'g' },
  { key: 'carbs', unit: 'g' },
  { key: 'fat', unit: 'g' },
  { key: 'fiber', unit: 'g' },
]

const decimals = (n: number) => (String(n).split('.')[1] ?? '').length

/** Rounded for reading; `atLeast` keeps enough decimals to compare with a target. */
const fmt = (n: number, atLeast = 0) => {
  const digits = Math.max(atLeast, Math.abs(n) < 1 ? 2 : Math.abs(n) < 10 ? 1 : 0)
  return n.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: 0 })
}

/** A plain table of the engine's result, until M4's results screen replaces it. */
export function ResultsTable({ result, assumptions, servings, onBack }: { result: RecipeResult; assumptions: string[]; servings: number; onBack: () => void }) {
  const all = [...assumptions, ...result.assumptions.filter((a) => !assumptions.includes(a))]
  return (
    <section className="card" aria-labelledby="results-title">
      <h2 id="results-title">Per serving{servings > 1 ? ` (1 of ${servings})` : ''}</h2>
      <p className="hint">
        A plain table for now; the full results screen comes next.
        {!result.complete && ' Some lines were left out (listed below), so these totals are incomplete.'}
      </p>

      <table className="results">
        <caption className="visually-hidden">Calories and macronutrients per serving</caption>
        <tbody>
          {MACROS.map(({ key, unit }) => (
            <tr key={key}>
              <th scope="row">{NUTRIENT_LABELS[key]}</th>
              <td>
                {fmt(result.perServing[key])} {unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3 className="results-sub">
        Micronutrients: {result.points} of 12 targets hit{result.polyphenols ? ', plus the polyphenol badge' : ''}
      </h3>
      <table className="results">
        <caption className="visually-hidden">Micronutrients per serving against 25% of the daily value</caption>
        <thead>
          <tr>
            <th scope="col">Nutrient</th>
            <th scope="col">Per serving</th>
            <th scope="col">Target</th>
            <th scope="col">Hit</th>
          </tr>
        </thead>
        <tbody>
          {MICRO_KEYS.map((key) => {
            const t = DEFAULT_TARGETS[key]
            return (
              <tr key={key} className={result.hits[key] ? 'hit' : 'miss'}>
                <th scope="row">{NUTRIENT_LABELS[key]}</th>
                <td>
                  {fmt(result.perServing[key], decimals(t.amount))} {t.unit}
                </td>
                <td>
                  <a href={t.sourceUrl} target="_blank" rel="noreferrer">
                    {fmt(t.amount, decimals(t.amount))} {t.unit}
                    <span className="visually-hidden"> (NIH source)</span>
                  </a>
                </td>
                <td>{result.hits[key] ? 'Yes' : 'No'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="hint small">
        Targets are 25% of the daily value for women 19 to 50 (one breakfast in a four-meal day), from the NIH Office of Dietary Supplements.
        {result.polyphenols && ' The polyphenol badge is not part of the 12: USDA has no polyphenol data, so it is lit by the food list from the article.'}
      </p>

      {result.errors.length > 0 && (
        <>
          <h3 className="results-sub">Left out</h3>
          <ul className="notes">
            {result.errors.map((e, i) => (
              <li key={`${e.name}-${i}`}>
                {e.name}: {e.message}
              </li>
            ))}
          </ul>
        </>
      )}

      {all.length > 0 && (
        <>
          <h3 className="results-sub">Assumptions</h3>
          <ul className="notes">
            {all.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </>
      )}

      <div className="actions">
        <button type="button" className="ghost" onClick={onBack}>
          Back to the ingredients
        </button>
      </div>
    </section>
  )
}
