import { test, expect, bouton, chemin, ouvrir, iso, radisPrets, requete, preuve } from './ferme'
import {
  saisie, routeRecolte, remplir, peser, quantite, confirmer, cumul, lots, perdreReponse,
  reprendre, repriseApresRechargement,
} from './pesee'

for (const format of ['ordinateur', 'telephone'] as const) {
  test(`${format} — quantité nulle, date avant plantation, puis envoi hors réseau et correction`, async ({ db, ferme, ecran }) => {
    const id = await radisPrets(db, ferme)
    const page = await ecran(format)
    await ouvrir(page, ferme, saisie)
    await remplir(page, id, '0')
    const alerte = page.locator('form').getByRole('alert')
    await peser(page)
    await expect(alerte).toContainText('supérieure à zéro')
    expect(await lots(db, ferme)).toEqual([])

    await quantite(page).fill('2,5')
    const jour = page.locator('input[name=date]')
    await jour.fill(iso(ferme.jour, -45))
    await requete(page, 'POST', routeRecolte, 400, () => peser(page))
    await expect(alerte).toContainText('précéder la plantation')
    expect(await lots(db, ferme)).toEqual([])
    await preuve(page, format + '-date-refusee')
    await jour.fill(ferme.jour)
    await page.context().setOffline(true)
    try {
      await peser(page)
      await expect(alerte).toContainText('Pas de connexion')
      await expect(quantite(page)).toHaveValue(/2[,.]5/)
      expect(await lots(db, ferme)).toEqual([])
    } finally { await page.context().setOffline(false) }
    const r = await confirmer(page)
    expect(r.headers()['x-creation-deja-faite']).toBeUndefined()
    await cumul(page, '2,5')
    expect(await lots(db, ferme)).toMatchObject([{ cultureId: id, quantite: 2.5, statut: 'en_stock' }])
  })

  test(`${format} — deux cagettes du même poids, la seconde explicitement confirmée`, async ({ db, ferme, ecran }) => {
    const id = await radisPrets(db, ferme)
    const page = await ecran(format)
    await ouvrir(page, ferme, saisie)
    await remplir(page, id, '2,5')
    const { cles } = await perdreReponse(page)
    await reprendre(page, 'seconde')
    expect(cles).toHaveLength(3)
    expect(cles[1]).toBe(cles[0])
    expect(cles[2]).toBeTruthy()
    expect(cles[2]).not.toBe(cles[0])
    await cumul(page, '5')
    await expect(page.getByText('Total session (2 saisies)')).toBeVisible()
    expect((await lots(db, ferme)).map(l => l.quantite)).toEqual([2.5, 2.5])
    await preuve(page, format + '-deux-cagettes')
  })
}

test('ordinateur — après rechargement la même pesée ne double ni le lot ni le cumul', async ({ db, ferme, ecran }) => {
  const id = await radisPrets(db, ferme)
  const page = await ecran('ordinateur')
  await ouvrir(page, ferme, saisie)
  await repriseApresRechargement(page, db, ferme, id)
})

test('ordinateur — fermer l’onglet puis la confirmation avec Échap conserve un seul lot', async ({ db, ferme, ecran }) => {
  const id = await radisPrets(db, ferme)
  const page = await ecran('ordinateur')
  await ouvrir(page, ferme, saisie)
  await remplir(page, id, '2,5')
  const premier = await perdreReponse(page)
  const contexte = page.context()
  await page.close()
  const retour = await contexte.newPage()
  await retour.goto(saisie, { waitUntil: 'domcontentloaded' })
  await remplir(retour, id, '2,5')
  await reprendre(retour, 'echap')
  await cumul(retour, '2,5')
  expect(await lots(db, ferme)).toMatchObject([{ id: premier.id, quantite: 2.5 }])
})

test('téléphone — une correction après réponse perdue doit prévenir avant de créer', async ({ db, ferme, ecran }) => {
  const id = await radisPrets(db, ferme)
  const page = await ecran('telephone')
  await ouvrir(page, ferme, saisie)
  await remplir(page, id, '2,5')
  const premier = await perdreReponse(page)
  await quantite(page).fill('3')
  const erreur = await requete(page, 'POST', routeRecolte, 409, () => peser(page))
  expect((await erreur.json()).code).toBe('DEJA_ENREGISTRE')
  await expect(page.locator('form').getByRole('alert')).toContainText('avait bien été enregistré')
  await cumul(page, '2,5')
  await expect(quantite(page)).toHaveValue('3')
  expect(await lots(db, ferme)).toMatchObject([{ id: premier.id, quantite: 2.5 }])
  await preuve(page, 'correction-refusee')
})

test('petit téléphone — deux pressions pendant une pesée lente restent un seul envoi', async ({ db, ferme, ecran }) => {
  const id = await radisPrets(db, ferme)
  const page = await ecran('telephone')
  await page.setViewportSize({ width: 360, height: 640 })
  await ouvrir(page, ferme, saisie)
  await remplir(page, id, '2,5')
  const envois: string[] = []
  page.on('request', r => {
    if (r.method() === 'POST' && chemin(r) === routeRecolte) envois.push(r.url())
  })
  const delai = Promise.withResolvers<void>()
  await page.route('**/api/recoltes', async requete => {
    await delai.promise
    await requete.continue()
  }, { times: 1 })
  await requete(page, 'POST', routeRecolte, 201, async () => {
    try {
      await peser(page)
      const boutonEnvoi = bouton(page, 'Enregistrement...')
      await expect(boutonEnvoi).toBeDisabled()
      const zone = (await boutonEnvoi.boundingBox())!
      await page.touchscreen.tap(zone.x + zone.width / 2, zone.y + zone.height / 2)
      await preuve(page, 'envoi-lent')
    } finally { delai.resolve() }
  })
  await cumul(page, '2,5')
  expect(envois).toHaveLength(1)
  expect(await lots(db, ferme)).toMatchObject([{ cultureId: id, quantite: 2.5, statut: 'en_stock' }])
})
