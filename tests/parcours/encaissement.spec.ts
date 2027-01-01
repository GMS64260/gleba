import type { Page } from '@playwright/test'
import type { PrismaClient } from '@prisma/client'
import { homonymes } from './donnees'
import { appuyer, bouton, expect, type Ferme, ouvrir, preuve, radisPrets, requete, test } from './ferme'
import { confirmer, remplir, lots, saisie } from './pesee'
import { exporter, stock } from './vente'

async function factureDeRecolte(page: Page, db: PrismaClient, ferme: Ferme) {
  const { userId, jour } = ferme
  const cultureId = await radisPrets(db, ferme)
  const client = await homonymes(db, ferme)
  await ouvrir(page, ferme, saisie)
  await remplir(page, cultureId, '10')
  const { id } = await (await confirmer(page)).json()
  await page.goto(stock, { waitUntil: 'domcontentloaded' })
  await appuyer(bouton(page, 'Vendre'))
  await page.locator('#vente-prix').fill('2')
  await page.locator('#vente-quantite').fill('6')
  await page.locator('#vente-date').fill(jour)
  await appuyer(page.locator('#creerFacture'))
  await page.locator('#vente-client').fill('Pau')
  await appuyer(page.getByRole('option', { name: /Camille Témoin.*Pau/ }))
  await requete(page, 'PATCH', '/api/recoltes/' + id, 200, () => appuyer(bouton(page, 'Confirmer la vente')))
  const facture = await db.facture.findFirstOrThrow({ where: { userId } })
  expect(facture).toMatchObject({ statut: 'payee', clientId: client.id, totalTTC: 12, totalTVA: 0.63 })
  // Le raccourci de vente directe déclare historiquement la pièce payée.
  // Le premier versement détaillé doit remplacer ce pointage, sans s'y ajouter.
  const reglements = () => db.reglement.findMany({ where: { userId }, orderBy: { reference: 'asc' } })
  const routeReglements = '/api/comptabilite/reglements'
  const dialogue = page.getByRole('dialog', { name: 'Règlements et reste à payer' })
  const totaux = dialogue.locator('dl dd')
  const montant = dialogue.getByLabel('Montant reçu ou versé')
  const mode = dialogue.getByLabel('Mode de règlement')
  const reference = dialogue.getByLabel('Référence du règlement')
  const valider = () => appuyer(dialogue.getByRole('button', { name: 'Enregistrer ce règlement' }))
  const alerte = dialogue.getByRole('alert')
  const ouvrirReglements = async () => {
    await page.goto('/comptabilite/factures', { waitUntil: 'domcontentloaded' })
    await appuyer(page.getByRole('tab', { name: /Factures émises\s*1$/ }))
    const ligne = page.getByRole('row').filter({ hasText: facture.numero })
    await appuyer(ligne.getByRole('button', { name: 'Règlements', exact: true }))
  }

  return { id, client, facture, reglements, routeReglements, dialogue, totaux, montant, mode, reference, valider, alerte, ouvrirReglements }
}

test('facture de récolte, acompte après coupure et solde vérifié dans le FEC', async ({ db, ferme, ecran }) => {
  test.setTimeout(240_000)
  const { userId, jour } = ferme
  const page = await ecran('ordinateur')
  const {
    id, client, facture, reglements, routeReglements, dialogue, totaux, montant, mode, reference, valider, alerte, ouvrirReglements,
  } = await factureDeRecolte(page, db, ferme)

  await test.step('Un premier virement de 5 € est en banque, sa confirmation se perd', async () => {
    await ouvrirReglements()
    await expect(totaux).toHaveText(['12,00 €', '12,00 €', '0,00 €'])
    await expect(dialogue).toContainText('Statut payé historique sans détail')
    expect(await reglements()).toHaveLength(0)
    await preuve(page, 'avant-acompte')
    await montant.fill('5')
    await mode.selectOption('Virement')
    await reference.fill('ACOMPTE-TEST')
    let statut
    await page.route('**' + routeReglements, async route => {
      const reponse = await route.fetch({ maxRedirects: 0 })
      statut = reponse.status()
      await route.abort('connectionreset')
    }, { times: 1 })
    await valider()
    await expect(alerte).toBeVisible()
    expect(statut).toBe(201)
    const versements = await reglements()
    expect(versements).toMatchObject([{
      reference: 'ACOMPTE-TEST', modeReglement: 'Virement', montantCentimes: BigInt(500),
    }])
    await preuve(page, 'acompte-coupure')
    await expect(alerte).toContainText(/confirmation.*vérifi/i)
    await expect(montant).toHaveValue('5')
    await expect(reference).toHaveValue('ACOMPTE-TEST')
    const reponse = await requete(page, 'POST', routeReglements, 201, valider)
    expect(reponse.request().postDataJSON().cleIdempotence).toBe(versements[0].cleIdempotence)
    await expect(totaux).toHaveText(['12,00 €', '5,00 €', '7,00 €'])
    expect(await db.facture.findUniqueOrThrow({ where: { id: facture.id } })).toMatchObject({ statut: 'emise' })
    expect(await reglements()).toEqual(versements)
    await preuve(page, 'acompte-retrouve')
  })

  await test.step('Refuser 8 € de solde, accepter les 7 € restants et relire la pièce', async () => {
    await montant.fill('8')
    await mode.selectOption('Virement')
    await reference.fill('SOLDE-TEST')
    await requete(page, 'POST', routeReglements, 409, valider)
    await expect(alerte).toContainText(/dépasse le reste à payer/)
    await expect(totaux).toHaveText(['12,00 €', '5,00 €', '7,00 €'])
    expect(await reglements()).toHaveLength(1)
    await preuve(page, 'solde-refuse')
    await montant.fill('7')
    await requete(page, 'POST', routeReglements, 201, valider)
    await expect(totaux).toHaveText(['12,00 €', '12,00 €', '0,00 €'])
    await ouvrirReglements()
    await expect(totaux).toHaveText(['12,00 €', '12,00 €', '0,00 €'])
    await expect(dialogue).toContainText('ACOMPTE-TEST')
    await expect(dialogue).toContainText('SOLDE-TEST')
    await preuve(page, 'facture-soldee')
    expect(await reglements()).toMatchObject([
      { reference: 'ACOMPTE-TEST', montantCentimes: BigInt(500), annuleLe: null },
      { reference: 'SOLDE-TEST', montantCentimes: BigInt(700), annuleLe: null },
    ])
    expect(await db.facture.findMany({ where: { userId } })).toMatchObject([
      { id: facture.id, statut: 'payee', totalTTC: 12, totalTVA: 0.63 },
    ])
    expect(await lots(db, ferme)).toMatchObject([
      { id, quantite: 6, statut: 'vendu', prixTotal: 12 },
      { quantite: 4, statut: 'en_stock', prixTotal: null },
    ])
  })

  await test.step('Une seule vente, une seule TVA et deux virements au bon compte client', async () => {
    const lignes = await exporter(page, 24, 'fec-reglements')
    const date = jour.replaceAll('-', '')
    expect(lignes.map(l => [l.PieceRef, l.CompteNum, l.Debit, l.Credit]).sort()).toEqual([
      [facture.numero, '411000', '12,00', '0,00'],
      [facture.numero, '445700', '0,00', '0,63'],
      [facture.numero, '701100', '0,00', '11,37'],
      ['ACOMPTE-TEST', '512100', '5,00', '0,00'],
      ['ACOMPTE-TEST', '411000', '0,00', '5,00'],
      ['SOLDE-TEST', '512100', '7,00', '0,00'],
      ['SOLDE-TEST', '411000', '0,00', '7,00'],
    ].sort())
    for (const l of lignes) {
      expect(l).toMatchObject({ EcritureDate: date, PieceDate: date })
      if (l.PieceRef !== facture.numero) expect(l.JournalCode).toBe('BQ')
      if (l.CompteNum === '411000') expect(l).toMatchObject({
        CompAuxNum: '411' + String(client.id).padStart(6, '0'), CompAuxLib: client.nom,
      })
    }
  })
})

test('la relecture du solde échoue juste après la confirmation du versement', async ({ db, ferme, ecran }) => {
  const page = await ecran('ordinateur')
  const {
    reglements, routeReglements, dialogue, totaux, montant, mode, valider, alerte, ouvrirReglements,
  } = await factureDeRecolte(page, db, ferme)
  await ouvrirReglements()
  await expect(totaux).toHaveText(['12,00 €', '12,00 €', '0,00 €'])
  await montant.fill('5')
  await mode.selectOption('Virement')
  // La confirmation 201 atteint le navigateur. Seule la relecture du solde échoue.
  let envois = 0
  page.on('request', r => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === routeReglements) envois++
  })
  await page.route(/\/api\/comptabilite\/reglements\?/, r => r.abort('connectionreset'), { times: 1 })
  await requete(page, 'POST', routeReglements, 201, valider)
  await expect(alerte).toContainText(/règlement enregistré/i)
  await expect(totaux).toHaveCount(0)
  await expect(dialogue.getByRole('button', { name: 'Enregistrer ce règlement' })).toHaveCount(0)
  const versements = await reglements()
  expect(versements).toMatchObject([{ montantCentimes: BigInt(500) }])
  await preuve(page, 'solde-interrompu')
  await requete(page, 'GET', routeReglements, 200, () => appuyer(bouton(page, 'Actualiser le solde')))
  await expect(totaux).toHaveText(['12,00 €', '5,00 €', '7,00 €'])
  await expect(montant).toHaveValue('7')
  await expect(alerte).toHaveCount(0)
  await preuve(page, 'solde-relu')
  expect(envois).toBe(1)
  expect(await reglements()).toEqual(versements)
})
