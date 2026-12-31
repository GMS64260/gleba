import { homonymes } from './donnees'
import { appuyer, bouton, chemin, expect, iso, ouvrir, preuve, radisPrets, requete, test } from './ferme'
import { confirmer, remplir, lots, saisie } from './pesee'
import { exporter, stock } from './vente'

test('deux clients homonymes, une vente facturée, un avoir puis le retour physique', async ({ db, ferme, ecran }) => {
  test.setTimeout(240_000)
  const { userId, jour } = ferme
  const cultureId = await radisPrets(db, ferme)
  const client = await homonymes(db, ferme)
  const { nom } = client
  const mobile = await ecran('telephone')
  await ouvrir(mobile, ferme, saisie)
  await remplir(mobile, cultureId, '10')
  const { id } = await (await confirmer(mobile)).json()
  const page = await ecran('ordinateur')
  await ouvrir(page, ferme, stock)
  const route = '/api/recoltes/' + id
  const factures = '/api/comptabilite/factures'
  const pieces = () => db.facture.findMany({ where: { userId }, orderBy: { id: 'asc' } })

  await test.step('Le nom seul ne suffit pas pour affecter la vente', async () => {
    await appuyer(bouton(page, 'Vendre'))
    await page.locator('#vente-prix').fill('2')
    await page.locator('#vente-quantite').fill('6')
    await page.locator('#vente-date').fill(jour)
    await appuyer(page.locator('#creerFacture'))
    const champ = page.locator('#vente-client')
    await champ.fill(nom)
    await expect(page.getByText(/^Plusieurs fiches clients portent ce nom/).first()).toBeVisible()
    await expect(page.getByRole('option', { name: /Camille Témoin/ })).toHaveCount(2)
    await preuve(page, 'homonymes')
    await champ.press('Escape')
    await expect(page.getByRole('option', { name: /Camille Témoin/ })).toHaveCount(0)
    await appuyer(bouton(page, 'Confirmer la vente'))
    await expect(page.getByText('Client à préciser', { exact: true }).first()).toBeVisible()
    expect(await pieces()).toEqual([])
    expect(await lots(db, ferme)).toMatchObject([{ id, quantite: 10, statut: 'en_stock' }])
    await champ.fill('Pau')
    await appuyer(page.getByRole('option', { name: /Camille Témoin.*Pau/ }))
    await expect(champ).toHaveValue(/Camille Témoin.*Pau/)
    await preuve(page, 'facturation')
    await requete(page, 'PATCH', route, 200, () => appuyer(bouton(page, 'Confirmer la vente')))
  })

  const documents = await pieces()
  expect(documents).toMatchObject([{
    type: 'facture', clientId: client.id, clientNom: nom, clientVille: 'Pau',
    totalTTC: 12, totalHT: 11.37, totalTVA: 0.63,
  }])
  const facture = documents[0]
  expect(await db.recolte.findUnique({ where: { id } })).toMatchObject({
    clientId: client.id, factureId: facture.id, statut: 'vendu', quantite: 6, prixTotal: 12,
  })
  const debits = await exporter(page, 12, 'fec-facture')
  const auxiliaire = '411' + String(client.id).padStart(6, '0')
  expect(debits.map(l => [l.PieceRef, l.CompteNum, l.Debit, l.Credit]).sort()).toEqual([
    [facture.numero, '411000', '12,00', '0,00'],
    [facture.numero, '445700', '0,00', '0,63'],
    [facture.numero, '701100', '0,00', '11,37'],
  ])
  expect(debits.find(l => l.CompteNum === '411000')).toMatchObject({ CompAuxNum: auxiliaire, CompAuxLib: nom })

  await test.step('Émettre un avoir intégral et vérifier le PDF produit', async () => {
    await page.goto('/comptabilite/factures', { waitUntil: 'domcontentloaded' })
    await appuyer(page.getByRole('tab', { name: /Factures émises/ }))
    await expect(page.getByRole('row').filter({ hasText: facture.numero })).toContainText(nom)
    await appuyer(page.getByRole('tab', { name: 'Avoir', exact: true }))
    await appuyer(page.getByText('Sélectionner une facture émise…', { exact: true }))
    await appuyer(page.getByRole('option').filter({ hasText: facture.numero }))
    await page.locator('#avoir-date').fill(jour)
    await appuyer(bouton(page, /^Tout créditer/))
    await page.getByPlaceholder(/Marchandise retournée/).fill('Lot retourné au marché')
    await preuve(page, 'avoir')
    const [rep, pdf] = await Promise.all([
      requete(page, 'POST', factures, 201, () => appuyer(bouton(page, "Créer l'avoir"))),
      page.context().waitForEvent('response', r => chemin(r).startsWith(factures + '/') && chemin(r).endsWith('/pdf')),
    ])
    const avoir = (await rep.json()).data
    expect(chemin(pdf)).toBe(factures + '/' + avoir.id + '/pdf')
    expect(pdf.status()).toBe(200)
    expect(pdf.headers()['content-type']).toContain('application/pdf')
    expect(await pieces()).toMatchObject([{ id: facture.id }, {
      id: avoir.id, factureOrigineId: facture.id, type: 'avoir', clientId: client.id, totalTTC: 12,
    }])
    expect(await lots(db, ferme)).toMatchObject([{ id, quantite: 6, statut: 'vendu' }, { quantite: 4, statut: 'en_stock' }])
  })

  await test.step('Remettre le lot en stock et conserver la trace des deux pièces', async () => {
    await page.goto(stock, { waitUntil: 'domcontentloaded' })
    await appuyer(page.getByRole('tab', { name: /Vendu \(1\)/ }))
    await appuyer(bouton(page, 'Annuler la vente'))
    await requete(page, 'PATCH', route, 200, () =>
      appuyer(page.getByRole('dialog').getByRole('button', { name: 'Annuler la vente', exact: true })))
    const rendus = await lots(db, ferme)
    expect(rendus.filter(l => l.statut === 'en_stock').reduce((n, l) => n + l.quantite, 0)).toBe(10)
    const [, avoir] = await pieces()
    const lignes = await exporter(page, 24, 'fec-avoir')
    expect(lignes).toHaveLength(6)
    // Les numéros d’écriture sont recalculés dans l’ordre chronologique
    // de l’export. La référence et les 16 autres champs restent identiques.
    expect(lignes.map(l => l.EcritureNum)).toEqual(['000001', '000001', '000001', '000002', '000002', '000002'])
    const sansNumero = (l: Record<string, string>) => ({ ...l, EcritureNum: undefined })
    expect(lignes.filter(l => l.PieceRef === facture.numero).map(sansNumero)).toEqual(debits.map(sansNumero))
    expect(lignes.filter(l => l.PieceRef === avoir.numero).map(l => [l.CompteNum, l.Debit, l.Credit]).sort()).toEqual([
      ['411000', '0,00', '12,00'],
      ['445700', '0,63', '0,00'],
      ['701100', '11,37', '0,00'],
    ])
    expect(lignes.find(l => l.CompteNum === '411000' && l.PieceRef === avoir.numero)?.CompAuxNum).toBe(auxiliaire)
  })
})

test('récolte du 31 décembre, vente du 1er janvier et arrondi au centime', async ({ db, ferme, ecran }) => {
  const janvier = ferme.jour.slice(0, 4) + '-01-01'
  const decembre = iso(janvier, -1)
  const cultureId = await radisPrets(db, { ...ferme, jour: decembre })
  const mobile = await ecran('telephone')
  await ouvrir(mobile, ferme, saisie)
  await mobile.locator('#saisie-recolte-date').fill(decembre)
  await remplir(mobile, cultureId, '2,5')
  const { id } = await (await confirmer(mobile)).json()
  const lot = () => db.recolte.findUniqueOrThrow({ where: { id } })
  expect((await lot()).date.toISOString().slice(0, 10)).toBe(decembre)

  const page = await ecran('ordinateur')
  await ouvrir(page, ferme, stock)
  await appuyer(bouton(page, 'Vendre'))
  await page.locator('#vente-client').fill('Marché fictif')
  await page.locator('#vente-quantite').fill('2,5')
  await page.locator('#vente-prix').fill('4,27')
  await page.locator('#vente-date').fill(iso(decembre, -1))
  const vendre = () => appuyer(bouton(page, 'Confirmer la vente'))
  const route = '/api/recoltes/' + id
  await requete(page, 'PATCH', route, 400, vendre)
  await expect(page.getByText(/La vente ne peut pas être antérieure/).first()).toBeVisible()
  expect(await lot()).toMatchObject({ statut: 'en_stock', dateVente: null, prixTotal: null })
  await page.locator('#vente-date').fill(janvier)
  await expect(page.getByRole('dialog')).toContainText(/Total.*10,68/)
  await preuve(page, 'vente-janvier')
  await requete(page, 'PATCH', route, 200, vendre)
  expect(await lot()).toMatchObject({ statut: 'vendu', prixTotal: 10.68 })
  expect(await exporter(page, 0, 'fec-decembre', decembre.slice(0, 4))).toEqual([])
  const lignes = await exporter(page, 10.68, 'fec-janvier', janvier.slice(0, 4))
  const jour = janvier.replaceAll('-', '')
  expect(lignes.map(l => [l.PieceRef, l.PieceDate, l.EcritureDate, l.CompteNum, l.Debit, l.Credit]).sort()).toEqual([
    ['RECOLTE-' + id, jour, jour, '411000', '10,68', '0,00'],
    ['RECOLTE-' + id, jour, jour, '445700', '0,00', '0,56'],
    ['RECOLTE-' + id, jour, jour, '701100', '0,00', '10,12'],
  ])
})
