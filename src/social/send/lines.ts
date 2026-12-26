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
  [/^(?:ingredients?(?:\s+list|\s+for\s.{1,40})?|(?:(?:here['\u2019]?s\s+)?what\s+)?you(?:['\u2019]?ll|\s+will)?\s+need)$/i, 'Ingredients'],
  [
    /^(?:(?:cooking|preparation)\s+(?:method|directions|instructions|steps)|procedure|here['\u2019]?s\s+how|(?:here['\u2019]?s\s+)?how\s+to(?:\s+(?:make|cook|prepare)(?:\s+(?:it|this|them))?)?)$/i,
    'Method',
  ],
  [/^(?:macros|nutrition)\s+per\s+serving$/i, 'Notes'],
]

// An emoji with its skin tones and joiners, or a flag. ©, ® and ™ are text.
const EMOJI = String.raw`(?:(?![©®™])\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}])[\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}\uFE0E\uFE0F\u200D]*`
// Emojis with the space around them, and a sign that follows.
const EMOJIS = new RegExp(String.raw`[^\S\n]*(?:${EMOJI}[^\S\n]*)+([.,!?;:)]?)`, 'gu')
// Signs that open a line of a list, with or without a space after them. "~15 minutes" is about 15.
const LIST_SIGN = String.raw`(?:[-*•·\u2013\u2014▢☐□‣▸►◦○●■◆→➜➤✓✗»>+]|~(?!\d))`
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
const MESSAGE_STAMP = /^\[[^\]]*\d:\d\d[^\]]*\]\s*[^:]{1,60}:\s*/
const MARKDOWN_HEADING = /^#{1,6}\s+/
const END_TAGS = /(?:\s+#\p{L}[\p{L}\p{M}\p{N}_]*)+$/u
const ONLY_TAGS = /^(?:[#@]\p{L}[\p{L}\p{M}\p{N}_.]*[\s,]*)+$/u
const ACCOUNT_SIGN = /(?<=^|[\s(])@(?=\p{L})/gu
// Whose recipe it is, and what the reader should do with the post. Not what to cook.
const CREDIT = /^(?:follow|tag|recipe|credits?|by|via|from|inspired|adapted|photo|video)\b.*@\p{L}/iu
const ABOUT_THE_POST =
  /^(?:save this\b(?! for the\b)|save (?:and|&) share\b|share (?:this|it) with\b|follow (?:me|us|for|along)\b|tag (?:a|me|us|your|someone)\b|let me know\b|comment\b|(?:would|have) you\b|link in\b|like (?:and|&) |(?:full )?recipe (?:below|in|on)\b)/i

/** Text without its emojis, and with no gap where they were. */
export function withoutEmojis(text: string): string {
  return text.replace(EMOJIS, (_, sign: string, at: number) => sign || (at === 0 || text[at - 1] === '\n' ? '' : ' ')).trim()
}

/** The line in plain letters, without spacers, message stamps, hashtags and bold marks. */
const unmarked = (raw: string) =>
  raw
    .replace(FANCY_LETTERS, (letters) => letters.normalize('NFKC'))
    .replace(/[\u200B\u2060-\u2064\uFEFF]/g, '')
    .replaceAll('\u2800', ' ')
    .trim()
    .replace(MESSAGE_STAMP, '')
    .replace(END_TAGS, '')
    .replace(MARKDOWN_HEADING, '')
    .replace(MARKED, '$2')

/** A heading that has something around it, or another word for one, as the plain word. */
function plainHeading(line: string): string | undefined {
  const bare = line.replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s*\([^()]*\)[^\p{L}\p{N}]*$/u, '').replace(/[^\p{L}\p{N}]+$/u, '')
  return isHeading(bare) ? bare : OTHER_HEADINGS.find(([re]) => re.test(bare))?.[1]
}

/** The line without its sentences on the post itself. A brand among the ingredients only loses its "@". */
function withoutPostTalk(line: string): string {
  if (ONLY_TAGS.test(line)) return ''
  const sentences = line.split(/(?<=[.!?])\s+/)
  const kept = sentences.filter((sentence) => {
    const plain = sentence.replace(/^[^\p{L}\p{N}@]+/u, '')
    return !CREDIT.test(plain) && !ABOUT_THE_POST.test(plain)
  })
  return (kept.length < sentences.length ? kept.join(' ') : line).replace(ACCOUNT_SIGN, '')
}

/** One line for each line of the paste, in the same places. */
export function linesOf(text: string): string[] {
  return text.trim().split('\n').map((raw, i, all) => {
    const line = unmarked(raw)
    if (LONE_SIGN.test(line)) return '-'
    const heading = isHeading(line) ? line : plainHeading(line)
    if (heading) return heading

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
const PREPARED = /^(?:[a-z]+ly\s+)?(?:[a-z]+ed|beaten|ripe)$/i

/** "Banana - 1" and "Oats: 30g" with the amount first, which is how the rules and parse.ts read a row. */
export function amountFirst(line: string): string {
  const [, mark = '', name, end, rest] = AMOUNT_LAST.exec(line) ?? []
  if (!name) return line
  // "1 chopped" in "Onion - 1 chopped" says how, after the name.
  const how = parseLine(end).name
  if (how && !PREPARED.test(how)) return line
  const amount = end.trim().slice(0, how ? -how.length : undefined).trim()
  return `${mark}${amount} ${name}${how && `, ${how}`}${rest}`
}
