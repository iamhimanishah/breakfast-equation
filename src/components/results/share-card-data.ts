import { estimateLines, moodFor, venn1, type DraftLine, type RecipeResult } from '../../engine/index.ts'
import type { Mood } from '../mascot-moods'
import { formatNumber } from '../format.ts'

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
  /** "Includes an AI estimate" and "N lines left out", when they apply, in that order. */
  notices: string[]
  fileName: string
}

export function shareCardData({ title, result, lines }: { title?: string; result: RecipeResult; lines: DraftLine[] }): ShareCardData {
  const per = result.perServing
  const v = venn1(per, result.hits)
  const mood = moodFor(v.lit)
  const name = title?.trim() || 'My breakfast'
  const notices: string[] = []
  if (estimateLines(lines).length > 0) notices.push('Includes an AI estimate')
  // The same lines the results screen warns about: kept ticked, but they couldn't be counted.
  if (!result.complete) notices.push(`${result.errors.length} ${result.errors.length === 1 ? 'line' : 'lines'} left out`)
  const slug = (title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return {
    title: name,
    headline: HEADLINE[mood],
    mood,
    kcal: formatNumber(per.kcal, 0),
    protein: formatNumber(per.protein, 1),
    fiber: formatNumber(per.fiber, 1),
    microHits: v.microHits,
    notices,
    fileName: slug ? `breakfast-equation-${slug}.png` : 'breakfast-equation.png',
  }
}

/** Wraps `text` by words into at most `maxLines` lines no wider than `maxWidth`; a cut line ends with "…". */
export function fitLines(text: string, measure: (s: string) => number, maxWidth: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/)
  const out: string[] = []
  let line = ''
  let i = 0
  for (; i < words.length && out.length < maxLines; i++) {
    const next = line ? `${line} ${words[i]}` : words[i]
    if (measure(next) <= maxWidth) {
      line = next
    } else if (line) {
      out.push(line)
      line = ''
      i--
    } else {
      // One word wider than the line: it is cut below.
      line = words[i]
      i++
      break
    }
  }
  const cut = i < words.length || measure(line) > maxWidth
  if (line && out.length < maxLines) out.push(line)
  if (!cut) return out
  // Code points, so an emoji is never split in half.
  let last = [...out[out.length - 1]]
  while (last.length > 0 && measure(`${last.join('')}…`) > maxWidth) last = last.slice(0, -1)
  out[out.length - 1] = `${last.join('').trimEnd()}…`
  return out
}
