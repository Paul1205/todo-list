import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // GitHub Pages serves the app from /<repo>/; local dev and preview stay at /.
  base: process.env.BASE_PATH ?? '/',
  plugins: [
    react(),
    // Offline support: a service worker precaches the built app, so it opens without a network.
    // 'prompt' means a new version waits until the user chooses to reload (see update-toast.tsx),
    // instead of swapping code under an open page.
    VitePWA({
      registerType: 'prompt',
      // The app registers the worker itself, through useRegisterSW.
      injectRegister: false,
      // The glob in `workbox` already precaches every icon; listing them again would duplicate them.
      includeManifestIcons: false,
      manifest: {
        name: 'To-do list',
        short_name: 'To-do',
        description: 'A calm, simple to-do list that keeps your tasks in this browser.',
        // Relative, so they resolve under the GitHub Pages base path too.
        start_url: '.',
        scope: '.',
        display: 'standalone',
        theme_color: '#f5f4f0',
        background_color: '#f5f4f0',
        icons: [
          { src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Long-press the installed app's icon (src/launch.ts reads these addresses).
        shortcuts: [
          { name: 'New task', short_name: 'New', url: './?new', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Today', url: './?view=today', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Upcoming', url: './?view=upcoming', icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }] },
        ],
        // "Share → To-do" from other apps, where the browser supports it (Android, Chrome OS).
        share_target: {
          action: './',
          method: 'GET',
          params: { title: 'shared_title', text: 'shared_text', url: 'shared_url' },
        },
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Old precaches are removed once the new worker takes over.
        cleanupOutdatedCaches: true,
        // Shows push reminders (public/push-sw.js).
        importScripts: ['push-sw.js'],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: './src/setupTests.ts',
    // Playwright's end-to-end tests run separately, against a real browser.
    exclude: ['e2e/**', 'node_modules/**', 'supabase/functions/send-reminders/**'],
  },
});
