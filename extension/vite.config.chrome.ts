import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.chrome.json' with { type: 'json' }

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), crx({ manifest })],
  build: {
    outDir: 'dist-chrome',
    modulePreload: false,
    // Not referenced by the manifest, so it has to be listed here
    rollupOptions: { input: { explain: 'explain.html' } },
  },
})
