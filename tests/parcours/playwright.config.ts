import { defineConfig } from '@playwright/test'
import { join, resolve } from 'node:path'
import { verifierBanc } from './garde.mjs'

const url = verifierBanc(process.env)
const moteur = process.env.GLEBA_PARCOURS_MOTEUR === 'webkit' ? 'webkit' : 'chromium'
const copie = process.env.GLEBA_PARCOURS_COPIE!
const cli = resolve(__dirname, '../../node_modules/next/dist/bin/next')

export default defineConfig({
  testDir: __dirname,
  testMatch: '*.spec.ts',
  testIgnore: '**/.banc-*/**',
  outputDir: join(copie, 'resultats'),
  reporter: [['list'], ['./verification.mjs', {
    dossier: process.env.GLEBA_PARCOURS_PREUVES, groupe: process.env.GLEBA_PARCOURS_GROUPE, moteur,
  }]],
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: url.origin,
    browserName: moteur,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    actionTimeout: 25_000,
    navigationTimeout: 75_000,
    serviceWorkers: 'block',
  },
  webServer: {
    cwd: copie,
    command: `node "${cli}" dev --turbopack --hostname 127.0.0.1 --port ${url.port}`,
    url: url.origin + '/api/auth/providers',
    env: { NODE_OPTIONS: `--max-old-space-size=1250 --require="${join(__dirname, 'meteo.cjs')}"`, NODE_ENV: 'development' },
    timeout: 120_000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 6000 },
  },
})
