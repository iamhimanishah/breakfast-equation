/** One ingredient line as typed, split into amount, unit and food name. */
export interface ParsedLine {
  raw: string
  /** Undefined when the line gives no amount ("salt to taste"). */
  amount?: number
  /** Canonical unit ("g", "tbsp", "cup", "medium"), or "" for a piece count. */
  unit: string
  /** The food words used for matching, without notes. */
  name: string
  notes: string[]
  optional: boolean
  assumptions: string[]
}

export interface ParsedRecipe {
  title?: string
  servings?: number
  lines: ParsedLine[]
}

const FRACTIONS: Record<string, string> = {
  '½': '1/2',
  '¼': '1/4',
  '¾': '3/4',
  '⅓': '1/3',
  '⅔': '2/3',
  '⅛': '1/8',
}

// Unit spellings to canonical units, longest first so "fl oz" wins over "oz".
const UNIT_WORDS: [RegExp, string][] = [
  [/^(?:fluid ounces?|fl\.? oz\.?)/i, 'fl oz'],
  [/^(?:tablespoons?|tbsps?\.?|tbs\.?)/i, 'tbsp'],
  [/^(?:teaspoons?|tsps?\.?)/i, 'tsp'],
  [/^(?:cups?|c\.|c(?=\s*\/))/i, 'cup'],
  [/^(?:kilograms?|kgs?)/i, 'kg'],
  [/^(?:grams?|g)/i, 'g'],
  [/^(?:ounces?|oz\.?)/i, 'oz'],
  [/^(?:pounds?|lbs?\.?)/i, 'lb'],
  [/^(?:millilit(?:er|re)s?|ml)/i, 'ml'],
  [/^(?:lit(?:er|re)s?|l)/i, 'l'],
  [/^(?:pinch(?:es)?)/i, 'pinch'],
  [/^(?:dash(?:es)?)/i, 'dash'],
  [/^(?:shots?)/i, 'shot'],
  [/^(?:scoops?)/i, 'scoop'],
  [/^(?:slices?)/i, 'slice'],
  [/^(?:cloves?)/i, 'clove'],
  [/^(?:handfuls?)/i, 'handful'],
  [/^(?:pieces?)/i, 'piece'],
  [/^(?:packets?)/i, 'packet'],
  [/^(?:containers?)/i, 'container'],
  [/^extra[ -]large/i, 'extra large'],
  [/^(?:small|medium|large)/i, ''],
]

const PREP_WORDS =
  /^(?:chopped|sliced|diced|minced|melted|softened|divided|mashed|toasted|frozen|fresh|packed|sifted|peeled|pitted|halved|thawed|grated|crushed|cubed|rinsed|drained|warmed|cooled|beaten|cored|finely|roughly|thinly|lightly|optional|at room temperature|room temperature|or more|plus)\b/i

const NUM = String.raw`\d+(?:\.\d+)?`
// "1 1/2" and "1-1/2" are mixed numbers; "1-2" is a range.
const AMOUNT = String.raw`(?:\d+(?:\s+|-)\d+\/\d+|\d+\/\d+|${NUM})`
const RANGE_RE = new RegExp(String.raw`^(${AMOUNT})\s*(?:-|to)\s*(${AMOUNT})\s*`, 'i')
const AMOUNT_RE = new RegExp(String.raw`^(${AMOUNT})\s*`)
const WORD_AMOUNT_RE = /^(?:a|an|one)\s+/i

function toNumber(text: string): number {
  const parts = text.trim().split(/\s+|-/)
  return parts.reduce((sum, part) => {
    const [n, d] = part.split('/')
    return sum + (d === undefined ? Number(n) : Number(n) / Number(d))
  }, 0)
}

const round = (n: number): number => Math.round(n * 1000) / 1000

function normalizeText(raw: string): string {
  let s = raw.replace(/[\u2013\u2014]/g, '-')
  for (const [glyph, frac] of Object.entries(FRACTIONS)) {
    s = s.replace(new RegExp(String.raw`(\d)\s*${glyph}`, 'g'), `$1 ${frac}`).replaceAll(glyph, frac)
  }
  return s.replace(/\s+/g, ' ').trim()
}

/** Reads a unit at the start of `rest`, if one is there. */
function readUnit(rest: string): { unit: string; rest: string } | undefined {
  // Single-letter T and t are case-sensitive cookbook shorthands.
  const short = /^([Tt])(?=\s|\.|$)\.?\s*/.exec(rest)
  if (short) return { unit: short[1] === 'T' ? 'tbsp' : 'tsp', rest: rest.slice(short[0].length) }
  for (const [re, canonical] of UNIT_WORDS) {
    const m = re.exec(rest)
    if (!m) continue
    const after = rest.slice(m[0].length)
    if (after !== '' && !/^[\s(.,/]/.test(after)) continue
    return { unit: canonical || m[0].toLowerCase(), rest: after.trim() }
  }
  return undefined
}

export function parseLine(raw: string): ParsedLine {
  const notes: string[] = []
  const assumptions: string[] = []
  let optional = false
  let s = normalizeText(raw)
    .replace(/^(?:[-*•]|\d+[.)])\s+/, '')
    .trim()

  const optionalPrefix = /^optional:?\s*/i.exec(s)
  if (optionalPrefix) {
    optional = true
    s = s.slice(optionalPrefix[0].length)
  }

  let amount: number | undefined
  let range: [string, string] | undefined
  const rangeMatch = RANGE_RE.exec(s)
  // A falling pair ("3-2") isn't a range; read the first number only.
  const r = rangeMatch && toNumber(rangeMatch[2]) > toNumber(rangeMatch[1]) ? rangeMatch : null
  const a = r ? undefined : AMOUNT_RE.exec(s)
  const w = r || a ? undefined : WORD_AMOUNT_RE.exec(s)
  if (r) {
    range = [r[1], r[2]]
    amount = round((toNumber(r[1]) + toNumber(r[2])) / 2)
    s = s.slice(r[0].length)
  } else if (a) {
    amount = toNumber(a[1])
    s = s.slice(a[0].length)
  } else if (w) {
    amount = 1
    s = s.slice(w[0].length)
  } else if (/^(?:pinch|dash)\b/i.test(s)) {
    // "pinch of salt" means one pinch.
    amount = 1
  }

  let unit = ''
  if (amount !== undefined) {
    const u = readUnit(s)
    if (u) {
      unit = u.unit
      s = u.rest
      if (unit === 'l') {
        unit = 'ml'
        amount = round(amount * 1000)
      }
      // A second measure: "1 cup/240ml" or "1 cup (240 ml)".
      const second = /^\/\s*(\d+(?:\.\d+)?\s*[a-z]+\.?)\s*/i.exec(s)
      if (second) {
        notes.push(second[1].trim())
        s = s.slice(second[0].length)
      }
      const paren = /^\(([^)]*)\)\s*/.exec(s)
      if (paren) {
        notes.push(paren[1].trim())
        s = s.slice(paren[0].length)
      }
      s = s.replace(/^of\s+/i, '')
    }
  }

  // Parentheticals anywhere in the name become notes.
  s = s.replace(/\(([^)]*)\)/g, (_, inner: string) => {
    notes.push(inner.trim())
    return ' '
  })
  // "to taste" anywhere becomes a note.
  s = s.replace(/,?\s*\b(?:or\s+)?to taste\b/i, () => {
    notes.push('to taste')
    return ' '
  })
  // A trailing comma phrase that describes preparation becomes a note; commas between foods stay.
  for (;;) {
    const m = /,\s*([^,]+)$/.exec(s)
    if (!m || !PREP_WORDS.test(m[1].trim())) break
    notes.unshift(m[1].trim())
    s = s.slice(0, m.index)
  }

  const name = s.replace(/\s+/g, ' ').replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '')
  // "plus 2 tbsp for topping" is a second amount this line doesn't count; say so.
  for (const note of notes) {
    if (/^plus\b/i.test(note) && /\d/.test(note)) {
      assumptions.push(`${name}: "${note}" is not counted; add it as its own line to count it`)
    }
  }
  if (notes.some((n) => /^optional$/i.test(n))) optional = true
  if (range) {
    const shown = unit ? ` ${unit}` : ''
    assumptions.push(`${name}: ${toNumber(range[0])} to ${toNumber(range[1])}${shown} given; used ${amount}`)
  }

  return { raw, amount, unit, name, notes, optional, assumptions }
}

// Each pattern is paired with whether it is an explicit serving count ("serves"/"N servings").
// An explicit count takes precedence over a batch "yield"/"makes" count when a recipe gives both.
const SERVINGS_RES: [RegExp, boolean][] = [
  [/\b(?:serves|servings)\s*:?\s*(\d+(?:\.\d+)?)/i, true],
  [/\b(?:yields?|makes)\s*:?\s*(\d+(?:\.\d+)?)/i, false],
  [/(?<![\d.])(\d+(?:\.\d+)?)\s+servings?\b/i, true],
]
// Only a line that is just the heading word ends the ingredients ("Preparation: 5 minutes" doesn't).
const DIRECTIONS_RE = /^(?:directions|method|instructions|steps|preparation|notes|tips|nutrition)\s*:?$/i
// Time labels such as "Prep time: 5 minutes" or "Preparation: 5 minutes" aren't ingredients.
const TIME_LABEL_RE = /^(?:prep(?:aration)?|cook(?:ing)?|bake|baking|total|active|chill(?:ing)?|rest(?:ing)?)(?:\s+time)?\s*:?\s*\d/i

function readServings(line: string): { servings: number; rest: string; explicit: boolean } | undefined {
  for (const [re, explicit] of SERVINGS_RES) {
    const m = re.exec(line)
    if (m) {
      const rest = line
        .replace(m[0], ' ')
        .replace(/\(\s*\)/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '')
      return { servings: Number(m[1]), rest, explicit }
    }
  }
  return undefined
}

export function parseRecipe(text: string): ParsedRecipe {
  const recipe: ParsedRecipe = { lines: [] }
  let first = true
  let servingsExplicit = false
  for (const rawLine of text.split(/\r?\n/)) {
    const raw = rawLine.trim()
    if (raw === '') continue
    if (DIRECTIONS_RE.test(raw)) break
    if (TIME_LABEL_RE.test(raw)) continue
    if (raw.endsWith(':') || /^ingredients$/i.test(raw)) {
      first = false
      continue
    }

    const line = parseLine(raw)
    // "4 servings" parses like an ingredient named "servings".
    if (line.amount === undefined || /^servings?$/i.test(line.name)) {
      const servings = readServings(raw)
      if (servings) {
        // Zero (or an overflow to Infinity) can't divide; leave it unset so 1 is assumed and shown.
        // The first count wins, but an explicit "serves" count upgrades an earlier yield/makes count.
        if (Number.isFinite(servings.servings) && servings.servings > 0) {
          if (recipe.servings === undefined || (servings.explicit && !servingsExplicit)) {
            recipe.servings = servings.servings
            servingsExplicit = servings.explicit
          }
        }
        if (first && servings.rest) recipe.title = servings.rest
        first = false
        continue
      }
      if (first) {
        recipe.title = raw
        first = false
        continue
      }
    }
    first = false
    recipe.lines.push(line)
  }
  return recipe
}
