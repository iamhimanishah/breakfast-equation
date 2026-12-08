import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The site is served from https://iamhimanishah.github.io/breakfast-equation/
export default defineConfig({
  base: '/breakfast-equation/',
  plugins: [react()],
  build: {
    // The USDA food data is one intentional ~3.4 MB chunk (about 0.5 MB gzipped), loaded on demand
    // by loadFoods(). The limit sits just above it, so any other chunk this big still warns.
    chunkSizeWarningLimit: 3600,
  },
})
