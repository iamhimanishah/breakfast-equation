import { MACRO_TARGETS } from './targets.ts'
import type { MicroKey, NutrientKey } from './types.ts'

/** Micronutrient hits needed to light the micros circle (two thirds of 12). */
export const MICROS_TO_LIGHT = 8

export interface Venn1 {
  protein: boolean
  fiber: boolean
  micros: boolean
  microHits: number
  lit: number
}

/** The macros, micros and fiber Venn, from per-serving values. */
export function venn1(perServing: { protein: number; fiber: number }, hits: Record<MicroKey, boolean>): Venn1 {
  const microHits = Object.values(hits).filter(Boolean).length
  const protein = perServing.protein >= MACRO_TARGETS.protein.amount
  const fiber = perServing.fiber >= MACRO_TARGETS.fiber.amount
  const micros = microHits >= MICROS_TO_LIGHT
  return { protein, fiber, micros, microHits, lit: Number(protein) + Number(fiber) + Number(micros) }
}

export type Mood = 'sleepy' | 'okay' | 'happy' | 'champion'

export const MOODS: Mood[] = ['sleepy', 'okay', 'happy', 'champion']

/** One mood step per lit circle. */
export function moodFor(lit: number): Mood {
  return MOODS[Math.max(0, Math.min(3, lit))]
}

/** Share of an ingredient's own energy a macro must supply, and the grams it must give, to feed that circle. */
const ENERGY_SHARE = 0.12
const MIN_GRAMS = 1

/** Which circles of the protein, carbs and fat Venn one ingredient feeds (per-serving nutrients). */
export function feeds(n: Partial<Record<NutrientKey, number>>): { protein: boolean; carbs: boolean; fat: boolean } {
  const protein = n.protein ?? 0
  const netCarbs = Math.max(0, (n.carbs ?? 0) - (n.fiber ?? 0))
  const fat = n.fat ?? 0
  const energy = { protein: protein * 4, carbs: netCarbs * 4, fat: fat * 9 }
  const total = energy.protein + energy.carbs + energy.fat
  const feedsOne = (kcal: number, grams: number) => total > 0 && kcal / total >= ENERGY_SHARE && grams >= MIN_GRAMS
  return {
    protein: feedsOne(energy.protein, protein),
    carbs: feedsOne(energy.carbs, netCarbs),
    fat: feedsOne(energy.fat, fat),
  }
}
