import { afterEach } from 'vitest'

// Vitest globals are off, so Testing Library cannot register its own cleanup. Node-environment
// test files have no document and skip the import.
afterEach(async () => {
  if (typeof document === 'undefined') return
  const { cleanup } = await import('@testing-library/react')
  cleanup()
})
