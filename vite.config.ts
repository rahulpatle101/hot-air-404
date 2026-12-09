import { copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Vercel serves dist/404.html with a real 404 status for any unmatched path. */
const notFoundPage = (): Plugin => ({
  name: 'not-found-page',
  apply: 'build',
  closeBundle() {
    const out = resolve(import.meta.dirname, 'dist')
    copyFileSync(resolve(out, 'index.html'), resolve(out, '404.html'))
  },
})

export default defineConfig({ plugins: [react(), notFoundPage()] })
