import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test as base, devices, expect, type BrowserContext, type Locator, type Page, type Response } from '@playwright/test'
import { PrismaClient } from '@prisma/client'
import { creerFerme, type Ferme } from './donnees'
import { verifierBanc } from './garde.mjs'

type Format = 'ordinateur' | 'telephone'
type Fixtures = {
  db: PrismaClient
  ferme: Ferme
  ecran: (format: Format, options?: { pwa: boolean }) => Promise<Page>
}

export { expect }
export { date, iso, radisPrets, type Ferme } from './donnees'
export const chemin = (r: { url(): string }) => new URL(r.url()).pathname
export const bouton = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })

export async function appuyer(cible: Locator) {
  await cible.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
  if (await cible.page().evaluate(() => navigator.maxTouchPoints > 0)) await cible.tap()
  else await cible.click()
}

const refusAttendus = new WeakSet<Response>()

/** Attendre le vrai retour HTTP et vérifier explicitement les refus attendus. */
export async function requete(page: Page, methode: string, route: string, statut: number, action: () => Promise<unknown>) {
  const [reponse] = await Promise.all([
    page.waitForResponse(r => r.request().method() === methode && chemin(r) === route),
    action(),
  ])
  expect(reponse.status(), methode + ' ' + route).toBe(statut)
  if (statut >= 400) refusAttendus.add(reponse)
  return reponse
}

export async function ouvrir(page: Page, ferme: Ferme, destination: string) {
  await page.goto('/login?callbackUrl=' + encodeURIComponent(destination), { waitUntil: 'domcontentloaded' })
  const refuser = bouton(page, 'Tout refuser')
  await appuyer(refuser)
  await expect(refuser).toBeHidden()
  await page.locator('#email').fill(ferme.email)
  await page.locator('#password').fill(ferme.mot)
  await appuyer(bouton(page, 'Se connecter'))
  await page.waitForURL(u => u.pathname === destination.split('?')[0], { waitUntil: 'domcontentloaded' })
  if (await refuser.isVisible()) await appuyer(refuser)
}

export async function garderDocument(nom: string, contenu: Buffer) {
  if (!process.env.GLEBA_PARCOURS_PREUVES) return
  if (!/^[a-z0-9-]+\.(txt|pdf|png)$/.test(nom)) throw new Error('Nom de preuve inattendu')
  const fichier = join(process.env.GLEBA_PARCOURS_PREUVES, test.info().testId + '-' + nom)
  await writeFile(fichier, contenu, { mode: 0o600, flag: 'wx' })
}

export async function preuve(page: Page, etape: string) {
  if (!process.env.GLEBA_PARCOURS_PREUVES || chemin(page) === '/login') return
  const capture = await page.screenshot({ animations: 'disabled', scale: 'css', timeout: 8000 })
  await garderDocument(etape + '.png', capture)
}

export const test = base.extend<Fixtures>({
  db: async ({}, fournir) => {
    verifierBanc(process.env)
    const db = new PrismaClient()
    try { await fournir(db) } finally { await db.$disconnect() }
  },

  ferme: async ({ db }, fournir) => {
    await fournir(await creerFerme(db))
  },

  ecran: async ({ browser, baseURL }, fournir, info) => {
    const ouverts: BrowserContext[] = []
    const erreurs: string[] = []
    const refus: Response[] = []
    await fournir(async (format, options) => {
      const modele = browser.browserType().name() === 'webkit' ? 'iPhone 13' : 'Pixel 7'
      const contexte = await browser.newContext({
        ...(format === 'telephone' ? devices[modele] : { viewport: { width: 1440, height: 900 } }),
        baseURL, locale: 'fr-FR', timezoneId: 'Europe/Paris', serviceWorkers: options?.pwa ? 'allow' : 'block', acceptDownloads: true,
      })
      ouverts.push(contexte)
      contexte.setDefaultTimeout(25_000)
      contexte.setDefaultNavigationTimeout(75_000)
      await contexte.route('**/*', route =>
        new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort('blockedbyclient'))
      contexte.on('weberror', err => erreurs.push(err.error().message))
      contexte.on('console', message => {
        if (message.type() === 'error' && /hydration|cannot (be a descendant of|contain a nested)/i.test(message.text())) {
          erreurs.push(message.text().slice(0, 180))
        }
      })
      contexte.on('response', r => {
        if (r.status() >= 400 && new URL(r.url()).origin === baseURL) refus.push(r)
      })
      return contexte.newPage()
    })
    for (const [i, contexte] of ouverts.entries()) {
      if (info.status !== info.expectedStatus) {
        const page = contexte.pages()[0]
        if (page) await preuve(page, 'incident-' + i).catch(() => undefined)
      }
      await contexte.close()
    }
    const inattendus = refus.filter(r => !refusAttendus.has(r)).map(r => [r.request().method(), chemin(r), r.status()])
    expect({ erreurs, inattendus }).toEqual({ erreurs: [], inattendus: [] })
  },
})
