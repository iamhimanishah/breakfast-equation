import { useId, useState } from 'react'
import { DEFAULT_TARGETS, MICRO_KEYS, NUTRIENT_LABELS, type Food, type NutrientKey } from '../engine/index.ts'

const MACROS: { key: NutrientKey; unit: string }[] = [
  { key: 'kcal', unit: 'kcal' },
  { key: 'protein', unit: 'g' },
  { key: 'carbs', unit: 'g' },
  { key: 'fat', unit: 'g' },
  { key: 'fiber', unit: 'g' },
]
const MICROS = MICRO_KEYS.map((key) => ({ key, unit: DEFAULT_TARGETS[key].unit }))

let nextManualId = -1

/** Per-100 g values typed in from a label. Blank fields are left out, so they count as "not listed". */
export function ManualFoodForm({ name, onSave, onCancel }: { name: string; onSave: (food: Food) => void; onCancel: () => void }) {
  const id = useId()
  const [label, setLabel] = useState(name)
  const [values, setValues] = useState<Partial<Record<NutrientKey, string>>>({})
  const [invalid, setInvalid] = useState<NutrientKey[]>([])
  const [microsOpen, setMicrosOpen] = useState(false)
  const inputId = (key: NutrientKey) => `${id}-${key}`
  const field = ({ key, unit }: { key: NutrientKey; unit: string }) => (
    <div key={key} className="manual-field">
      <label htmlFor={inputId(key)}>
        {NUTRIENT_LABELS[key]} <span className="unit">({unit})</span>
      </label>
      <input
        id={inputId(key)}
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        value={values[key] ?? ''}
        aria-invalid={invalid.includes(key) || undefined}
        aria-describedby={invalid.includes(key) ? `${id}-${key}-error` : undefined}
        onChange={(e) => setValues({ ...values, [key]: e.target.value })}
      />
      {invalid.includes(key) && (
        <span className="field-error" id={`${id}-${key}-error`}>
          Enter 0 or more, or leave blank
        </span>
      )}
    </div>
  )

  const save = () => {
    const per100g: Food['per100g'] = {}
    const bad: NutrientKey[] = []
    for (const { key } of [...MACROS, ...MICROS]) {
      const text = values[key]
      // A number field reports "" for text it can't parse ("1-2", "e"), and React fires no change
      // for it, so ask the field itself.
      const input = document.getElementById(inputId(key)) as HTMLInputElement | null
      if (input?.validity.badInput) {
        bad.push(key)
        continue
      }
      if (text === undefined || text.trim() === '') continue
      const n = Number(text)
      if (Number.isFinite(n) && n >= 0) per100g[key] = n
      else bad.push(key)
    }
    // A typed value that isn't a valid amount is an error, never silently "not listed".
    setInvalid(bad)
    if (bad.length > 0) {
      // Show the first bad field, opening the micronutrients if it's in there.
      if (bad.some((k) => MICROS.some((m) => m.key === k))) setMicrosOpen(true)
      requestAnimationFrame(() => document.getElementById(inputId(bad[0]))?.focus())
      return
    }
    onSave({ fdcId: nextManualId--, name: label.trim() || name, source: 'manual', per100g, portions: [] })
  }

  return (
    <div className="panel" role="group" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>Enter values from a label, per 100 g</h3>
      <p className="hint small">Divide the label's numbers by its serving size in grams, then multiply by 100. Leave a field blank if the label doesn't list it.</p>
      <label className="manual-field wide">
        <span>Food name</span>
        <input value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <div className="manual-grid">{MACROS.map(field)}</div>
      <details open={microsOpen} onToggle={(e) => setMicrosOpen(e.currentTarget.open)}>
        <summary>Micronutrients (optional)</summary>
        <div className="manual-grid">{MICROS.map(field)}</div>
      </details>
      {invalid.length > 0 && (
        <p className="field-error" role="alert">
          {invalid.length === 1 ? 'One value needs fixing' : `${invalid.length} values need fixing`}: enter 0 or more, or leave the field blank.
        </p>
      )}
      <div className="actions">
        <button type="button" onClick={save}>
          Use these values
        </button>
        <button type="button" className="ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  )
}
