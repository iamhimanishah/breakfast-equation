import type { Food } from '../engine/index.ts'

/**
 * Wraps a download so it runs once. If it fails, the next call runs it again.
 * For a dynamic import, that retry can still fail: some browsers (older Chrome
 * and Firefox, current Safari) remember a failed module import and reject again
 * without refetching. So callers should offer a page reload as well as a retry.
 */
export function createFoodLoader(load: () => Promise<Food[]>): () => Promise<Food[]> {
  let pending: Promise<Food[]> | undefined
  return () => {
    pending ??= load().catch((error: unknown) => {
      pending = undefined
      throw error
    })
    return pending
  }
}

/**
 * The USDA foods followed by the label foods. foods.json is about 0.5 MB gzipped, so it
 * is imported dynamically: the build puts it in its own file, downloaded on first call.
 * Never import foods.json statically; a test guards this.
 */
export const loadFoods = createFoodLoader(async () => {
  const [usda, label] = await Promise.all([import('./foods.json'), import('./label-foods.json')])
  return [...(usda.default as Food[]), ...(label.default as Food[])]
})
