import type { MicroKey } from './types.ts'

export interface Target {
  amount: number
  unit: string
  sourceUrl: string
}

const ODS = 'https://ods.od.nih.gov/factsheets/'

// 25% of the daily values for women 19 to 50, per the NIH ODS fact sheets.
// Magnesium: 77.5 mg is 25% of the 310 mg RDA for women 19 to 30 (Part 1 range 310 to 320 mg).
export const DEFAULT_TARGETS: Record<MicroKey, Target> = {
  iron: { amount: 4.5, unit: 'mg', sourceUrl: `${ODS}Iron-HealthProfessional/` },
  calcium: { amount: 250, unit: 'mg', sourceUrl: `${ODS}Calcium-HealthProfessional/` },
  magnesium: { amount: 77.5, unit: 'mg', sourceUrl: `${ODS}Magnesium-HealthProfessional/` },
  potassium: { amount: 650, unit: 'mg', sourceUrl: `${ODS}Potassium-HealthProfessional/` },
  vitaminD: { amount: 3.75, unit: 'mcg', sourceUrl: `${ODS}VitaminD-HealthProfessional/` },
  b12: { amount: 0.6, unit: 'mcg', sourceUrl: `${ODS}VitaminB12-HealthProfessional/` },
  vitaminA: { amount: 175, unit: 'mcg RAE', sourceUrl: `${ODS}VitaminA-HealthProfessional/` },
  vitaminC: { amount: 18.75, unit: 'mg', sourceUrl: `${ODS}VitaminC-HealthProfessional/` },
  vitaminE: { amount: 3.75, unit: 'mg', sourceUrl: `${ODS}VitaminE-HealthProfessional/` },
  omega3: { amount: 0.275, unit: 'g', sourceUrl: `${ODS}Omega3FattyAcids-Consumer/` },
  zinc: { amount: 2, unit: 'mg', sourceUrl: `${ODS}Zinc-HealthProfessional/` },
  selenium: { amount: 13.75, unit: 'mcg', sourceUrl: `${ODS}Selenium-HealthProfessional/` },
}

export interface MacroTarget {
  amount: number
  unit: string
  sourceUrl: string
  /** What the number is, for the screen. */
  basis: string
}

// Part 1 of the article: one breakfast is about a quarter of the day.
export const MACRO_TARGETS = {
  protein: {
    amount: 20,
    unit: 'g',
    sourceUrl: 'https://pubmed.ncbi.nlm.nih.gov/29497353/',
    basis: '0.4 g per kg per meal (Schoenfeld and Aragon, 2018): about 20 to 30 g; the low end is used',
  },
  fiber: {
    amount: 6,
    unit: 'g',
    sourceUrl: 'https://nap.edu/read/11537/chapter/11',
    basis: '25% of the 25 g fiber DRI for women (National Academies)',
  },
  kcal: {
    amount: 400,
    unit: 'kcal',
    sourceUrl: 'https://www.dietaryguidelines.gov/about-dietary-guidelines/previous-editions/2020-dietary-guidelines',
    basis:
      '25% of 1,600 kcal, the low end of the 1,600 to 2,400 kcal a day the Dietary Guidelines for Americans 2020-2025 (Appendix 2) estimate for adult women; a reference, not scored',
  },
} satisfies Record<'protein' | 'fiber' | 'kcal', MacroTarget>
