import { pommier } from './donnees'
import { test, ouvrir, iso, appuyer, bouton, expect, preuve, requete } from './ferme'
import { exporter } from './vente'

const productions = '/verger?tab=productions&sub=recoltes'
const recoltes = '/api/arbres/recoltes'

test('pommes récoltées au verger puis vendues au bureau, avec TVA et annulation', async ({ db, ferme, ecran }) => {
  const { userId } = ferme
  const arbre = await pommier(db, ferme)
  const mobile = await ecran('telephone')
  await ouvrir(mobile, ferme, productions)
  await appuyer(bouton(mobile, 'Nouvelle récolte'))
  await mobile.locator('#recolte-arbre-arbre').selectOption(String(arbre.id))
  await mobile.locator('#recolte-arbre-date').fill(ferme.jour)
  await mobile.locator('#production-quantite').fill('7,5')
  await mobile.locator('#recolte-arbre-peremption').fill(iso(ferme.jour, 7))
  await preuve(mobile, 'cueillette')
  const creation = await requete(mobile, 'POST', recoltes, 201, () => appuyer(bouton(mobile, 'Enregistrer')))
  const { id } = await creation.json()
  const lots = () => db.recolteArbre.findMany({ where: { userId } })
  expect(await lots()).toMatchObject([{ id, arbreId: arbre.id, quantite: 7.5, statut: 'en_stock' }])

  const bureau = await ecran('ordinateur')
  await ouvrir(bureau, ferme, productions)
  await appuyer(bouton(bureau, 'Vendre'))
  await bureau.locator('#production-client').fill('Marché fictif')
  await bureau.locator('#production-date-vente').fill(ferme.jour)
  await bureau.locator('#production-prix-kg-2').fill('1,6')
  const valider = bouton(bureau, 'Valider la vente')
  await expect(valider).toBeDisabled()
  await expect(bureau.getByText(/^Choisissez le mode du règlement/)).toBeVisible()
  await appuyer(bureau.getByRole('checkbox', { name: 'Règlement reçu' }))
  await expect(valider).toBeEnabled()
  await preuve(bureau, 'pommes-vente')
  await requete(bureau, 'PATCH', recoltes + '/' + id, 200, () => appuyer(valider))
  expect(await lots()).toMatchObject([{ id, quantite: 7.5, statut: 'vendu', prixTotal: 12 }])
  const lignes = await exporter(bureau, 12, 'pommes-fec')
  expect(lignes.map(l => [l.PieceRef, l.CompteNum, l.Debit, l.Credit]).sort()).toEqual([
    ['FRUIT-' + id, '411000', '12,00', '0,00'],
    ['FRUIT-' + id, '445700', '0,00', '0,63'],
    ['FRUIT-' + id, '701200', '0,00', '11,37'],
  ])
  await bureau.goto(productions, { waitUntil: 'domcontentloaded' })
  await appuyer(bureau.getByRole('tab', { name: /Vendu/ }))
  await appuyer(bouton(bureau, 'Annuler la vente'))
  await requete(bureau, 'PATCH', recoltes + '/' + id, 200, () =>
    appuyer(bureau.getByRole('dialog').getByRole('button', { name: 'Annuler la vente' })))
  expect(await lots()).toMatchObject([{ id, quantite: 7.5, statut: 'en_stock' }])
  expect(await exporter(bureau, 0, 'pommes-annulation')).toEqual([])
})
