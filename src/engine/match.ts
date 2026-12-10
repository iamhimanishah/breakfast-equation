import { ALIASES, type Alias } from '../data/aliases.ts'
import { NUTRIENT_LABELS, type Food, type NutrientKey } from './types.ts'

export type Confidence = 'high' | 'medium' | 'low' | 'none'

export interface Match {
  food?: Food
  confidence: Confidence
  via: 'alias' | 'search' | 'none'
  /** Plain-language reason shown on the confirm screen. */
  reason: string
  /** Other foods to offer, best first, including `food`. */
  candidates: Food[]
  assumptions: string[]
}

export interface Matcher {
  match(name: string): Match
  /** The shortlist food for the whole name, if any (no search). */
  matchAlias(name: string): Match | undefined
  search(query: string, limit?: number): Food[]
  byId(fdcId: number): Food | undefined
  /** Labels of the core values (kcal, protein, carbs, fat) a food lists no value for. */
  missingCore(food: Food): string[]
}

const CORE: NutrientKey[] = ['kcal', 'protein', 'carbs', 'fat']
const STOP = new Set(['of', 'and', 'or', 'the', 'a', 'an', 'with', 'for', 'in'])

// Words that describe a food without changing which food it is.
const MODIFIERS = new Set(
  (
    'sliced chopped diced unsweetened plain raw fresh frozen organic whole ripe mixed large medium small ' +
    'natural pure ground smooth creamy shelled hulled pitted peeled halved extra virgin cold warm hot ' +
    'heaping level packed lightly toasted crushed mashed grated'
  ).split(' '),
)

// Kinds of USDA food that are rarely what a recipe means, unless the query says so.
const PENALTIES: [RegExp, string, number][] = [
  [/^babyfood/, 'babyfood', 4],
  [/^candies/, 'candy', 4],
  [/^fast foods/, 'fast', 4],
  [/^restaurant/, 'restaurant', 4],
  [/^(?:snacks|desserts|puddings|pies|cookies|cakes)/, 'snack', 3],
  [/^cereals ready-to-eat/, 'cereal', 3],
  [/\bsyrup\b/, 'syrup', 1],
]
const STATE_BONUS = /\b(?:raw|dry|plain|unsweetened|unprepared)\b/
// Words that name a form of a food. A shortlist entry with a note assumes a form ("cooked quinoa
// assumed"), so a line that names a form isn't trusted to it ("raw quinoa", "fresh ginger").
const STATE_WORDS = new Set(['raw', 'fresh', 'dry', 'dried', 'uncooked', 'cooked', 'canned', 'ground', 'frozen'])
/** Words that can name the food itself: not a stop word and not a form word. */
const foodWords = (words: string[]) => words.filter((w) => !STOP.has(w) && !STATE_WORDS.has(w))

function singular(word: string): string {
  if (word.length <= 3 || word.endsWith('ss') || /\d/.test(word)) return word
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (/(?:ches|shes|xes|oes)$/.test(word)) return word.slice(0, -2)
  if (word.endsWith('s')) return word.slice(0, -1)
  return word
}

export function normalize(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/yoghurt/g, 'yogurt')
    .replace(/[^a-z0-9%]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map(singular)
  const out: string[] = []
  for (let i = 0; i < words.length; i++) {
    if (words[i] === 'soy' && words[i + 1] === 'milk') {
      out.push('soymilk')
      i++
    } else out.push(words[i])
  }
  return out
}

interface Prepared {
  food: Food
  words: Set<string>
  head: Set<string>
  lower: string
  wordCount: number
  incomplete: boolean
  brand: boolean
}

function valueCount(f: Food): number {
  return Object.values(f.per100g).filter((v) => v !== undefined).length
}

/** Finds `needle` as a run of consecutive words inside `hay`. */
function indexOfRun(hay: string[], needle: string[]): number {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer
    return i
  }
  return -1
}

export function createMatcher(allFoods: Food[], aliases: Record<string, Alias> = ALIASES): Matcher {
  // Hide foods with no values, and keep one food per name: the one with more values.
  const byName = new Map<string, Food>()
  for (const f of allFoods) {
    if (valueCount(f) === 0) continue
    const key = f.name.toLowerCase()
    const seen = byName.get(key)
    if (!seen || valueCount(f) > valueCount(seen) || (valueCount(f) === valueCount(seen) && f.fdcId < seen.fdcId)) {
      byName.set(key, f)
    }
  }
  const foods = [...byName.values()]
  const ids = new Map(foods.map((f) => [f.fdcId, f]))

  const missingCore = (f: Food) => CORE.filter((k) => f.per100g[k] === undefined).map((k) => NUTRIENT_LABELS[k])

  const prepared: Prepared[] = foods.map((food) => ({
    food,
    words: new Set(normalize(food.name)),
    head: new Set(normalize(food.name.split(',')[0])),
    lower: food.name.toLowerCase(),
    wordCount: normalize(food.name).length,
    incomplete: missingCore(food).length > 0,
    brand: /\b[A-Z][A-Z'&]{2,}\b/.test(food.name.replace(/\bNFS\b|\bUSDA\b|\bNLEA\b/g, '')),
  }))

  const aliasList = Object.entries(aliases)
    .map(([phrase, alias]) => ({ words: normalize(phrase), phrase, alias }))
    .filter((a) => ids.has(a.alias.fdcId))
    .sort((a, b) => b.words.length - a.words.length)

  function scoreAll(query: string): { p: Prepared; score: number; coverage: number }[] {
    const q = normalize(query).filter((w) => !STOP.has(w))
    if (q.length === 0) return []
    const qText = q.join(' ')
    const hasFoodWord = foodWords(q).length > 0
    const results: { p: Prepared; score: number; coverage: number }[] = []
    for (const p of prepared) {
      let score = 0
      let matched = 0
      let named = false
      for (const w of q) {
        const before = matched
        if (p.head.has(w)) {
          score += 3
          matched++
        } else if (p.words.has(w)) {
          score += 2
          matched++
        } else if (w.length >= 4 && [...p.words].some((fw) => fw.length >= 4 && (fw.startsWith(w) || w.startsWith(fw)))) {
          score += 1
          matched += 0.5
        }
        if (matched > before && !STATE_WORDS.has(w)) named = true
      }
      // A food that shares only form words ("fresh", "ground") isn't the food the line names:
      // "fresh ground ginger" must not pick "Pork, fresh, ground, raw".
      if (matched === 0 || (hasFoodWord && !named)) continue
      score -= 0.15 * Math.max(0, p.wordCount - matched)
      if (STATE_BONUS.test(p.lower) && !q.some((w) => STATE_BONUS.test(w))) score += 1
      for (const [re, word, cost] of PENALTIES) if (re.test(p.lower) && !qText.includes(word)) score -= cost
      if (p.brand) score -= 2
      if (p.incomplete) score -= 1.5
      results.push({ p, score, coverage: matched / q.length })
    }
    return results.sort((a, b) => b.score - a.score || a.p.food.fdcId - b.p.food.fdcId)
  }

  function search(query: string, limit = 8): Food[] {
    return scoreAll(query)
      .slice(0, limit)
      .map((r) => r.p.food)
  }

  function aliasFor(name: string): { alias: Alias; phrase: string; extra: string[] } | undefined {
    const words = normalize(name).filter((w) => !STOP.has(w))
    for (const a of aliasList) {
      const at = indexOfRun(words, a.words)
      if (at === -1) continue
      const extra = [...words.slice(0, at), ...words.slice(at + a.words.length)]
      return { alias: a.alias, phrase: a.phrase, extra }
    }
    return undefined
  }

  function aliasMatch(name: string): Match | undefined {
    const hit = aliasFor(name)
    if (!hit) return undefined
    // Each extra word must only describe the food, or, for a state word (raw, fresh, canned...),
    // agree with the shortlist note or the food's own USDA name. "canned pumpkin" and "fresh
    // spinach" (Spinach, raw) agree; "raw quinoa" and "fresh pumpkin puree" (canned) don't.
    const food = ids.get(hit.alias.fdcId)!
    const noteWords = new Set(normalize(hit.alias.note ?? ''))
    // The food's form: its note, its USDA name, and its portion qualifiers ("cup, ground").
    const formWords = new Set([
      ...noteWords,
      ...normalize(food.name),
      // Bracketed text is a size note ('medium (2" dia, 5" long, raw)'), not the food's form.
      ...food.portions.flatMap((p) => normalize(p.label.replace(/\([^)]*\)/g, ' ').split(',').slice(1).join(' '))),
    ])
    if (formWords.has('raw')) formWords.add('fresh')
    // A food USDA lists as dry (oats, cocoa powder) is also the raw, uncooked form ("raw oats").
    if (formWords.has('dry')) for (const w of ['raw', 'uncooked']) formWords.add(w)
    // USDA spice names often leave out "ground" ("Spices, cardamom"), but they are ground.
    if (/^spices,/i.test(food.name)) formWords.add('ground')
    const agrees = (w: string) => (STATE_WORDS.has(w) ? formWords.has(w) : noteWords.has(w) || MODIFIERS.has(w))
    if (!hit.extra.every(agrees)) return undefined
    const missing = missingCore(food)
    return {
      food,
      confidence: 'high',
      via: 'alias',
      reason: `Shortlist: "${hit.phrase}"`,
      candidates: [food, ...search(name, 5).filter((f) => f !== food)],
      assumptions: [
        ...(hit.alias.note ? [hit.alias.note] : []),
        ...(missing.length > 0 ? [`${food.name}: USDA lists no ${missing.join(', ')}; counted as 0`] : []),
      ],
    }
  }

  function match(name: string): Match {
    const parts = name.split(/\s+or\s+/i)
    if (parts.length > 1) {
      // "soy or dairy milk": try the first option, completed with the last word if needed.
      const last = parts[parts.length - 1].trim().split(/\s+/)
      const first = parts[0].trim()
      const options = [first, `${first} ${last[last.length - 1]}`]
      for (const option of options) {
        const m = aliasMatch(option)
        if (m) return { ...m, assumptions: [...m.assumptions, `"${name}": used ${option}`] }
      }
    }

    const alias = aliasMatch(name)
    if (alias) return alias

    const scored = scoreAll(name)
    const candidates = scored.slice(0, 6).map((r) => r.p.food)
    // A shortlist phrase inside an unknown food ("milk" in "coconut milk") is offered, not trusted.
    const partial = aliasFor(name)
    if (partial) {
      const f = ids.get(partial.alias.fdcId)!
      if (!candidates.includes(f)) candidates.splice(1, 0, f)
    }
    const [top, next] = scored
    if (!top) {
      // When the line names a food, only foods sharing that name count, so say which word went unmatched.
      const reason = foodWords(normalize(name)).length > 0
        ? 'No USDA food matches the food name in this line'
        : 'No USDA food shares a word with this line'
      return { confidence: 'none', via: 'none', reason, candidates, assumptions: [] }
    }
    // Clear when the winner leads, or the runner-up is a variant of the same food (same main noun).
    const sameFood = next !== undefined && [...top.p.head].some((w) => next.p.head.has(w))
    const clear = !next || top.score - next.score >= 0.75 || sameFood
    const confidence: Confidence = top.coverage >= 1 && clear ? 'medium' : 'low'
    const reason =
      top.coverage < 1
        ? 'Best search result, but not every word was found'
        : clear
          ? 'Best search result'
          : 'Best search result, but a different food scored almost the same'
    const assumptions = top.p.incomplete
      ? [`${top.p.food.name}: USDA lists no ${missingCore(top.p.food).join(', ')}; counted as 0`]
      : []
    return { food: top.p.food, confidence, via: 'search', reason, candidates, assumptions }
  }

  return { match, matchAlias: aliasMatch, search, byId: (id) => ids.get(id), missingCore }
}
