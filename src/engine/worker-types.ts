import type { Food } from './types.ts'

/** What the Worker's /parse returns for one line: never a nutrition number. */
export interface ParseReply {
  amount: number | null
  unit: string
  food: string
  notes: string[]
  assumptions: string[]
}

/** USDA Branded search results, mapped to foods. */
export interface BrandedReply {
  foods: Food[]
}

/** An AI estimate for a product USDA doesn't have, always source "estimate", with the AI's guesses. */
export interface EstimateReply {
  food: Food
  assumptions: string[]
}

export type WorkerErrorBody = {
  error: 'busy' | 'paused' | 'bad_request' | 'forbidden' | 'upstream' | 'unreadable'
  message: string
  until?: string
}
