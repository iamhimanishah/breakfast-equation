import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // test/d1.ts uses node:sqlite, which Node 22 still warns about as experimental.
    execArgv: ['--disable-warning=ExperimentalWarning'],
  },
})
