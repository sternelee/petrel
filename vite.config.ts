import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { petrelPluginsPlugin } from './scripts/vite-plugin-petrel-plugins.ts'

export default defineConfig({
  plugins: [tailwindcss(), cloudflare(), petrelPluginsPlugin()],
  build: {
    minify: true
  }
})
