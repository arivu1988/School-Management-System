import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const proxyTarget = env.VITE_API_PROXY_TARGET || (mode === 'production' ? 'https://school-management-two-chi.vercel.app' : 'http://127.0.0.1:5001')

  return {
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        disable: Boolean(process.env.VITE_DISABLE_PWA),
        devOptions: { enabled: false },
        manifest: {
          name: 'Smart School ERP',
          short_name: 'SchoolApp',
          description: 'AI-Powered Smart School Management',
          theme_color: '#0f172a',
          background_color: '#f8fafc',
          display: 'standalone',
          icons: [
            {
              src: '/icon-192x192.svg',
              sizes: '192x192',
              type: 'image/svg+xml'
            },
            {
              src: '/icon-512x512.svg',
              sizes: '512x512',
              type: 'image/svg+xml'
            }
          ]
        }
      })
    ],
    resolve: {
      dedupe: ['react', 'react-dom', 'react-router', 'react-router-dom'],
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-router', 'react-router-dom'],
    },
    server: {
      port: 3000,
      open: true,
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
          secure: false,
          cookieDomainRewrite: '',
        },
      },
    },
  }
})
