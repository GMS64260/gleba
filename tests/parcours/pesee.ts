import type { Page } from '@playwright/test'
import type { PrismaClient } from '@prisma/client'
import { appuyer, bouton, chemin, expect, preuve, requete, type Ferme } from './ferme'

export const saisie = '/maraichage/recoltes/saisie'
export const routeRecolte = '/api/recoltes'
export const quantite = (page: Page) => page.locator('#saisie-recolte-quantite')
export const peser = (page: Page) => appuyer(bouton(page, 'Enregistrer la récolte'))
export const confirmer = (page: Page) => requete(page, 'POST', routeRecolte, 201, () => peser(page))

export async function remplir(page: Page, id: number, kilos: string) {
  await page.locator('#saisie-recolte-culture').selectOption(String(id))
  await quantite(page).fill(kilos)
  await quantite(page).blur()
}

export const lots = (db: PrismaClient, ferme: Ferme) => db.recolte.findMany({
  where: { userId: ferme.userId },
  orderBy: { id: 'asc' },
  select: { id: true, cultureId: true, quantite: true, unite: true, statut: true, prixTotal: true },
})

export const cumul = (page: Page, kilos: string) =>
  expect(page.getByText(/^Déjà récolté/)).toHaveText('Déjà récolté : ' + kilos + ' kg')

export async function perdreReponse(page: Page) {
  const cles: string[] = []
  page.on('request', r => {
    if (r.method() === 'POST' && chemin(r) === routeRecolte) cles.push(r.headers()['x-cle-creation'])
  })
  let statut: number | undefined
  let id: number | undefined
  await page.route('**/api/recoltes', async route => {
    // Laisser PostgreSQL valider la vraie écriture. Seule la réponse est coupée.
    const reponse = await route.fetch({ maxRedirects: 0 })
    statut = reponse.status()
    id = (await reponse.json()).id
    await route.abort('connectionreset')
  }, { times: 1 })
  await peser(page)
  await expect(page.locator('form').getByRole('alert')).toContainText(/Pas de connexion.*mêmes valeurs/)
  expect(statut).toBe(201)
  expect(id).toEqual(expect.any(Number))
  expect(cles).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/)])
  await preuve(page, 'coupure')
  // La pastille d'assistance et la navigation basse ne doivent pas prendre
  // le toucher destiné au bouton après apparition du message d'erreur.
  const enregistrer = bouton(page, 'Enregistrer la récolte')
  await expect.poll(() => enregistrer.evaluate(b => {
    const { left, right, y, height } = b.getBoundingClientRect()
    return [left + 20, (left + right) / 2, right - 20].every(x =>
      b.contains(document.elementFromPoint(x, y + height / 2)))
  }), { timeout: 5000, message: 'Le bouton de reprise doit rester accessible sur toute sa largeur' }).toBe(true)
  return { id: id!, cles }
}

export async function reprendre(page: Page, choix: 'meme' | 'seconde' | 'echap') {
  const rep = await confirmer(page)
  expect(rep.headers()['x-creation-deja-faite']).toBeTruthy()
  const dialogue = page.getByRole('dialog', { name: 'Déjà enregistré' })
  await expect(dialogue).toBeVisible()
  const non = bouton(page, 'Non, c’est le même')
  const oui = bouton(page, 'En ajouter un second')
  await expect(non).toBeInViewport()
  await expect(oui).toBeInViewport()
  await preuve(page, 'confirmation')
  if (choix === 'seconde') await requete(page, 'POST', routeRecolte, 201, () => appuyer(oui))
  else if (choix === 'echap') {
    await expect(oui).not.toBeFocused()
    await page.keyboard.press('Escape')
  } else await appuyer(non)
  await expect(dialogue).toBeHidden()
  await expect(quantite(page)).toHaveValue('')
  await expect(page.getByText(/Total session \(/)).toBeVisible()
}

export async function repriseApresRechargement(page: Page, db: PrismaClient, ferme: Ferme, cultureId: number) {
  await remplir(page, cultureId, '10')
  const { id, cles } = await perdreReponse(page)
  const unique = [{ id, cultureId, quantite: 10, unite: 'kg', statut: 'en_stock', prixTotal: null }]
  expect(await lots(db, ferme)).toEqual(unique)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await remplir(page, cultureId, '10')
  await cumul(page, '10')
  await reprendre(page, 'meme')
  expect(cles).toEqual([cles[0], cles[0]])
  await cumul(page, '10')
  await expect(page.getByText('Total session (1 saisie)')).toBeVisible()
  expect(await lots(db, ferme)).toEqual(unique)
  await preuve(page, 'pesee-confirmee')
  return id
}
