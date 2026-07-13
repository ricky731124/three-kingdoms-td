import { defineConfig } from 'vite'

export default defineConfig({
  // Relative base so the built site works under any GitHub Pages sub-path
  // (https://<user>.github.io/<repo>/) without hard-coding the repo name.
  base: './',
  server: { port: 5188, strictPort: true, open: true },
  // assetsInlineLimit: 0 → never inline assets as base64 data: URIs. Phaser's SVG
  // loader chokes (atob "outside Latin1 range") on inlined SVGs that contain CJK
  // characters; emitting every asset as a real file avoids that path entirely.
  build: { target: 'es2020', assetsInlineLimit: 0 }
})
