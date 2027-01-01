import { repriseApresRechargement, saisie } from './pesee'
import { stock, vendreEtAnnuler } from './vente'
import { test, ouvrir, expect } from './ferme'
import { parcelle, planche, semis, arroser, traiter } from './champ'

test('du champ au FEC sur la ferme témoin', async ({ db, ferme, ecran }) => {
  test.setTimeout(300_000)
  const bureau = await ecran('ordinateur')
  await ouvrir(bureau, ferme, '/parcelles')
  const champ = await test.step('Dessiner et nommer la parcelle', () => parcelle(bureau))
  const emplacement = await test.step('Rattacher la planche de 10 m²', () => planche(bureau, champ))
  const cultureId = await test.step('Noter un semis déjà réalisé de 100 radis', () => semis(bureau, ferme, emplacement))
  expect(await db.culture.count({ where: { userId: ferme.userId, id: cultureId, plancheId: emplacement } })).toBe(1)
  const telephone = await ecran('telephone')
  await ouvrir(telephone, ferme, '/maraichage/cultures/irriguer')
  const id = await test.step('Noter les litres versés', () => arroser(telephone, cultureId))
  expect(await db.intervention.findUnique({ where: { id } })).toMatchObject({
    userId: ferme.userId, cultureId, plancheId: emplacement, fait: true,
    type: 'arrosage', intrantNom: 'Eau', intrantQuantite: 12.5, intrantUnite: 'L', notes: 'Eau de la cuve',
  })
  await test.step('Saisir un traitement avec trois jours de délai', () => traiter(telephone, ferme, cultureId))
  await telephone.goto(saisie, { waitUntil: 'domcontentloaded' })
  const lot = await test.step('Le jour limite, récolter 10 kg malgré une réponse perdue', () =>
    repriseApresRechargement(telephone, db, ferme, cultureId))
  await telephone.close()
  await bureau.goto(stock, { waitUntil: 'domcontentloaded' })
  await test.step('Refuser la survente, vendre 6 kg, contrôler le FEC et annuler', () =>
    vendreEtAnnuler(bureau, db, ferme, lot))
})
