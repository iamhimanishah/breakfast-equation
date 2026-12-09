import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { AI_NOTE, applyIfUnchanged, applyParse, pickNotes, slotOnPick, toGrams, withAmount, withBrandServing, withCounted, type DraftLine, type Food, type Matcher } from '../engine/index.ts'
import { NOT_AVAILABLE, WorkerError, askAI, estimateBrand, searchBrands, workerUrl } from '../worker-client.ts'
import { ManualFoodForm } from './ManualFoodForm'
import { canAskAI, lineFlag, SOURCE_LABELS, sourceUrl } from './food-labels'

const STANDARD_UNITS = ['g', 'kg', 'oz', 'lb', 'ml', 'tsp', 'tbsp', 'cup', 'fl oz', 'pinch']

function grams(line: DraftLine): { grams?: number; error?: string } {
  if (!line.food || line.amount === undefined) return {}
  const g = toGrams(line.food, line.amount, line.unit)
  return 'error' in g ? { error: g.error } : { grams: g.grams }
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString()

const PRIVACY = "Sends only this line to OpenAI or USDA. This site doesn't save it; OpenAI handles it under its own data policy."
const CHANGED = "This line changed while waiting for the answer, so the answer wasn't used. Ask again if you still want it."

/** Brand, name and label serving, for a brand result. */
function brandLabel(f: Food): string {
  const serving = f.portions.find((p) => p.label !== 'ml')
  return [f.brand, f.name].filter(Boolean).join(': ') + (serving ? ` (${serving.label}, ${fmt(serving.grams)} g)` : '')
}

function pickFood(line: DraftLine, food: Food, matcher: Matcher): DraftLine {
  const missing = food.source === 'manual' ? [] : matcher.missingCore(food)
  const slot = slotOnPick(food)
  const picked: DraftLine = {
    ...line,
    food,
    slot,
    matchAssumptions: pickNotes(food, missing),
    match: { ...line.match, via: 'user', confidence: 'high', reason: 'Picked by you' },
  }
  return food.source === 'label' ? withBrandServing(picked, food) : picked
}

type Reply = (asked: DraftLine, apply: (line: DraftLine) => DraftLine) => void

function LineRow({ line, matcher, onChange, onReply }: { line: DraftLine; matcher: Matcher; onChange: (line: DraftLine) => void; onReply: Reply }) {
  const id = useId()
  const [panel, setPanel] = useState<'none' | 'pick' | 'manual'>('none')
  const pickButton = useRef<HTMLButtonElement>(null)
  const manualButton = useRef<HTMLButtonElement>(null)
  // Close the panel and put focus back on the button that opened it.
  const close = (from: 'pick' | 'manual') => {
    setPanel('none')
    if (from === 'pick') setBrands(null)
    ;(from === 'pick' ? pickButton : manualButton).current?.focus()
  }
  // A line that isn't counted still shows what the AI said about it.
  const rowNotes = line.counted ? [...line.assumptions, ...line.matchAssumptions] : line.assumptions.filter((a) => AI_NOTE.test(a))
  const [query, setQuery] = useState(line.name)
  const g = grams(line)
  const flag = lineFlag(line, g.error)
  const units = [...new Set([...STANDARD_UNITS, ...(line.food?.portions.map((p) => p.label) ?? []), line.unit])].filter(
    (u) => u !== '',
  )
  const results = panel === 'pick' ? (query.trim() === line.name.trim() ? line.match.candidates : matcher.search(query, 8)) : []
  const worker = workerUrl() !== undefined
  const askable = worker && canAskAI(line, g.error)
  // One Worker call at a time per line, so a double click sends one request.
  const [busy, setBusy] = useState<'ai' | 'brands' | 'estimate' | null>(null)
  const [status, setStatus] = useState('')
  // Brand results remember the query they answer, so an estimate is only offered for a searched query.
  const [brands, setBrands] = useState<{ query: string; foods: Food[] } | null>(null)
  const shownBrands = brands && brands.query === query.trim() ? brands.foods : null
  // A reply that arrives after the row is gone or the line changed is dropped, never applied to newer state.
  const latest = useRef(line)
  useEffect(() => {
    latest.current = line
  }, [line])
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const run = async (kind: 'ai' | 'brands' | 'estimate', work: () => Promise<void>) => {
    if (busy) return
    setBusy(kind)
    setStatus('')
    try {
      await work()
    } catch (e) {
      if (alive.current) setStatus(e instanceof WorkerError ? e.message : NOT_AVAILABLE.ai)
    } finally {
      if (alive.current) setBusy(null)
    }
  }
  const ask = () =>
    run('ai', async () => {
      const asked = line
      const reply = await askAI(asked.raw)
      if (!alive.current) return
      if (latest.current !== asked) return setStatus(CHANGED)
      const next = applyParse(asked, reply, matcher)
      onReply(asked, () => next)
      setStatus(next.assumptions.find((a) => a.startsWith('AI read')) ?? '')
      // Ask AI may disappear once the line is fixed; keep focus in the row.
      pickButton.current?.focus()
    })
  const findBrands = () =>
    run('brands', async () => {
      const searched = query.trim()
      const { foods } = await searchBrands(searched)
      if (alive.current) setBrands({ query: searched, foods })
    })
  const estimate = () =>
    run('estimate', async () => {
      if (!brands) return
      const asked = line
      const { food, assumptions } = await estimateBrand(brands.query)
      if (!alive.current) return
      if (latest.current !== asked) return setStatus(CHANGED)
      const picked = pickFood(asked, food, matcher)
      onReply(asked, () => ({ ...picked, matchAssumptions: [...picked.matchAssumptions, ...assumptions.map((a) => `AI: ${a}`)] }))
      close('pick')
    })

  return (
    <li className={`line${flag.needsLook ? ' needs-look' : ''}${line.counted ? '' : ' uncounted'}`}>
      <div className="line-head">
        <label className="count">
          <input type="checkbox" checked={line.counted} onChange={(e) => onChange(withCounted(line, e.target.checked))} />
          <span className="visually-hidden">Count </span>
          <span className="raw">
            {line.raw}
            {line.split && (
              <span className="part">
                {' '}
                part {line.split.index} of {line.split.of}: {line.name}
              </span>
            )}
          </span>
        </label>
        <span className={`flag flag-${flag.needsLook ? 'look' : 'ok'}`}>{flag.text}</span>
      </div>

      <div className="line-body">
        <label className="amount">
          <span className="visually-hidden">Amount for {line.raw}</span>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={line.amount === undefined ? '' : Math.round(line.amount * 1000) / 1000}
            placeholder="amount"
            onChange={(e) => onChange(withAmount(line, e.target.value === '' ? undefined : Number(e.target.value)))}
          />
        </label>
        <label className="unit">
          <span className="visually-hidden">Unit for {line.raw}</span>
          <select value={line.unit} onChange={(e) => onChange({ ...line, unit: e.target.value })}>
            {line.unit === '' && <option value="">(count)</option>}
            {units.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </label>
        <span className="grams" aria-live="polite">
          {g.grams !== undefined ? `= ${fmt(g.grams)} g` : g.error ? g.error : ''}
        </span>
      </div>

      <div className="line-food">
        {line.food ? (
          <>
            <span className="food-name">{line.food.name}</span>
            <span className={`badge badge-${line.food.source}`}>
              {sourceUrl(line.food) ? (
                <a href={sourceUrl(line.food)} target="_blank" rel="noreferrer">
                  {SOURCE_LABELS[line.food.source]}
                  <span className="visually-hidden"> (opens USDA page)</span>
                </a>
              ) : (
                SOURCE_LABELS[line.food.source]
              )}
            </span>
          </>
        ) : (
          <span className="food-name missing">No food matched</span>
        )}
        <p className="reason">
          {line.match.reason}
          {!line.counted && line.why ? `. Not counted: ${line.why.toLowerCase()}.` : ''}
        </p>
        {rowNotes.length > 0 && (
          <ul className="row-notes" aria-label="Assumptions for this line">
            {rowNotes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="line-actions">
        <button type="button" ref={pickButton} className="ghost small" aria-expanded={panel === 'pick'} aria-controls={`${id}-panel`} onClick={() => {
            // Brand results belong to one open panel; reopening starts fresh.
            setBrands(null)
            setPanel(panel === 'pick' ? 'none' : 'pick')
          }}>
          Change food
        </button>
        <button type="button" ref={manualButton} className="ghost small" aria-expanded={panel === 'manual'} aria-controls={`${id}-panel`} onClick={() => setPanel(panel === 'manual' ? 'none' : 'manual')}>
          Enter values by hand
        </button>
        {askable && (
          <button type="button" className="ghost small" aria-disabled={busy !== null} aria-busy={busy === 'ai'} onClick={ask}>
            {busy === 'ai' ? 'Asking...' : 'Ask AI'}
          </button>
        )}
      </div>
      {(askable || (worker && panel === 'pick')) && <p className="hint small privacy">{PRIVACY}</p>}
      <p role="status" className="hint small worker-status">
        {status}
      </p>

      <div id={`${id}-panel`}>
        {panel === 'pick' && (
          <div className="panel">
            <label className="manual-field wide">
              <span>Search USDA foods</span>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            {worker && (
              <div className="brand-search">
                <button type="button" className="ghost small" disabled={query.trim() === ''} aria-disabled={busy !== null} aria-busy={busy === 'brands'} onClick={findBrands}>
                  {busy === 'brands' ? 'Searching...' : 'Search brands'}
                </button>
                {shownBrands && shownBrands.length > 0 && (
                  <ul className="choices" aria-label="Brand results from USDA">
                    {shownBrands.map((f) => (
                      <li key={f.fdcId}>
                        <button
                          type="button"
                          className="choice"
                          onClick={() => {
                            onChange(pickFood(line, f, matcher))
                            close('pick')
                          }}
                        >
                          {brandLabel(f)}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {shownBrands && shownBrands.length === 0 && (
                  <p className="hint small">
                    No brand matches in USDA.{' '}
                    <button type="button" className="ghost small" aria-disabled={busy !== null} aria-busy={busy === 'estimate'} onClick={estimate}>
                      {busy === 'estimate' ? 'Estimating...' : 'Estimate with AI'}
                    </button>
                  </p>
                )}
              </div>
            )}
            {results.length === 0 ? (
              <p className="hint small">No USDA food matches. Try fewer or different words, or enter values by hand.</p>
            ) : (
              <ul className="choices">
                {results.map((f) => (
                  <li key={f.fdcId}>
                    <button
                      type="button"
                      className={`choice${f.fdcId === line.food?.fdcId ? ' chosen' : ''}`}
                      aria-pressed={f.fdcId === line.food?.fdcId}
                      onClick={() => {
                        onChange(pickFood(line, f, matcher))
                        close('pick')
                      }}
                    >
                      {f.name} <span className="unit">({SOURCE_LABELS[f.source]})</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {panel === 'manual' && (
          <ManualFoodForm
            name={line.name}
            onCancel={() => close('manual')}
            onSave={(food) => {
              // Keep the unit: a count ("2 eggs") still needs a weight, so it stays flagged until one is picked.
              onChange(pickFood(line, food, matcher))
              close('manual')
            }}
          />
        )}
      </div>
    </li>
  )
}

export function ConfirmIngredients({
  title,
  lines,
  servings,
  servingsGiven,
  matcher,
  onLines,
  onServings,
  onAnalyze,
  onBack,
}: {
  title?: string
  lines: DraftLine[]
  servings: number
  servingsGiven: boolean
  matcher: Matcher
  onLines: Dispatch<SetStateAction<DraftLine[]>>
  onServings: (servings: number) => void
  onAnalyze: () => void
  onBack: () => void
}) {
  const flagged = lines.filter((l) => lineFlag(l, grams(l).error).needsLook)
  // Keep the typed text, so clearing the field to retype doesn't snap it to 1.
  const [servingsText, setServingsText] = useState(String(servings))
  // Updates read the newest lines, so an edit made while another line waits for the Worker is kept.
  const update = (next: DraftLine) => onLines((prev) => prev.map((l) => (l.id === next.id ? next : l)))
  const reply: Reply = (asked, apply) => onLines((prev) => applyIfUnchanged(prev, asked, apply))

  return (
    <section className="card" aria-labelledby="confirm-title">
      <h2 id="confirm-title">Check the ingredients{title ? `: ${title}` : ''}</h2>
      <p className="hint">Each line is matched to a USDA food. Change anything that looks wrong; nothing is counted until you analyze.</p>

      <label className="servings">
        <span>Servings</span>
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={servingsText}
          onChange={(e) => {
            setServingsText(e.target.value)
            const n = Number(e.target.value)
            if (Number.isFinite(n) && n > 0) onServings(n)
          }}
          onBlur={() => setServingsText(String(servings))}
        />
        {!servingsGiven && <span className="hint small">Not given in the recipe, so 1 is assumed.</span>}
      </label>

      <p className={`summary${flagged.length || lines.length === 0 ? ' needs-look' : ''}`} role="status">
        {lines.length === 0
          ? 'No ingredient lines found. Go back and add one ingredient per line, with an amount.'
          : flagged.length === 0
          ? `All ${lines.length} lines matched.`
          : `${flagged.length} of ${lines.length} lines need a look: ${flagged.map((l) => l.name || l.raw).join(', ')}.`}
      </p>

      <ul className="lines">
        {lines.map((l) => (
          <LineRow key={l.id} line={l} matcher={matcher} onChange={update} onReply={reply} />
        ))}
      </ul>

      <div className="actions">
        <button type="button" onClick={onAnalyze} disabled={lines.length === 0}>
          Analyze recipe
        </button>
        <button type="button" className="ghost" onClick={onBack}>
          Edit the recipe text
        </button>
      </div>
    </section>
  )
}
