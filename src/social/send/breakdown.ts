// Rules for "Break it down": pasted recipe text to at most 8 steps, each with a figure action.
// Never makes up a step.

import { parseLine, parseRecipe, readUnit, type ParsedLine } from '../../engine/parse'
import { ACTIONS, type Action } from '../figure/actions'
import { MAX_STEP_TEXT, MAX_STEPS } from './limits.ts'
import { amountFirst, INGREDIENTS_HEADING, isHeading, linesOf, METHOD_HEADING, namesAMethod, NOTES_HEADING, sameLine, titleText, withoutEmojis } from './lines.ts'

export type StepAction = Exclude<Action, 'wave'>
export const STEP_ACTIONS: readonly StepAction[] = ACTIONS.filter((a): a is StepAction => a !== 'wave')
export type DraftStep = { text: string; action: StepAction }

// The prototype's keyword map. The first match wins, so the order matters.
//   serve     serve, plate, enjoy
//   crack     crack...
//   whisk     whisk, beat
//   flip      flip, fold, turn
//   spread    spread, smear
//   toast     toast, grill
//   mash      mash, smash, crush
//   pour      pour, drizzle
//   stir      stir, mix, combine, simmer, cook
//   sprinkle  sprinkle, season, top, garnish, add
//   chop      chop, cut, slice, dice, halve, mince, peel
//   crack     egg...
//   stir      anything else
const KEYWORDS: [RegExp, StepAction][] = [
  [/\b(serve|plate|enjoy)\b/i, 'serve'],
  [/\bcrack/i, 'crack'],
  [/\b(whisk|beat)\b/i, 'whisk'],
  [/\b(flip|fold|turn)\b/i, 'flip'],
  [/\b(spread|smear)\b/i, 'spread'],
  [/\b(toast|grill)\b/i, 'toast'],
  [/\b(mash|smash|crush)\b/i, 'mash'],
  [/\b(pour|drizzle)\b/i, 'pour'],
  [/\b(stir|mix|combine|simmer|cook)\b/i, 'stir'],
  [/\b(sprinkle|season|top|garnish|add)\b/i, 'sprinkle'],
  [/\b(chop|cut|slice|dice|halve|mince|peel)\b/i, 'chop'],
  [/\begg/i, 'crack'],
]

export function actionFor(text: string): StepAction {
  return KEYWORDS.find(([re]) => re.test(text))?.[1] ?? 'stir'
}

const EXAMPLE_TEXT = [
  'Ingredients',
  '1 ripe avocado',
  '2 slices sourdough bread',
  '1 tsp lemon juice',
  '1 pinch salt',
  '1/2 tsp chili flakes',
  '1 pinch black pepper',
  '',
  'Halve the avocado and scoop it out. Mash it with salt and lemon. Toast the bread. Spread the avocado on the toast. Add chili flakes and pepper. Serve.',
].join('\n')

export const EXAMPLE = {
  title: 'Avocado toast',
  text: EXAMPLE_TEXT,
  ingredients: [
    { name: 'ripe avocado', qty: '1', unit: 'whole' },
    { name: 'sourdough bread', qty: '2', unit: 'slices' },
    { name: 'lemon juice', qty: '1', unit: 'tsp' },
    { name: 'salt', qty: '1', unit: 'pinch' },
    { name: 'chili flakes', qty: '0.5', unit: 'tsp' },
    { name: 'black pepper', qty: '1', unit: 'pinch' },
  ],
  steps: [
    { text: 'Halve the avocado and scoop it out', action: 'chop' },
    { text: 'Mash with salt and lemon', action: 'mash' },
    { text: 'Toast the bread', action: 'toast' },
    { text: 'Spread the avocado on the toast', action: 'spread' },
    { text: 'Add chili flakes and pepper', action: 'sprinkle' },
    { text: 'Serve', action: 'serve' },
  ] satisfies DraftStep[] as DraftStep[],
}

// A line opening with one of these is an instruction. Separate from the action keywords, which
// include food words. "meanwhile" is no verb, but it opens a method line all the same.
const COOKING_VERBS = new Set(
  ('add assemble bake beat blend boil brush chill chop combine cook cool cover crack cut dice drain drizzle flip ' +
    'fold fry garnish grate grill halve heat knead layer leave let mash melt microwave mix peel place poach pour ' +
    'preheat put remove rest rinse roast roll scoop scramble season serve set simmer slice soak spoon spread ' +
    'sprinkle squeeze steam stir toast top toss transfer wash warm whisk ' +
    'bring discard divide dust fill finish grease line marinate meanwhile press reduce refrigerate return sear ' +
    'shake sift spray strain sweeten thicken turn wrap cream').split(' '),
)
// List markers: "1." "2)" "3:" (also right before a letter, "1.Boil"), "4 - " (but "1 - 2 cups" is
// a range), "Step 5" alone or with any of those, or a bullet: - * • · or an en or em dash.
// "1.5 cups" is not a marker.
const MARKER =
  /^(?:\d+(?:[.):](?:\s+|(?=\p{L}))|\s+[-\u2013\u2014]\s+(?=[^\s\d]))|step\s*\d+(?:\s*[-\u2013\u2014.):](?:\s+|(?=\p{L}))|\s+)|[-*•·\u2013\u2014]\s+)/iu
// "Step 2" alone on a line is the marker of the next line.
const STEP_LABEL = /^step\s*\d+\s*[-\u2013\u2014.):]?$/i
const STARTS_WITH_AMOUNT = /^[\d½¼¾⅓⅔⅛]/
// A line naming a time unit anywhere is never a row ("2 more minutes on low heat"), and below a row
// or a heading it starts the method. A line naming degrees is never a row either.
const TIME_WORD = /(?<![a-z])(?:secs?|seconds?|mins?|minutes?|hrs?|hours?|overnight)\b/i
// A number with a time word straight after it: "20-min noodles".
const NAMES_A_TIME = /^\d+[\s-]*(?:secs?|seconds?|mins?|minutes?|hrs?|hours?)\b/i
// A dish named by a number: "3-ingredient pancakes", "1-bowl banana bread".
const NAMES_A_DISH = /^\d+(?:[\s-]ingredient|-(?:bowl|pan|pot|layer|calorie))\s+\p{L}/iu
const DEGREES = /(?<![a-z])degrees?\b/i
// A period after one of these, or after a word parse.ts reads as a unit ("1 t. vanilla", "1 c.
// flour"), does not end a sentence.
const ABBREVIATIONS = new Set(
  ('approx doz dr e.g env etc fl gal hr hrs i.e lg med min mins mr mrs ms no pkg pkgs pt pts qt qts sec secs sm st ' +
    'tbl tblsp').split(' '),
)
// Words that are also measures ("1 roll puff pastry", "1 slice bread"), as is any word parse.ts
// reads as a unit. After a leading number such a verb counts only before sentence punctuation,
// at the end of the line, or before one of the words in AFTER_MEASURE.
const MEASURE_WORDS = new Set(
  ('roll squeeze drizzle spoon slice splash dash sprinkle scoop dust spray cube wedge sheet knob dollop pinch ' +
    'stick can bunch clove head sprig piece dab').split(' '),
)
const AFTER_MEASURE = /^(?:[.!?]|$|\s+(?:the|a|an|it|them|into|in|on|over|with|until|to)\b)/i
// Here a cooking word names a food or a measure: "Cream cheese", "Cream, to serve", "Squeeze of lemon".
const NAMES_A_FOOD = /^(?:cream(?:\s+cheese\b|\s*,|$)|[a-z]+\s+of\b)/i
// Servings, yield, time and calorie lines. They aren't instructions. parse.ts's time pattern isn't
// used here: it needs no colon, so it would take "Cook 2 eggs".
const METADATA =
  /^(?:(?:serves|servings|makes|yields?)\s*:?\s*(?:about\s+)?\d|(?:servings|yields?)\s*:|(?:prep(?:aration)?|cook(?:ing)?|total)(?:\s+time\s*(?::|(?:about\s+)?\d|$)|\s*:\s*(?:about\s+)?\d)|ready\s+in\s+(?:about\s+)?\d|(?:macros|calories)\s*:|calories\s+\d|\d+\s*(?:kcal|calories)\b)/i

// "Protein: 28g", alone or with more of them after it. "Protein: 200 g tofu" is an ingredient.
const NUTRIENT = '(?:protein|(?:net )?carbs|carbohydrates|fats?|fib(?:er|re))\\s*:'
const NUTRIENTS = new RegExp(`^${NUTRIENT}\\s*\\d[\\d.]*\\s*(?:g|grams?)?\\.?\\s*(?:$|[|/·•]|per\\b|[,;]?\\s*${NUTRIENT})`, 'i')
// "Calories: 520" or "520 kcal": never an ingredient, but next to "Protein: 45g" it makes that a macro too.
const CALORIES = /^(?:calories\s*:?\s*\d|\d+\s*(?:kcal|calories)\b)/i
// One nutrient alone on its line, with no other below or above it: under Ingredients, "Fat: 20 g" is lard.
const NUTRIENT_ALONE = new RegExp(`^${NUTRIENT}\\s*\\d[\\d.]*\\s*(?:g|grams?)?\\.?\\s*$`, 'i')

function isMetadata(content: string): boolean {
  // A line that goes on to another sentence may hold a step, so keep it.
  return (METADATA.test(content) || NUTRIENTS.test(content)) && !/[.!?]\s+\S/.test(content)
}

/** Its first word is a cooking verb. */
const isVerbLed = (text: string) =>
  COOKING_VERBS.has(/^[a-z]+/i.exec(text)?.[0].toLowerCase() ?? '') && !NAMES_A_FOOD.test(text)

const holdsVerb = (text: string) => (text.match(/[a-z]+/gi) ?? []).some((word) => COOKING_VERBS.has(word.toLowerCase()))

/** Opens with a cooking verb, also right after a number: "1 Preheat oven to 180C" and "1 Slice the
 * onion" do, "1 slice bread" and "1 drizzle honey" don't. */
function opensWithVerb(content: string): boolean {
  if (isVerbLed(content)) return true
  const afterNumber = /^[\d½¼¾⅓⅔⅛]\S*\s+(([a-z]+)(.*))/i.exec(content)
  if (!afterNumber || !isVerbLed(afterNumber[1])) return false
  const [, , word, rest] = afterNumber
  const measure = MEASURE_WORDS.has(word.toLowerCase()) || readUnit(word) !== undefined
  return !measure || AFTER_MEASURE.test(rest)
}

/** A word with its period, as "tsp." or "e.g.", in ABBREVIATIONS or read by parse.ts as a unit. */
function isAbbreviation(word: string): boolean {
  return ABBREVIATIONS.has(word.slice(0, -1).toLowerCase()) || readUnit(word) !== undefined
}

/** Ends or holds a sentence, as "Boil it." or "Boil it. Drain" do. "1 t. vanilla" and
 * "2 cups vegetables (carrots, peas, etc.)" do neither. */
function hasSentence(content: string): boolean {
  const text = content.replace(/\b(?:e\.g|i\.e|[a-z]+)\./gi, (word) => (isAbbreviation(word) ? word.replaceAll('.', '') : word))
  return /[.!?]["')\]]*$/.test(text) || /[.!?]\s+\S/.test(text)
}

/** Splits a method line after . ! or ?. After an abbreviation only a capital starts a new sentence:
 * "Add 1 tsp. vanilla and mix." is one, "Bake for 10 min. Cool it." two. */
function sentencesOf(line: string): string[] {
  const out: string[] = []
  let from = 0
  for (const gap of line.matchAll(/(?<=[.!?])\s+/g)) {
    const word = /\b(?:e\.g|i\.e|[a-z]+)\.$/i.exec(line.slice(0, gap.index))?.[0]
    if (word && isAbbreviation(word) && !/^\p{Lu}/u.test(line.slice(gap.index + gap[0].length))) continue
    out.push(line.slice(from, gap.index))
    from = gap.index + gap[0].length
  }
  return [...out, line.slice(from)]
}

/** parse.ts finds an amount or "to taste" and a short name. After a number marker the amount
 * comes first: "1. 2 eggs" is a row, "3. sea salt" is not. */
function isAmountRow(marker: string, content: string): boolean {
  if (/^\d/.test(marker) && !STARTS_WITH_AMOUNT.test(content)) return false
  const { amount, name, notes } = parseLine(content)
  return (amount !== undefined || notes.includes('to taste')) && name.split(' ').length <= 6
}

type Line = {
  /** The text without its list marker. */
  content: string
  /** Has a list marker or a "Step N" line above, so it never continues the line before it. */
  marked: boolean
  /** A "Step N" marker, an opening cooking verb, or a sentence. */
  instruction: boolean
  /** A "Step N" marker or an opening cooking verb: no line after it is a row. */
  startsMethod: boolean
  /** Names a time unit. Below a row or a heading it starts the method too; above them it is an
   * intro ("Quick 5-minute pancakes."). */
  timed: boolean
  /** Neither an instruction nor naming a time or degrees: under an Ingredients heading, a row. */
  mayBeRow: boolean
  /** Also reads as an amount row, so it is a row anywhere before the method starts. */
  row: boolean
}

function readLine(text: string, stepAbove: boolean): Line {
  const marker = MARKER.exec(text)?.[0] ?? ''
  const content = text.slice(marker.length)
  const stepOrVerb = stepAbove || /^step/i.test(marker) || opensWithVerb(content)
  const timed = TIME_WORD.test(content)
  const instruction = stepOrVerb || hasSentence(content)
  const mayBeRow = !instruction && !timed && !DEGREES.test(content)
  const row = mayBeRow && isAmountRow(marker, content)
  return { content, marked: stepAbove || marker !== '', instruction, startsMethod: stepOrVerb, timed, mayBeRow, row }
}

/** Rejoins wrapped lines: a line that starts in lowercase, has no list marker and isn't an
 * ingredient row continues the one before it, unless that one ended its sentence. A null is a
 * gap that nothing joins across. */
function unwrap(lines: (Line | null)[]): string[] {
  const out: string[] = []
  let open = false
  for (const line of lines) {
    if (line === null) {
      open = false
      continue
    }
    if (open && /^\p{Ll}/u.test(line.content) && !line.marked && !line.row) out[out.length - 1] += ` ${line.content}`
    else out.push(line.content)
    open = !/[.!?]["')\]]*$/.test(line.content)
  }
  return out
}

/** Where the title line is in the text, or -1. */
function titleIndex(lines: string[], title?: string): number {
  return title?.trim() ? lines.findIndex((l) => l && sameLine(l, title)) : -1
}

/** An ingredient row. A timed line is no amount row, but "1 cup oats, soaked overnight" is still one. */
function isIngredient({ content, row }: Line): boolean {
  return row || (STARTS_WITH_AMOUNT.test(content) && parseLine(content).unit !== '')
}

// After a first word, these make it an instruction: "Toast the bread", but "Toast with jam" is a name.
const AFTER_VERB = new Set('the a an it them your all until for to in into'.split(' '))

/** Opens with a cooking verb but reads like the name of a dish. */
function readsAsName({ content, marked }: Line): boolean {
  const words = content.split(/\s+/)
  return (
    !marked &&
    opensWithVerb(content) &&
    !hasSentence(content) &&
    !/\d/.test(content) &&
    !TIME_WORD.test(content) &&
    !DEGREES.test(content) &&
    words.length <= 6 &&
    !AFTER_VERB.has(words[1]?.toLowerCase() ?? '')
  )
}

/** Whether the next line that isn't blank or metadata starts a list of ingredients, or an Ingredients
 * heading comes after an intro with no cooking verb. */
function listFollows(lines: string[]): boolean {
  const headingAt = lines.findIndex((l) => isHeading(l) || holdsVerb(l) || isIngredient(readLine(l, false)))
  if (headingAt >= 0 && INGREDIENTS_HEADING.test(lines[headingAt])) return true
  const next = lines.find((l) => /[\p{L}\p{N}]/u.test(l) && !isMetadata(readLine(l, false).content))
  return next !== undefined && (INGREDIENTS_HEADING.test(next) || isIngredient(readLine(next, false)))
}

/** Where the recipe's title line is, or -1: the first line that isn't metadata and doesn't read as
 * an instruction. A heading, a step or an ingredient ends the search, so none below it is one. The
 * very first line may open with a cooking verb or a number, when it reads as a name and a list follows. */
function recipeTitleIndex(lines: string[]): number {
  let first = true
  // An intro line has been passed over.
  let passed = false
  for (const [i, text] of lines.entries()) {
    if (isHeading(text) || STEP_LABEL.test(text)) break
    // Blank lines and dividers.
    if (!/[\p{L}\p{N}]/u.test(text)) continue
    const line = readLine(text, false)
    if (isMetadata(line.content)) continue
    if (first && (readsAsName(line) || NAMES_A_DISH.test(text)) && listFollows(lines.slice(i + 1))) return i
    first = false
    // A number opens an ingredient or a step, unless it names a time: "30 minute chili".
    const numbered = [text, line.content].some((t) => STARTS_WITH_AMOUNT.test(t) && !NAMES_A_TIME.test(t))
    if (numbered || line.startsMethod || isIngredient(line)) break
    // Below an intro, a lowercase line is more likely an ingredient ("flour") than a title.
    const lowercase = /^[^\p{L}\p{N}]*\p{Ll}/u.test(line.content)
    if (!line.instruction && !DEGREES.test(line.content) && !(passed && lowercase)) return i
    passed = true
  }
  return -1
}

/** The recipe's title line with its emojis, or '' when it has none. */
export function recipeTitleLine(text: string): string {
  const at = recipeTitleIndex(linesOf(text))
  return at < 0 ? '' : titleText(text.trim().split('\n')[at])
}

/** The method lines in order, with null for a gap. With a method heading, the lines under every
 * method heading. Without one, every line that isn't an ingredient row, and none at all if no
 * line reads as an instruction. Metadata, "Step N" lines, Notes, Tips and Nutrition headings, and
 * a title line that isn't an instruction are left out. */
function methodLines(lines: string[], title?: string): ((Line & { at: number }) | null)[] {
  const titleAt = titleIndex(lines, title)
  const ownTitleAt = recipeTitleIndex(lines)
  // A title line that reads as an instruction is a step too, unless it is the name of the dish.
  const named = titleAt >= 0 && titleAt === ownTitleAt
  const headed = lines.some((l) => METHOD_HEADING.test(l))
  // Without one, steps below an Ingredients heading make the lines above it an intro, but for those
  // that hold a cooking verb.
  const listAt = headed ? -1 : lines.findIndex((l) => INGREDIENTS_HEADING.test(l))
  const below = lines.slice(listAt + 1).find((l) => NOTES_HEADING.test(l) || readLine(l, false).startsMethod)
  const introEnds = below === undefined || NOTES_HEADING.test(below) ? -1 : listAt
  // intro: before any heading, left out. ingredients: under an Ingredients heading. free: amount
  // rows are left out. method: every line counts. notes: under a Notes, Tips or Nutrition heading
  // that ended the method, left out until the next method or Ingredients heading.
  let section: 'intro' | 'ingredients' | 'free' | 'method' | 'notes' = headed ? 'intro' : 'free'
  let stepAbove = false
  let hasMethod = headed
  // A Method heading has been passed, so in a recipe in two parts a later opening verb is a step.
  let methodSeen = false
  // A row or a heading has been seen, so the intro is over.
  let pastIntro = false
  const out: ((Line & { at: number }) | null)[] = []
  for (const [i, text] of lines.entries()) {
    // Once the method has started, a Notes heading ends it. Before that only the heading line is
    // left out, so no method line can be lost to it.
    if (NOTES_HEADING.test(text)) {
      if (section === 'method') section = 'notes'
      continue
    }
    if (!text || METHOD_HEADING.test(text) || INGREDIENTS_HEADING.test(text)) {
      if (text) section = METHOD_HEADING.test(text) ? 'method' : 'ingredients'
      // Without a method heading, a blank line ends an Ingredients block.
      else if (!headed && section === 'ingredients') section = 'free'
      if (text) pastIntro = true
      if (METHOD_HEADING.test(text)) methodSeen = true
      out.push(null)
      continue
    }
    if (STEP_LABEL.test(text)) {
      stepAbove = true
      continue
    }
    const line = readLine(text, stepAbove)
    stepAbove = false
    const isTitle = i === titleAt
    if (isMetadata(line.content) || (isTitle && (named || !line.instruction))) continue
    if (i < introEnds && !holdsVerb(line.content)) continue
    // That block also ends at the first line that can't be a row. With a method heading it ends only
    // below one, at a line that opens the method and reads as a step: "Beat until smooth." or
    // "Toss the salad", but not "Roast peppers from a jar, 100g" ("How to make the frosting" is no heading).
    const readsAsStep = () => hasSentence(line.content) || AFTER_VERB.has(line.content.split(/\s+/)[1]?.toLowerCase() ?? '')
    if (section === 'ingredients' && !line.mayBeRow && (!headed || (methodSeen && line.startsMethod && readsAsStep()))) section = 'free'
    const kept = section === 'method' || (section === 'free' && !line.row)
    out.push(kept ? { ...line, at: i } : null)
    // Any instruction makes a method. Only an opening verb, "Step N" or a time word past the intro
    // starts it, so no later line is a row: an intro sentence ("An easy breakfast.", "Quick 5-minute
    // pancakes.") doesn't. Nor does a title, or the recipe's own under another one ("Toast with jam").
    if (kept && !isTitle && i !== ownTitleAt) {
      if (line.instruction) hasMethod = true
      if (section === 'free' && (line.startsMethod || (line.timed && pastIntro))) section = 'method'
    }
    if (line.row) pastIntro = true
  }
  return hasMethod ? out : []
}

/** Splits text over 200 characters at punctuation, else before "and" or "then". A piece with
 * neither stays long: text is never cut, and the step editor asks the sender to shorten it. */
function cap(text: string): string[] {
  if (text.length <= MAX_STEP_TEXT) return [text]
  const boundaries = [/(?<=[,;:])\s/g, /\s(?=(?:and|then)\s)/g].map((re) => [...text.matchAll(re)].map((m) => m.index))
  // The last boundary that fits, else the first one there is.
  const at = boundaries.map((found) => found.findLast((i) => i <= MAX_STEP_TEXT)).find((i) => i !== undefined)
    ?? boundaries.flat().sort((a, b) => a - b)[0]
  if (at === undefined) return [text]
  return [text.slice(0, at).replace(/[\s,;:]+$/, ''), ...cap(text.slice(at).trim())]
}

/** Joins the shortest neighbors until there are 8. A very long method can pass 200 characters
 * per step here; text is never dropped. */
function merge(parts: string[]): string[] {
  const out = [...parts]
  while (out.length > MAX_STEPS) {
    let best = 0
    for (let i = 1; i < out.length - 1; i++) {
      if (out[i].length + out[i + 1].length < out[best].length + out[best + 1].length) best = i
    }
    out.splice(best, 2, `${out[best]}; ${out[best + 1]}`)
  }
  return out
}

/** The ingredient lines of a paste: what parse.ts reads as one, without the recipe's title line,
 * the lines the steps use, metadata, Notes headings, "Step N" labels and nameless lines. When the title passed isn't
 * that line, it stays out only if it starts with a capital or a number, as a heading does. Above an Ingredients heading only an
 * ingredient row counts. With no heading, an instruction or sentence that doesn't start with a
 * number is an intro until the first ingredient row. */
export function ingredientLines(text: string, title?: string): ParsedLine[] {
  const lines = linesOf(text)
  const used = new Set(methodLines(lines, title).map((line) => line?.at))
  let titleAt = recipeTitleIndex(lines)
  // Under another title, a lowercase first line ("flour") is more likely an ingredient.
  if (titleAt >= 0 && titleAt !== titleIndex(lines, title) && !/^[^\p{L}\p{N}]*[\p{Lu}\p{Lt}\p{N}]/u.test(lines[titleAt])) titleAt = -1
  const headingAt = lines.findIndex((l) => INGREDIENTS_HEADING.test(l))
  // In a list under such a heading an amount may come last. The first step or another heading ends it.
  let inList = false
  const nutrientAt = new Set(lines.flatMap((l, i) => (NUTRIENTS.test(readLine(l, false).content) || CALORIES.test(readLine(l, false).content) ? [i] : [])))
  // Whether the next line that isn't blank, above or below, is a nutrient too.
  const nextToNutrient = (i: number, by: number): boolean => {
    for (let j = i + by; j >= 0 && j < lines.length; j += by) if (lines[j].trim()) return nutrientAt.has(j)
    return false
  }
  const lastListAt = lines.findLastIndex((l) => INGREDIENTS_HEADING.test(l))
  const rows = lines.map((l, i) => {
    // parse.ts stops at a method heading, but a recipe in two parts has another list below it.
    if (METHOD_HEADING.test(l) && i < lastListAt) return ''
    // Nor at a Notes heading above the list ("Macros per serving").
    if (NOTES_HEADING.test(l) && i < headingAt) return ''
    if (isHeading(l)) inList = INGREDIENTS_HEADING.test(l)
    else if (used.has(i) || STEP_LABEL.test(l)) inList = false
    if (!inList) return l
    const { content } = readLine(l, false)
    if (nutrientAt.has(i)) return NUTRIENT_ALONE.test(content) && !nextToNutrient(i, -1) && !nextToNutrient(i, 1) ? amountFirst(l) : l
    return isMetadata(content) ? l : amountFirst(l)
  })
  const recipe = parseRecipe(rows.join('\n'))
  // parse.ts takes a first line with no amount as its title. That can be an ingredient here.
  const parsedLines = recipe.title !== undefined && rows.includes(recipe.title) ? [parseLine(recipe.title), ...recipe.lines] : recipe.lines
  // The list starts at its heading or its first row. The first Notes heading below that ends it.
  const firstRow = parsedLines.find(({ raw }) => isIngredient(readLine(raw, false)))
  const listAt = rows.findIndex((l) => INGREDIENTS_HEADING.test(l) || l === firstRow?.raw)
  const notesAt = listAt < 0 ? -1 : rows.findIndex((l, i) => i > listAt && NOTES_HEADING.test(l))
  let from = 0
  let listed = false
  return parsedLines.filter((parsed) => {
    // parse.ts keeps the order of the text, so each line is found after the one before it.
    const at = rows.indexOf(parsed.raw, from)
    from = at + 1
    if (used.has(at) || at === titleAt || STEP_LABEL.test(parsed.raw) || namesAMethod(parsed.raw) || parsed.name === '') return false
    if (NOTES_HEADING.test(parsed.raw) || (notesAt >= 0 && at > notesAt)) return false
    const line = readLine(parsed.raw, false)
    if (isMetadata(line.content)) return false
    if (at < headingAt) return isIngredient(line)
    if (headingAt < 0 && !listed) {
      listed = isIngredient(line)
      return listed || !line.instruction || STARTS_WITH_AMOUNT.test(line.content)
    }
    return true
  })
}

export function breakDown(text: string, title?: string): DraftStep[] {
  // As in the prototype, the example has hand-written steps.
  if (text === EXAMPLE.text) return EXAMPLE.steps.map((s) => ({ ...s }))
  const whole = text.trim()
  if (!whole) return []

  const sentences = unwrap(methodLines(linesOf(text), title))
    .flatMap(sentencesOf)
    .map((s) => s.replace(/[.!\s]+$/, ''))

  // A piece with no letter or digit is left out, also one that cap leaves ("," before a long rest).
  const parts = merge(sentences.flatMap(cap).filter((s) => /[\p{L}\p{N}]/u.test(s)))
  if (parts.length === 0) parts.push(withoutEmojis(whole))
  return parts.map((p) => ({ text: p, action: actionFor(p) }))
}
