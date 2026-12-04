import { useState } from 'react'
import { Mascot } from './components/Mascot'
import { MOODS, type Mood } from './components/mascot-moods'
import { ProgressRing } from './components/ProgressRing'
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

// Sample values for the milestone 1 preview only. Real numbers arrive with the nutrition engine.
const PREVIEW_RINGS = [
  { label: 'Protein', value: 1.1, detail: 'sample' },
  { label: 'Fiber', value: 0.9, detail: 'sample' },
  { label: 'Iron', value: 0.7, detail: 'sample' },
  { label: 'Calcium', value: 0.45, detail: 'sample' },
]

export default function App() {
  const [recipe, setRecipe] = useState('')
  const [mood, setMood] = useState<Mood>('happy')

  const nextMood = () => setMood(MOODS[(MOODS.indexOf(mood) + 1) % MOODS.length])

  return (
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

        <section className="card">
          <h2>Your recipe</h2>
          <p className="hint">One ingredient per line, with an amount. Add "serves 4" so results are per serving.</p>
          <textarea
            value={recipe}
            onChange={(e) => setRecipe(e.target.value)}
            placeholder={SAMPLE}
            aria-label="Recipe ingredients"
          />
          <div className="actions">
            <button disabled title="The nutrition engine is coming in the next milestone">
              Analyze recipe
            </button>
            <button className="ghost" onClick={() => setRecipe(SAMPLE)}>
              Try a sample
            </button>
          </div>
          <p className="soon">Analysis is under construction. The nutrition engine is the next milestone.</p>
        </section>

        <section className="card">
          <h2>Preview</h2>
          <p className="hint">This is how results will look. These are sample values, not a real analysis.</p>
          <div className="rings">
            {PREVIEW_RINGS.map((r) => (
              <ProgressRing key={r.label} {...r} />
            ))}
          </div>
        </section>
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
  )
}
