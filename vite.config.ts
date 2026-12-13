import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
const apiPort = Number(process.env.API_PORT) || 3001;

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'favicon.ico',
        'icon.svg',
        'assets/habino-logo.png',
        'assets/habino-logo-192.png',
        'assets/habino-logo-256.png',
        'assets/habino-logo-512.png',
        'assets/habino-logo-maskable-512.png',
        'assets/habino-apple-touch-icon.png'
      ],
      workbox: {
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        globIgnores: ['**/server.cjs'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024
      },
      manifest: {
        name: 'هابینو حسابداری',
        short_name: 'هابینو',
        description: 'سیستم‌عامل جامع کسب‌وکار همه‌کاره و آچارفرانسه هابینو برای تمامی اصناف',
        theme_color: '#0f172a',
        background_color: '#0f172a',
        display: 'standalone',
        dir: 'rtl',
        lang: 'fa',
        icons: [
          {
            src: '/assets/habino-logo-192.png?v=3',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/assets/habino-logo-256.png?v=3',
            sizes: '256x256',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/assets/habino-logo-512.png?v=3',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/assets/habino-logo-maskable-512.png?v=3',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          },
          {
            src: '/assets/habino-logo.png?v=3',
            sizes: '1024x1024',
            type: 'image/png',
            purpose: 'any'
          }
        ]
      }
    })
  ],
  server: {
    port: 3000,
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true
      },
      '/signatures': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true
      }
    }
  }
});