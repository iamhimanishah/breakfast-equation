import { moodFor, venn1, type RecipeResult } from '../../engine/index.ts'
import type { Mood } from '../mascot-moods'
import { MACRO_DECIMALS, formatNumber } from '../format.ts'

export const HEADLINE: Record<Mood, string> = { sleepy: 'Sleepy berry', okay: 'Okay berry', happy: 'Happy berry!', champion: 'Champion berry!' }

/** What the share card says. Every number is the results screen's own, per serving. */
export interface ShareCardData {
  title: string
  headline: string
  mood: Mood
  kcal: string
  protein: string
  fiber: string
  microHits: number
  /** "Includes an AI estimate" and "Incomplete: N lines left out", when they apply, in that order. */
  notices: string[]
  fileName: string
}

/**
 * The card's text. It takes only what it shows: the title, the results, and whether a counted
 * line is an AI estimate. So a change the card doesn't show (a slot) doesn't redraw it.
 */
export function shareCardData({ title, result, hasEstimate }: { title?: string; result: RecipeResult; hasEstimate: boolean }): ShareCardData {
  const per = result.perServing
  const v = venn1(per, result.hits)
  const mood = moodFor(v.lit)
  const notices: string[] = []
  if (hasEstimate) notices.push('Includes an AI estimate')
  // The same lines the results screen warns about: kept ticked, but they couldn't be counted.
  if (!result.complete) notices.push(`Incomplete: ${result.errors.length} ${result.errors.length === 1 ? 'line' : 'lines'} left out`)
  const slug = (title ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '')
  return {
    title: title?.trim() || 'My breakfast',
    headline: HEADLINE[mood],
    mood,
    kcal: formatNumber(per.kcal, MACRO_DECIMALS.kcal),
    protein: formatNumber(per.protein, MACRO_DECIMALS.protein),
    fiber: formatNumber(per.fiber, MACRO_DECIMALS.fiber),
    microHits: v.microHits,
    notices,
    fileName: slug ? `breakfast-equation-${slug}.png` : 'breakfast-equation.png',
  }
}

const sentence = (s: string) => (/[!.?]$/.test(s) ? s : `${s}.`)

/** The preview's alt text: the card read out in sentences. */
export function shareCardAlt(data: ShareCardData): string {
  const notices = data.notices.length > 0 ? ` ${data.notices.map(sentence).join(' ')}` : ''
  return (
    `Share card: ${sentence(data.headline)} ${sentence(data.title)} Per serving: ${data.kcal} kcal, ` +
    `${data.protein} g protein, ${data.fiber} g fiber, ${data.microHits} of 12 micronutrients at target.${notices}`
  )
}

/** User-perceived characters, so a flag or a joined emoji is never cut in half. */
function graphemes(s: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map((g) => g.segment)
  }
  return [...s]
}

/**
 * Wraps `text` into at most `maxLines` lines no wider than `maxWidth`. Lines break between words
 * and after a hyphen; a piece wider than a whole line breaks between characters. When the text
 * runs out of lines, the last line ends with "…".
 */
export function fitLines(text: string, measure: (s: string) => number, maxWidth: number, maxLines: number): string[] {
  // Each piece remembers what joins it to the one before: a space between words, nothing after a hyphen.
  const pieces = text
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((word) => word.split(/(?<=-)(?=.)/u).map((part, i) => ({ part, join: i === 0 ? ' ' : '' })))
  const out: string[] = []
  let line = ''
  let truncated = false
  outer: for (let i = 0; i < pieces.length; i++) {
    const { part, join } = pieces[i]
    const joined = line ? `${line}${join}${part}` : part
    if (measure(joined) <= maxWidth) {
      line = joined
      continue
    }
    if (line) {
      out.push(line)
      line = ''
      if (out.length === maxLines) {
        truncated = true
        break
      }
    }
    let piece = part
    while (measure(piece) > maxWidth) {
      const g = graphemes(piece)
      // The longest prefix that fits, at least one character. Widths only grow, so search by halves.
      let n = 1
      let hi = g.length - 1
      while (n < hi) {
        const mid = Math.ceil((n + hi) / 2)
        if (measure(g.slice(0, mid).join('')) <= maxWidth) n = mid
        else hi = mid - 1
      }
      out.push(g.slice(0, n).join(''))
      piece = g.slice(n).join('')
      if (out.length === maxLines) {
        // Out of lines: cut if anything is left, of this piece or after it.
        truncated = piece !== '' || i < pieces.length - 1
        break outer
      }
    }
    line = piece
  }
  if (line) out.push(line)
  if (!truncated) return out
  let last = graphemes(out[out.length - 1])
  while (last.length > 0 && measure(`${last.join('')}…`) > maxWidth) last = last.slice(0, -1)
  out[out.length - 1] = `${last.join('').trimEnd()}…`
  return out
}
