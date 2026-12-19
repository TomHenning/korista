import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import pkg from './package.json' with { type: 'json' }
import { parseLanguage } from './src/i18n/language.ts'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')

  const choirName = env.VITE_CHOIR_NAME?.trim() || 'Koret'
  const choirShortName = env.VITE_CHOIR_SHORT_NAME?.trim() || choirName
  // The language before the app has started (search results, the installed app's manifest);
  // the app itself then follows the browser (src/i18n/language.ts).
  const defaultLanguage = parseLanguage(env.VITE_DEFAULT_LANGUAGE) ?? 'en'
  const description =
    defaultLanguage === 'nb'
      ? 'Korets app: kalender, repertoar, noter, meldinger og avstemninger for __CHOIR_NAME__.'
      : 'The choir app: calendar, repertoire, sheet music, messages and polls for __CHOIR_NAME__.'
  // index.html gets the name inside text and attribute values, so escape it for HTML.
  const choirNameHtml = choirName
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

  // Browser UI colour (address bar, PWA splash); only #rrggbb is accepted.
  const brand = env.VITE_BRAND_COLOR?.trim() ?? ''
  const themeColor = /^#[0-9a-fA-F]{6}$/.test(brand) ? brand.toLowerCase() : '#5e6ad2'

  let filesOrigin = ''
  let supabaseOrigin = ''
  try {
    filesOrigin = new URL(env.VITE_FILES_API_URL).origin
  } catch {
    // VITE_FILES_API_URL not set or invalid
  }
  try {
    supabaseOrigin = new URL(env.VITE_SUPABASE_URL).origin
  } catch {
    // VITE_SUPABASE_URL not set or invalid
  }

  return {
    define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(pkg.version) },
    plugins: [
      react(),
      {
        name: 'choir-name-html',
        transformIndexHtml(html: string) {
          return html
            .replace(/__LANG__/g, defaultLanguage)
            .replace(/__DESCRIPTION__/g, description)
            .replace(/__CHOIR_NAME__/g, () => choirNameHtml)
            .replace(/__THEME_COLOR__/g, () => themeColor)
        }
      },
      VitePWA({
        // The app asks before switching to a new version (UpdateNotice)
        registerType: 'prompt',
        includeAssets: ['favicon-48.png', 'apple-touch-icon.png', 'logo.png', 'logo-dark.png', 'mark.png', 'mark-dark.png'],
        manifest: {
          name: choirName,
          short_name: choirShortName,
          lang: defaultLanguage,
          start_url: '/',
          display: 'standalone',
          background_color: '#fbfbfa',
          theme_color: themeColor,
          icons: [
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
          ]
        },
        workbox: {
          navigateFallback: 'index.html',
          importScripts: ['push-sw.js'],
          runtimeCaching: [
            {
              urlPattern: ({ url, request }: { url: URL; request: Request }) =>
                request.method === 'GET' &&
                filesOrigin !== '' &&
                url.origin === filesOrigin &&
                url.pathname.startsWith('/files/'),
              handler: 'CacheFirst',
              options: {
                cacheName: 'files',
                expiration: { maxEntries: 40, maxAgeSeconds: 30 * 24 * 60 * 60 },
                cacheableResponse: { statuses: [0, 200] },
                plugins: [
                  {
                    // Signed links change every time; keep only the file version (v) in the key
                    cacheKeyWillBeUsed: async ({ request }: { request: Request }) => {
                      const u = new URL(request.url)
                      const v = u.searchParams.get('v')
                      u.search = v ? `?v=${v}` : ''
                      return u.href
                    }
                  }
                ]
              }
            },
            {
              urlPattern: ({ url, request }: { url: URL; request: Request }) =>
                request.method === 'GET' &&
                supabaseOrigin !== '' &&
                url.origin === supabaseOrigin &&
                url.pathname.startsWith('/rest/v1/'),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'api',
                networkTimeoutSeconds: 3,
                expiration: { maxEntries: 200, maxAgeSeconds: 7 * 24 * 60 * 60 },
                cacheableResponse: { statuses: [0, 200] }
              }
            }
          ]
        }
      })
    ]
  }
})
