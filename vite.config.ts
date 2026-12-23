import react from '@vitejs/plugin-react'
import { copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

// GitHub Pages has no server routing: it serves 404.html for unknown paths, so a copy of
// index.html there lets deep links load the app.
function pagesDeepLinks(): Plugin {
  let outDir = ''
  return {
    name: 'pages-deep-links',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle(error) {
      // After a failed build there may be no index.html; don't hide the real error.
      if (!error) copyFileSync(resolve(outDir, 'index.html'), resolve(outDir, '404.html'))
    },
  }
}

// The site is served from https://iamhimanishah.github.io/breakfast-equation/
export default defineConfig({
  base: '/breakfast-equation/',
  plugins: [react(), pagesDeepLinks()],
  build: {
    // The USDA food data is one intentional ~3.4 MB chunk (about 0.5 MB gzipped), loaded on demand
    // by loadFoods(). The limit sits just above it, so any other chunk this big still warns.
    chunkSizeWarningLimit: 3600,
  },
})
