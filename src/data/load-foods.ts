import type { Food } from '../engine/index.ts'

/**
 * Wraps a download so it runs once. If it fails, the next call runs it again.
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
 *
 * After a failed call, the next call imports again, but the browser may not download
 * again: before whatwg/html#10327, browsers cached failed module imports (Chrome
 * before 156, Firefox before 155, Safari until it ships its fix). So on failure,
 * offer a page reload as well as a retry.
 */
export const loadFoods = createFoodLoader(async () => {
  const [usda, label] = await Promise.all([import('./foods.json'), import('./label-foods.json')])
  return [...(usda.default as Food[]), ...(label.default as Food[])]
})
