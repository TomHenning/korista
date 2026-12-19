import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import pkg from './package.json' with { type: 'json' }

// The deploy action runs these tests with the installation's settings in the environment.
// The tests describe Korista itself, so drop them: VITE_DEMO_PASSWORD would turn the login
// page into the demo login, for example.
for (const name of Object.keys(process.env)) {
  if (name.startsWith('VITE_')) delete process.env[name]
}

export default defineConfig({
  plugins: [react()],
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(pkg.version) },
  resolve: {
    alias: { 'virtual:pwa-register/react': new URL('./src/test/pwaRegister.ts', import.meta.url).pathname },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.ts', 'worker/test/**/*.test.ts', 'supabase/functions/**/*.test.ts'],
    // Each database test builds a fresh PGlite database from every migration, which takes
    // seconds, and longer on a busy machine; the default 5 s and 10 s limits fail them there.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // On Node 25+, Node defines its own empty localStorage global that hides jsdom's,
    // so we need to disable Node's experimental webstorage to use jsdom's implementation.
    execArgv: ['--no-experimental-webstorage'],
  },
})
