import type { Confidence, DraftLine, Food } from '../engine/index.ts'

export const SOURCE_LABELS: Record<Food['source'], string> = {
  sr_legacy: 'USDA SR Legacy',
  foundation: 'USDA Foundation',
  label: 'USDA Branded label',
  manual: 'Entered by you',
  estimate: 'AI estimate',
}

/** The USDA page a food's numbers come from, for sources that have one (not hand-entered values or AI estimates). */
export function sourceUrl(food: Pick<Food, 'fdcId' | 'source'>): string | undefined {
  return food.source === 'manual' || food.source === 'estimate' ? undefined : `https://fdc.nal.usda.gov/food-details/${food.fdcId}/nutrients`
}

const FLAGS: Record<Confidence, string> = { high: 'Matched', medium: 'Check this', low: 'Unsure', none: 'No match' }

/** The status shown for a line: a flag word and whether it needs a look. */
export function lineFlag(line: DraftLine, gramsError?: string): { text: string; needsLook: boolean } {
  if (!line.counted) return { text: 'Not counted', needsLook: false }
  if (line.amount === undefined) return { text: 'Needs an amount', needsLook: true }
  if (!line.food) return { text: FLAGS.none, needsLook: true }
  if (gramsError) return { text: gramsError.startsWith('Amount') ? 'Check the amount' : 'Needs a unit', needsLook: true }
  if (line.match.via === 'user') return { text: 'Your pick', needsLook: false }
  return { text: FLAGS[line.match.confidence], needsLook: line.match.confidence !== 'high' }
}

/** Ask AI shows on a line that needs a look, and on one left out only for having no amount. */
export function canAskAI(line: DraftLine, gramsError?: string): boolean {
  if (!line.counted) return line.why === 'No amount given'
  return lineFlag(line, gramsError).needsLook
}
