/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'vercel-web-analytics',
      apply: 'build',
      transformIndexHtml() {
        const env = loadEnv(mode, '.', ['VERCEL_ENV', 'VERCEL_OBSERVABILITY_CLIENT_CONFIG'])
        if (env.VERCEL_ENV !== 'production') return

        const { analytics } = JSON.parse(env.VERCEL_OBSERVABILITY_CLIENT_CONFIG || '{}') as {
          analytics?: { scriptSrc?: string; viewEndpoint?: string }
        }
        return [{
          tag: 'script',
          attrs: {
            defer: true,
            src: analytics?.scriptSrc ?? '/_vercel/insights/script.js',
            ...(analytics?.viewEndpoint && { 'data-view-endpoint': analytics.viewEndpoint }),
          },
          injectTo: 'head-prepend',
        }]
      },
    },
  ],
  build: {
    rollupOptions: {
      output: {
        // Long-lived vendor chunks: they change far less often than the game code.
        manualChunks(id: string): string | undefined {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('@supabase')) return 'vendor-supabase'
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) return 'vendor-react'
          return undefined
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
}))
