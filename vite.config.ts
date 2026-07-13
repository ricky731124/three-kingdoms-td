import { defineConfig } from 'vite'

export default defineConfig({
  // Relative base so the built site works under any GitHub Pages sub-path
  // (https://<user>.github.io/<repo>/) without hard-coding the repo name.
  base: './',
  server: { port: 5188, strictPort: true, open: true },
  build: { target: 'es2020' }
})
