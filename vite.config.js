import path from 'path';
import { fileURLToPath } from 'url';
import { readFileSync } from 'fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
const appVersion = pkg.version || '1.0.0';

const basePath = (process.env.BASE_PATH || '/').replace(/\/?$/, '/'); // e.g. /app/ for GitHub Pages

export default defineConfig(({ mode }) => ({
  root: __dirname,
  envDir: __dirname,
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'snapmap-icon.svg', 'snapmap-icon.png', 'snapmap-icon-192.png', 'snapmap-icon-512.png', 'snapmap-icon-maskable-512.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'SnapMap',
        short_name: 'SnapMap',
        description: 'Find and save photography & automotive spots. Map, favorites, best times.',
        theme_color: '#0f0e12',
        background_color: '#0f0e12',
        display: 'standalone',
        start_url: mode === 'android' ? './index.html' : basePath,
        scope: mode === 'android' ? './' : basePath,
        icons: [
          { src: `${basePath}favicon.svg`, type: 'image/svg+xml', sizes: 'any', purpose: 'any' },
          { src: `${basePath}snapmap-icon.svg`, type: 'image/svg+xml', sizes: 'any', purpose: 'any' },
          { src: `${basePath}snapmap-icon.svg`, type: 'image/svg+xml', sizes: 'any', purpose: 'maskable' },
          { src: `${basePath}snapmap-icon-192.png`, type: 'image/png', sizes: '192x192', purpose: 'any' },
          { src: `${basePath}snapmap-icon-512.png`, type: 'image/png', sizes: '512x512', purpose: 'any' },
          { src: `${basePath}snapmap-icon-maskable-512.png`, type: 'image/png', sizes: '512x512', purpose: 'maskable' },
        ],
      },
      workbox: {
        // In dev, dev-dist only has sw.js + workbox-*.js; include workbox so the glob matches and the warning goes away
        globPatterns: mode === 'development' ? ['**/workbox-*.js'] : ['**/*.{js,css,html,ico,svg,woff2}'],
        globIgnores: mode === 'development' ? ['**/node_modules/**/*'] : ['**/node_modules/**/*', 'sw.js', 'workbox-*.js'],
        navigateFallback: `${basePath}index.html`,
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/unpkg\.com\/leaflet.*/i,
            handler: 'CacheFirst',
            options: { cacheName: 'leaflet-cache', expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 30 } },
          },
          {
            urlPattern: /^https:\/\/[abc]\.tile\.openstreetmap\.org\/.*/i,
            handler: 'CacheFirst',
            options: { cacheName: 'osm-tiles', expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 } },
          },
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: 'CacheFirst',
            options: { cacheName: 'google-fonts', expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 } },
          },
          {
            urlPattern: /^https:\/\/api\.open-meteo\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'open-meteo', expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 } },
          },
          {
            // Supabase REST (spots, profiles, posts, …). The project URL comes
            // from VITE_SUPABASE_URL at runtime, so match any *.supabase.co
            // REST origin. NetworkFirst keeps data fresh when online and
            // serves the last good response when offline.
            urlPattern: /^https:\/\/[a-z0-9-]+\.supabase\.co\/rest\/v1\/.*/i,
            handler: 'NetworkFirst',
            options: { cacheName: 'supabase-api', expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 7 }, networkTimeoutSeconds: 5 },
          },
          {
            // Unsplash images used as default/seed spot photos.
            urlPattern: /^https:\/\/images\.unsplash\.com\/.*/i,
            handler: 'NetworkFirst',
            options: { cacheName: 'unsplash-images', expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 7 }, networkTimeoutSeconds: 5 },
          },
          {
            // Nominatim geocoding (address search). Results are stable, so
            // serve the cache while revalidating in the background.
            urlPattern: /^https:\/\/nominatim\.openstreetmap\.org\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'nominatim', expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 30 } },
          },
        ],
      },
      devOptions: { enabled: true },
    }),
  ],
  base: process.env.BASE_PATH || (mode === 'android' ? './' : '/'),
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
}));
