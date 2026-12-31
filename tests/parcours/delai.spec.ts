import { test, ouvrir, iso, radisPrets, requete, expect, appuyer, bouton, preuve } from './ferme'
import { traiter } from './champ'
import { confirmer, remplir, lots, saisie } from './pesee'
import { stock, exporter } from './vente'

test('un lot récolté la veille de la fin du délai reste invendable, même après le délai', async ({ db, ferme, ecran }) => {
  const cultureId = await radisPrets(db, ferme)
  const bureau = await ecran('ordinateur')
  await ouvrir(bureau, ferme, saisie)
  await traiter(bureau, ferme, cultureId)
  const mobile = await ecran('telephone')
  await ouvrir(mobile, ferme, saisie)
  await remplir(mobile, cultureId, '5')
  await mobile.locator('input[name=date]').fill(iso(ferme.jour, -1))
  const rep = await confirmer(mobile)
  const lot = await rep.json()
  expect(lot.warnings).toContainEqual(expect.stringContaining('Produit fictif'))
  await expect(mobile.getByText('Délai avant récolte', { exact: true }).first()).toBeVisible()
  await preuve(mobile, 'delai-recolte')

  await bureau.goto(stock, { waitUntil: 'domcontentloaded' })
  await appuyer(bouton(bureau, 'Vendre'))
  await bureau.locator('#vente-client').fill('Marché fictif')
  await bureau.locator('#vente-prix').fill('2')
  await bureau.locator('#vente-quantite').fill('3')
  await bureau.locator('#vente-date').fill(ferme.jour)
  await bureau.locator('#creerFacture').check()
  const refus = await requete(bureau, 'PATCH', '/api/recoltes/' + lot.id, 409, () => appuyer(bouton(bureau, 'Confirmer la vente')))
  const contenu = await refus.json()
  expect(contenu).toMatchObject({
    code: 'DAR_EN_COURS',
    traitements: [{ produit: 'Produit fictif', dateTraitement: iso(ferme.jour, -3), finDelai: ferme.jour }],
  })
  await expect(bureau.getByText(contenu.error, { exact: true }).first()).toBeVisible()
  await preuve(bureau, 'vente-interdite')
  expect(await lots(db, ferme)).toMatchObject([{ id: lot.id, quantite: 5, statut: 'en_stock', prixTotal: null }])
  expect(await db.facture.count({ where: { userId: ferme.userId } })).toBe(0)
  expect(await exporter(bureau, 0, 'aucune-recette')).toEqual([])
})
