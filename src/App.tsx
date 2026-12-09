import { useState } from 'react'
import { ConfirmIngredients } from './components/ConfirmIngredients'
import { Mascot } from './components/Mascot'
import { MOODS, type Mood } from './components/mascot-moods'
import { ProgressRing } from './components/ProgressRing'
import { ResultsScreen } from './components/results/ResultsScreen'
import { WinterBackground } from './components/WinterBackground'
import { loadFoods } from './data/load-foods'
import {
  analyzeRecipe,
  createMatcher,
  draftAssumptions,
  draftRecipe,
  parseRecipe,
  toIngredients,
  type DraftLine,
  type Matcher,
  type RecipeResult,
} from './engine/index.ts'
import './styles/app.css'

const SAMPLE = `Cocoa tri berry baked oats (serves 4)
160 g rolled oats
60 g pea protein powder
4 tbsp cocoa
4 tbsp ground flax
400 g mixed blueberries, blackberries and raspberries
60 g almonds
1 1/2 cups soy milk
120 g unsweetened applesauce
1 tsp baking powder
pinch of salt`

// Sample values for the preview only. Real rings arrive with the results screen (M4).
const PREVIEW_RINGS = [
  { label: 'Protein', value: 1.1, detail: 'sample' },
  { label: 'Fiber', value: 0.9, detail: 'sample' },
  { label: 'Iron', value: 0.7, detail: 'sample' },
  { label: 'Calcium', value: 0.45, detail: 'sample' },
]

type Stage =
  | { kind: 'edit' }
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'confirm' }
  | { kind: 'results'; result: RecipeResult; assumptions: string[] }

// The typed recipe is kept for this browser tab, so "Reload the page" (offered when the food
// list fails to load) doesn't lose it. Storage can be unavailable; then it just isn't kept.
const RECIPE_KEY = 'breakfast-equation:recipe'
function readSavedRecipe(): string {
  try {
    return sessionStorage.getItem(RECIPE_KEY) ?? ''
  } catch {
    return ''
  }
}
function saveRecipe(text: string) {
  try {
    sessionStorage.setItem(RECIPE_KEY, text)
  } catch {
    // Private mode or storage off: nothing to do.
  }
}

export default function App() {
  const [recipe, setRecipeState] = useState(readSavedRecipe)
  const setRecipe = (text: string) => {
    setRecipeState(text)
    saveRecipe(text)
  }
  const [mood, setMood] = useState<Mood>('happy')
  const [stage, setStage] = useState<Stage>({ kind: 'edit' })
  const [title, setTitle] = useState<string>()
  const [lines, setLines] = useState<DraftLine[]>([])
  const [servings, setServings] = useState(1)
  const [servingsGiven, setServingsGiven] = useState(false)
  const [matcher, setMatcher] = useState<Matcher | null>(null)

  const check = async () => {
    setStage({ kind: 'loading' })
    let m = matcher
    try {
      m ??= createMatcher(await loadFoods())
    } catch {
      setStage({ kind: 'error' })
      return
    }
    setMatcher(m)
    const parsed = parseRecipe(recipe)
    setTitle(parsed.title)
    setServings(parsed.servings ?? 1)
    setServingsGiven(parsed.servings !== undefined)
    setLines(draftRecipe(parsed, m))
    setStage({ kind: 'confirm' })
  }

  const analyze = () => {
    if (!(Number.isFinite(servings) && servings > 0)) return
    const assumptions = draftAssumptions(lines)
    if (!servingsGiven) assumptions.unshift(`Servings not given in the recipe; ${servings} used`)
    setStage({ kind: 'results', result: analyzeRecipe(toIngredients(lines), servings), assumptions })
  }

  const nextMood = () => setMood(MOODS[(MOODS.indexOf(mood) + 1) % MOODS.length])

  return (
    <>
      <WinterBackground />
      <div className="page">
      <header className="topbar">
        <span className="logo">Breakfast Equation</span>
        <a href="https://github.com/iamhimanishah/breakfast-equation" target="_blank" rel="noreferrer">
          GitHub
        </a>
      </header>

      <main>
        <section className="hero">
          <button className="mascot-button" onClick={nextMood}>
            <Mascot mood={mood} size={170} />
            <span className="visually-hidden">(click to change mood)</span>
          </button>
          <div>
            <h1>What's really in your recipe?</h1>
            <p className="lede">
              Paste a recipe and see its protein, carbs, fat, fiber and 12 micronutrients, per serving. Every number
              comes from USDA FoodData Central, and every assumption is shown.
            </p>
          </div>
        </section>

        {(stage.kind === 'edit' || stage.kind === 'loading' || stage.kind === 'error') && (
          <section className="card">
            <h2 id="recipe-title">Your recipe</h2>
            <p className="hint" id="recipe-hint">
              One ingredient per line, with an amount. Add "serves 4" so results are per serving.
            </p>
            <textarea
              value={recipe}
              readOnly={stage.kind === 'loading'}
              aria-busy={stage.kind === 'loading' || undefined}
              onChange={(e) => setRecipe(e.target.value)}
              placeholder={SAMPLE}
              aria-labelledby="recipe-title"
              aria-describedby="recipe-hint"
            />
            <div className="actions">
              <button onClick={check} disabled={recipe.trim() === '' || stage.kind === 'loading'}>
                {stage.kind === 'loading' ? 'Loading foods...' : 'Check ingredients'}
              </button>
              <button className="ghost" onClick={() => setRecipe(SAMPLE)} disabled={stage.kind === 'loading'}>
                Try a sample
              </button>
            </div>
            {stage.kind === 'loading' && (
              <p className="hint small" role="status">
                Loading the USDA food list (about 0.5 MB, once per visit).
              </p>
            )}
            {stage.kind === 'error' && (
              <div className="load-error" role="alert">
                <p>
                  The USDA food list didn't load. Check your connection and try again. If that doesn't work, reload the
                  page; your recipe is kept.
                </p>
                <div className="actions">
                  <button onClick={check}>Try again</button>
                  <button className="ghost" onClick={() => window.location.reload()}>
                    Reload the page
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {stage.kind === 'confirm' && matcher && (
          <ConfirmIngredients
            title={title}
            lines={lines}
            servings={servings}
            servingsGiven={servingsGiven}
            matcher={matcher}
            onLines={setLines}
            onServings={setServings}
            onAnalyze={analyze}
            onBack={() => setStage({ kind: 'edit' })}
          />
        )}

        {stage.kind === 'results' && (
          <ResultsScreen
            title={title}
            result={stage.result}
            lines={lines}
            servings={servings}
            assumptions={stage.assumptions}
            onLines={setLines}
            onBack={() => setStage({ kind: 'confirm' })}
          />
        )}

        {stage.kind === 'edit' && (
          <section className="card">
            <h2>Preview</h2>
            <p className="hint">This is how results will look. These are sample values, not a real analysis.</p>
            <div className="rings">
              {PREVIEW_RINGS.map((r) => (
                <ProgressRing key={r.label} {...r} />
              ))}
            </div>
          </section>
        )}
      </main>

      <footer>
        <p>
          Nutrition data:{' '}
          <a href="https://fdc.nal.usda.gov/" target="_blank" rel="noreferrer">
            USDA FoodData Central
          </a>
          . Open source under the MIT license. Not medical advice.
        </p>
      </footer>
      </div>
    </>
  )
}
