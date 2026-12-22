import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { env } from 'node:process'
import { buildPreviews } from './scripts/previews.mjs'
import { prerenderHome } from './scripts/prerender.mjs'

const buildSha = env.GITHUB_SHA || env.VERCEL_GIT_COMMIT_SHA || ''
let apiBase

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), {
    name: 'clothing-previews',
    async configResolved(config) {
      if (!config.isPreview) await buildPreviews(config.publicDir)
    },
  }, {
    name: 'public-home',
    configResolved(config) {
      apiBase = config.env.VITE_API_BASE_URL || ''
    },
    async writeBundle({ dir }) {
      await prerenderHome(dir, apiBase)
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url.split('?')[0] !== '/' && req.headers.accept?.includes('text/html')) {
          req.url = '/app.html'
        }
        next()
      })
    },
  }],
  define: {
    'import.meta.env.VITE_BUILD_SHA': JSON.stringify(buildSha),
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
})
