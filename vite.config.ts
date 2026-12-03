import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The site is served from https://iamhimanishah.github.io/breakfast-equation/
export default defineConfig({
  base: '/breakfast-equation/',
  plugins: [react()],
})
