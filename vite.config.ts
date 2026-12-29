import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Tells the browser about the globe code in the page itself, instead of only once the app runs. */
const preloadGlobe: Plugin = {
  name: 'preload-globe',
  transformIndexHtml: {
    order: 'post',
    handler: (_, { bundle }) => Object.values(bundle ?? {})
      .filter((file) => file.type === 'chunk' && file.name === 'Globe')
      .map((file) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `./${file.fileName}` }, injectTo: 'head' })),
  },
}

export default defineConfig({
  // Relative paths, so the build works under any GitHub Pages sub-path.
  base: './',
  plugins: [react(), preloadGlobe],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500 },
})
