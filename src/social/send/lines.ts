// The lines of a pasted recipe as the rules read them. Captions, chat messages and notes put emojis,
// bold marks and hashtags around the words. Here those come off, a heading becomes one plain word, and
// what is said about the post itself goes. A line with none of that stays as it is.

import { parseLine } from '../../engine/parse'

export const METHOD_HEADING = /^(?:method|directions|instructions|steps|preparation)\s*:?$/i
export const INGREDIENTS_HEADING = /^ingredients\s*:?$/i
// Recipe cards put these after the method. parse.ts knows only "Notes", "Tips" and "Nutrition".
export const NOTES_HEADING =
  /^(?:(?:(?:recipe|cook['\u2019]?s|chef['\u2019]?s)\s+)?(?:notes?|tips?)|nutrition(?:al)?(?:\s+(?:facts|info|information))?|macros)\s*:?$/i
export const isHeading = (line: string) => [METHOD_HEADING, INGREDIENTS_HEADING, NOTES_HEADING].some((re) => re.test(line))

// Other words for the headings above.
const OTHER_HEADINGS: [RegExp, string][] = [
  [/^ingredients?(?:\s+list|\s+for\s[^:]{1,40})?$/i, 'Ingredients'],
  [
    // Not "Here's how" or "How to make it": captions use them as a lead-in above the list as often as a heading.
    /^(?:(?:cooking|preparation)\s+(?:method|directions|instructions|steps)|procedure)$/i,
    'Method',
  ],
  [/^(?:macros|nutrition)\s+per\s+serving$/i, 'Notes'],
]

// "What you need:". Below the method it may start a list of tools.
const NEEDED = /^(?:(?:here['\u2019]?s\s+)?what\s+)?you(?:['\u2019]?ll|\s+will)?\s+need$/i
// "Method for the syrup" names a part. It is never a heading and never a row.
const METHOD_FOR = /^(?:how\s+to\s+(?:make|cook|prepare)|(?:method|directions|instructions|steps|preparation)\s+for)\s[^:]{1,40}$/i

// An emoji with its skin tones and joiners, or a flag. ©, ® and ™ are text.
const EMOJI = String.raw`(?:(?![©®™])\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}])[\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}\uFE0E\uFE0F\u200D]*`
// Emojis with the space around them, and a sign that follows.
const EMOJIS = new RegExp(String.raw`[^\S\n]*(?:${EMOJI}[^\S\n]*)+([.,!?;:)]?)`, 'gu')
// Signs that open a line of a list, with or without a space after them. "~15 minutes" is about 15.
const LIST_SIGN = String.raw`(?:[-*•·\u2013\u2014▢☐□‣▸►◦○●■◆→➜➤✓✗»>+]|\[[ xX]?\]|~(?!\d))`
const LEAD = new RegExp(String.raw`^(?:(?:${LIST_SIGN}|${EMOJI})\s*)+(?=[\p{L}\p{N}.("'\u2018\u201C])`, 'u')
const SIGNS_FIRST = new RegExp(String.raw`^(?:${LIST_SIGN}\s*)+(?=\S)`, 'u')
// Those the rules know.
const PLAIN_LEAD = /^[-*•·\u2013\u2014]\s+$/
const LONE_SIGN = new RegExp(`^${LIST_SIGN}$`, 'u')
// Digits in boxes: "1️⃣".
const BOXED_NUMBER = /^(?:\d\uFE0F?\u20E3)+\s*/u
const NUMBERED = /^\d+[.)]\s/
// "𝗕𝗼𝗹𝗱" and "𝘪𝘵𝘢𝘭𝘪𝘤" letters, for apps that have no bold.
const FANCY_LETTERS = /[\u{1D400}-\u{1D7FF}]+/gu
// *bold*, **bold**, _italic_ and ~struck~, around whole words.
const MARKED = /(?<![\p{L}\p{N}])([*_~]{1,3})(?=\S)([^*_~]+?)(?<=\S)\1(?![\p{L}\p{N}])/gu
// "[10:32, 25/12/2026] Mum: ", which WhatsApp puts before each message when several are copied.
const MESSAGE_STAMP = /^\[[^\]]*\d[:.]\d\d[^\]]*\]\s*[^:]{1,60}:\s*/
const MARKDOWN_HEADING = /^#{1,6}\s+/
const END_TAGS = /(?:\s+#\p{L}[\p{L}\p{M}\p{N}_]*)+$/u
// What can't end a line: "Grill the", "Add".
const UNFINISHED = /(?:^|\s)(?:the|an?|some|your|of|with|and|or|in|into|on|to|for)$|^add$/i
const ONLY_TAGS = /^(?:[#@]\p{L}[\p{L}\p{M}\p{N}_.]*[\s,]*)+$/u
const NAME_SIGN = /(?<=^|[\s(])[@#](?=\p{L})/gu
// Whose recipe it is, and what the reader should do with the post. Not what to cook.
// A line opening with one of these is an instruction. Separate from the action keywords, which
// include food words. "meanwhile" is no verb, but it opens a method line all the same.
export const COOKING_VERBS = new Set(
  ('add assemble bake beat blend boil brush chill chop combine cook cool cover crack cut dice drain drizzle flip ' +
    'fold fry garnish grate grill halve heat knead layer leave let mash melt microwave mix peel place poach pour ' +
    'preheat put remove rest rinse roast roll scoop scramble season serve set simmer slice soak spoon spread ' +
    'sprinkle squeeze steam stir toast top toss transfer wash warm whisk ' +
    'bring discard divide dust fill finish grease line marinate meanwhile press reduce refrigerate return sear ' +
    'shake sift spray strain sweeten thicken turn wrap cream').split(' '),
)
// A sentence with a cooking verb is a step, whatever names it holds: "By now, stir in @amul butter."
const holdsVerb = (text: string) => (text.match(/[a-z]+/gi) ?? []).some((word) => COOKING_VERBS.has(word.toLowerCase()))

// The account comes soon after the word, with no comma or full stop between.
const CREDIT = /^(?:follow|tag|recipe|credits?|by|via|from|inspired|adapted|photo|video)\b[^@,.!?]{0,30}@\p{L}/iu
const ABOUT_THE_POST = new RegExp(
  [
    'save this(?: (?:post|recipe|reel|video|one))?(?=\\W*$| for later\\W*$| for (?:your next|when you)\\b)',
    'save (?:and|&) share\\b',
    'share (?:this|it) with (?:me|us|someone|anyone|everyone|(?:an?|your|the) (?:\\w+ )?(?:friends?|family|bestie|partner|mom|mum))\\b',
    'follow (?:me|us|for|along)\\b',
    'tag (?:a|me|us|your|someone)\\b',
    'let me know (?:if|how|what|in|below)\\b',
    'comment\\b(?!\\s*:| on\\b)',
    '(?:would|have) you (?:ever |already )?(?:try|tried|make|made|eat|eaten|cook|cooked)\\b[^,]*$',
    'link in (?:the |my |our )?(?:bio|comments?|profile|description|story|stories)\\b',
    'like (?:and|&|,) ?(?:share|save|follow|comment|subscribe)\\b',
    '(?:full )?recipe (?:below\\W*$|(?:in|on) (?:my|our|the) (?:bio|blog|comments?|caption|profile|site|website|page|stories)\\b)',
  ].map((talk) => `^${talk}`).join('|'),
  'i',
)

/** Text without its emojis, and with no gap where they were. */
export function withoutEmojis(text: string): string {
  return text.replace(EMOJIS, (_, sign: string, at: number) => sign || (at === 0 || text[at - 1] === '\n' ? '' : ' ')).trim()
}

/** The line without the hashtags at its end, but for a first one that finishes it: "200g #paneer". */
function withoutEndTags(line: string): string {
  const tags = END_TAGS.exec(line)
  if (!tags) return line
  const rest = line.slice(0, tags.index)
  const bare = withoutEmojis(rest)
  const needsMore = UNFINISHED.test(bare) || (/\d/.test(bare) && parseLine(bare).name === '')
  return needsMore ? `${rest} ${tags[0].trim().split(/\s+/)[0]}` : rest
}

/** The line in plain letters, without spacers, message stamps, hashtags and bold marks. */
const unmarked = (raw: string) =>
  withoutEndTags(
    raw
      .replace(FANCY_LETTERS, (letters) => letters.normalize('NFKC'))
      .replace(/[\u200B\u200E\u200F\u2060-\u2064\uFEFF]/g, '')
      .replaceAll('\u2800', ' ')
      .trim()
      .replace(MESSAGE_STAMP, ''),
  )
    .replace(MARKDOWN_HEADING, '')
    .replace(MARKED, '$2')

/** Whether the line names the method for a part ("Method for the syrup"). */
export const namesAMethod = (line: string) => METHOD_FOR.test(line.replace(/[^\p{L}\p{N}]+$/u, ''))

/** The line without the signs, emojis and "(note)" around its words. */
const bareOf = (line: string) =>
  line.replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s*\([^()]*\)[^\p{L}\p{N}]*$/u, '').replace(/[^\p{L}\p{N}]+$/u, '')

/** A heading that has something around it, or another word for one, as the plain word. */
function plainHeading(line: string, above: string[], rowAbove: boolean): string | undefined {
  // Too long for a heading.
  if (line.length > 150) return undefined
  const bare = bareOf(line)
  // A marked second list below the method ("Ingredients (frosting)") stays text, as "Ingredients for the frosting"
  // does. One marked only with emojis ("Ingredients 👇") reads as a bare second heading, as on main (HIM-231).
  if (isHeading(bare)) return INGREDIENTS_HEADING.test(bare) && above.includes('Method') ? undefined : bare
  const word = NEEDED.test(bare) ? 'Ingredients' : OTHER_HEADINGS.find(([re]) => re.test(bare))?.[1]
  // Another word for Ingredients opens only the first list, above the method. A recipe in two parts is
  // read as before: its second list ("Ingredients for the frosting") stays text, so no step below it is lost.
  // Below a row it would be a second list too ("Ingredients for the frosting:" after the cake's rows).
  if (word === 'Ingredients' && (above.includes('Ingredients') || above.includes('Method') || rowAbove)) return undefined
  return word
}

/** The line without its sentences on the post itself. A brand's "@" and a food's "#" only lose the sign. */
function withoutPostTalk(line: string): string {
  if (ONLY_TAGS.test(line)) return ''
  const sentences = line.split(/(?<=[.!?])\s+/)
  const kept = sentences.filter((sentence) => {
    const plain = sentence.replace(/^[^\p{L}\p{N}@]+/u, '')
    return !(CREDIT.test(plain) && !holdsVerb(plain)) && !ABOUT_THE_POST.test(plain)
  })
  if (kept.length === sentences.length) return line.replace(NAME_SIGN, '')
  // "3. Save this!" leaves only its number.
  return kept.some((sentence) => /\p{L}/u.test(sentence)) ? kept.join(' ').replace(NAME_SIGN, '') : ''
}

/** One line for each line of the paste, in the same places. */
export function linesOf(text: string): string[] {
  const above: string[] = []
  const plain = text.trim().split('\n').map(unmarked)
  // Whether a line opens with an amount, as a row does: "🥣 50g oats", not "1. Mix the oats", "1️⃣ Mix"
  // or "5 minutes to mix".
  const amountLed = (l: string) => {
    const bare = l.replace(/^[^\p{L}\p{N}]+/u, '')
    return /^[\d½¼¾⅓⅔⅛]/.test(bare) && !NUMBERED.test(bare) && !/^\d\uFE0F?\u20E3/.test(bare) && !/\b(?:secs?|seconds?|mins?|minutes?|hrs?|hours?)\b/i.test(bare)
  }
  return plain.map((_, i, all) => {
    const line = plain[i]
    if (LONE_SIGN.test(line)) return '-'
    const heading = isHeading(line) ? line : plainHeading(line, above, plain.slice(1, i).some(amountLed))
    if (heading) {
      above.push(METHOD_HEADING.test(heading) ? 'Method' : INGREDIENTS_HEADING.test(heading) ? 'Ingredients' : 'Notes')
      return heading
    }
    const said = withoutPostTalk(line)
    const lead = LEAD.exec(said)?.[0] ?? ''
    const rest = withoutEmojis(
      said.slice(lead.length).replace(BOXED_NUMBER, (keys) => `${keys.replace(/\D/g, '')}. `).replace(/\uFE0F?\u20E3/g, ''),
    ).replace(/^\.(?=\d)/, '0.')
    // An emoji in front of the first line belongs to the title. A sign alone on the line above belongs here.
    const listed = (i === 0 ? withoutEmojis(lead) : lead) !== '' || (i > 0 && LONE_SIGN.test(all[i - 1].trim()))
    if (!listed || !rest || NUMBERED.test(rest)) return rest
    return (PLAIN_LEAD.test(lead) ? lead : '- ') + rest
  })
}

/** The line as a title: with its emojis, without other marks. */
export const titleText = (raw: string) => unmarked(raw).replace(SIGNS_FIRST, '').replace(/\s*[-*_~\u2013\u2014]+$/, '')

const barely = (line: string) => linesOf(line)[0].replace(/^[-*•·\u2013\u2014]\s+/, '').toLowerCase()
/** Whether two lines say the same, whatever the marks around them. */
export const sameLine = (a: string, b: string) => barely(a) === barely(b)

const AMOUNT_LAST =
  /^((?:[-*•·\u2013\u2014]|\d+[.)])\s+)?(\p{L}[^\d½¼¾⅓⅔⅛]*?)\s*(?:[-\u2013\u2014:=]\s*|\s[x×]\s*|\s)(?=[\d½¼¾⅓⅔⅛])([^,(]+)(.*)$/u
// "80/20", "00" and "no 5" are names. With only a space before it, a number needs a unit or is a small count.
// "1.000 g" may be a thousand and "10/12 oz" a range, so neither gets an amount.
const NO_AMOUNT = /^0\d|^\d\d+\/\d+|\/\d\d(?!\d*\s*[a-z])|^\d{1,3}\.\d{3}(?!\d)/i
const NAMED_BY_NUMBER = /(?:^|\s)(?:no\.?|number|size|type|tipo)$/i
const SMALL_COUNT = /^(?:[1-9]|1\d|20)?\s*[½¼¾⅓⅔⅛]?$|^\d(?:\s+\d)?\/\d$|^\d+\s*[-\u2013]\s*\d+$/
const PREPARED = /^(?:[a-z]+ly\s+)?(?:[a-z]+ed|beaten|ripe)$/i

/** "Banana - 1" and "Oats: 30g" with the amount first, which is how the rules and parse.ts read a row. */
export function amountFirst(line: string): string {
  const [, mark = '', name, end, rest] = AMOUNT_LAST.exec(line) ?? []
  // "1,5 l" is no 1.
  if (!name || /^,\d/.test(rest)) return line
  // "1 chopped" in "Onion - 1 chopped" says how, after the name.
  const how = parseLine(end).name
  if (how && !PREPARED.test(how)) return line
  const amount = end.trim().slice(0, how ? -how.length : undefined).trim()
  if (NO_AMOUNT.test(amount) || NAMED_BY_NUMBER.test(name)) return line
  const signed = /^\s*(?:[-\u2013\u2014:=]|[x×]\s*\d)/.test(line.slice(mark.length + name.length))
  if (!signed && !parseLine(`${amount} x`).unit && !SMALL_COUNT.test(amount)) return line
  return `${mark}${amount} ${name}${how && `, ${how}`}${rest}`
}
