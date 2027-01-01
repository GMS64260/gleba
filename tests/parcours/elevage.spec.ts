import type { Page } from '@playwright/test'
import { appuyer, bouton, chemin, expect, iso, ouvrir, preuve, requete, test } from './ferme'

const tournee = '/elevage/tournee'
const api = '/api/elevage/tournee'
const titre = 'Contrôler l’abreuvoir des brebis'
const fait = (page: Page) => bouton(page, /Fait : Contrôler l.abreuvoir des brebis/)
const enAttente = (page: Page) => page.getByText('1 à synchroniser', { exact: true })

async function creerTache(page: Page, quotidienDepuis?: string) {
  await appuyer(bouton(page, 'Nouvelle tâche'))
  const dialogue = page.getByRole('dialog')
  await dialogue.getByLabel('Titre').fill(titre)
  await dialogue.getByLabel('Description').fill('Observer le niveau et le flotteur')
  if (quotidienDepuis) {
    await dialogue.getByLabel('Première échéance').fill(quotidienDepuis + 'T09:00')
    await dialogue.getByLabel('Récurrence en jours').fill('1')
  }
  await preuve(page, 'abreuvoir')
  const reponse = await requete(page, 'POST', '/api/elevage/taches-terrain', 201, () =>
    appuyer(dialogue.getByRole('button', { name: 'Créer' })))
  const { data } = await reponse.json()
  expect(data).toMatchObject({ titre, actif: true, recurrenceJours: quotidienDepuis ? 1 : null })
  await expect(fait(page)).toBeVisible()
  return data.id as string
}

test('la tournée hors ligne résiste à une fermeture puis à la perte de la réponse', async ({ db, ferme, ecran }) => {
  const page = await ecran('telephone', { pwa: true })
  const contexte = page.context()
  const realisations = () => db.realisationTacheElevage.findMany({ where: { userId: ferme.userId } })
  await ouvrir(page, ferme, tournee)
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(/\/sw-elevage\.js$/)
  const tacheId = await creerTache(page)
  const ids: string[] = []
  contexte.on('request', r => {
    if (r.method() === 'POST' && chemin(r) === api) ids.push(r.postDataJSON().clientOperationId)
  })
  await test.step('Cocher sur place et fermer la page sans réseau', async () => {
    await contexte.setOffline(true)
    await expect(page.getByText('Hors ligne', { exact: true })).toBeVisible()
    await appuyer(fait(page))
    await expect(enAttente(page)).toBeVisible()
    await expect(fait(page)).toHaveCount(0)
    await preuve(page, 'hors-reseau')
    expect(ids).toEqual([])
    expect(await realisations()).toEqual([])
    await page.close()
  })

  await contexte.setOffline(false)
  const retour = await contexte.newPage()
  await test.step('Rouvrir sur le réseau et couper après écriture en base', async () => {
    let statut: number | undefined
    await retour.route('**/api/elevage/tournee', async route => {
      const reponse = await route.fetch({ maxRedirects: 0 })
      statut = reponse.status()
      // Maintenir la coupure jusqu'à la vérification de la file. Au montage
      // la session et la page peuvent toutes deux relancer la synchronisation.
      await contexte.setOffline(true)
      await route.abort('connectionreset')
    }, { times: 1 })
    await Promise.all([
      retour.waitForEvent('requestfailed', r => r.method() === 'POST' && chemin(r) === api),
      retour.goto(tournee, { waitUntil: 'domcontentloaded' }),
    ])
    expect(statut).toBe(200)
    await expect(retour.getByText('Hors ligne', { exact: true })).toBeVisible()
    expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/)
    expect(await realisations()).toMatchObject([{ tacheId, clientOperationId: ids[0] }])
    await expect(enAttente(retour)).toBeVisible()
    await expect(fait(retour)).toHaveCount(0)
  })

  await test.step('Reprendre au retour du réseau sans compter deux fois la tâche', async () => {
    const reponse = await requete(retour, 'POST', api, 200, () => contexte.setOffline(false))
    expect(await reponse.json()).toMatchObject({ duplicate: true, data: { tacheId, clientOperationId: ids[0] } })
    await expect(enAttente(retour)).toHaveCount(0)
    await expect(fait(retour)).toHaveCount(0)
    await expect(retour.getByText(/Aucune tâche à réaliser/)).toBeVisible()
    await preuve(retour, 'synchronisee')
    expect(ids.length).toBeGreaterThanOrEqual(2)
    expect(new Set(ids)).toEqual(new Set([ids[0]]))
    expect(await realisations()).toMatchObject([{ tacheId, clientOperationId: ids[0] }])
    expect(await db.tacheTerrainElevage.findUnique({ where: { id: tacheId } })).toMatchObject({ actif: false })
  })
})

test('prévenir si la tâche cochée hors réseau a été reportée depuis le bureau', async ({ db, ferme, ecran }) => {
  const page = await ecran('telephone', { pwa: true })
  await ouvrir(page, ferme, tournee)
  const id = await creerTache(page)
  await page.context().setOffline(true)
  await expect(page.getByText('Hors ligne', { exact: true })).toBeVisible()
  await appuyer(fait(page))
  await expect(enAttente(page)).toBeVisible()

  // La tournée ne propose pas encore de commande de report. Un second
  // navigateur authentifié déplace donc l’échéance par la véritable API.
  const bureau = await ecran('ordinateur')
  await ouvrir(bureau, ferme, tournee)
  await expect(fait(bureau)).toBeVisible()
  const demain = iso(ferme.jour, 1) + 'T09:00:00.000Z'
  const deplacement = await bureau.request.patch('/api/elevage/taches-terrain', {
    data: { id, titre, prochaineEcheance: demain, categorie: 'controle' },
  })
  expect(deplacement.status()).toBe(200)
  const reponse = await requete(page, 'POST', api, 409, () => page.context().setOffline(false))
  expect((await reponse.json()).code).toBe('ECHEANCE_DEPLACEE')
  await expect(page.getByText('Tâche non enregistrée', { exact: true }).first()).toBeVisible()
  await expect(page.getByText(/échéance a été déplacée/).first()).toBeVisible()
  await expect(enAttente(page)).toHaveCount(0)
  await expect(fait(page)).toBeVisible()
  await preuve(page, 'tache-reportee')
  expect(await db.tacheTerrainElevage.findUnique({ where: { id } })).toMatchObject({
    actif: true, prochaineEcheance: new Date(demain),
  })
  expect(await db.realisationTacheElevage.count({ where: { tacheId: id } })).toBe(0)
})

test('deux appareils cochent la même tâche quotidienne, une seule réalisation et une seule avance', async ({ db, ferme, ecran }) => {
  const page = await ecran('telephone', { pwa: true })
  await ouvrir(page, ferme, tournee)
  const id = await creerTache(page, ferme.jour)
  await page.context().setOffline(true)
  await expect(page.getByText('Hors ligne', { exact: true })).toBeVisible()
  await appuyer(fait(page))
  await expect(enAttente(page)).toBeVisible()

  const bureau = await ecran('ordinateur')
  await ouvrir(bureau, ferme, tournee)
  const retour = await requete(bureau, 'POST', api, 200, () => appuyer(fait(bureau)))
  const { data } = await retour.json()
  expect(data.tacheId).toBe(id)
  const relecture = await requete(page, 'POST', api, 409, () => page.context().setOffline(false))
  expect((await relecture.json()).code).toBe('STALE_OCCURRENCE')
  await expect(enAttente(page)).toHaveCount(0)
  await expect(fait(page)).toBeVisible()
  await expect(page.getByText('Tâche non enregistrée', { exact: true })).toHaveCount(0)
  const tache = await db.tacheTerrainElevage.findUniqueOrThrow({ where: { id } })
  expect(tache.actif).toBe(true)
  const heure = { timeZone: 'Europe/Paris' }
  expect(tache.prochaineEcheance.toLocaleDateString('en-CA', heure)).toBe(iso(ferme.jour, 1))
  expect(tache.prochaineEcheance.toLocaleTimeString('fr-FR', heure)).toBe('09:00:00')
  expect(await db.realisationTacheElevage.findMany({ where: { tacheId: id } })).toMatchObject([{ id: data.id }])
  await preuve(page, 'demain')
})
