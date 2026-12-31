import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import type { PrismaClient } from '@prisma/client'
import { appuyer, bouton, chemin, expect, garderDocument, preuve, requete, type Ferme } from './ferme'
import { lots } from './pesee'

export const stock = '/maraichage/recoltes'
const fec = '/api/comptabilite/export/fec'

export async function exporter(page: Page, montant: number, nom: string, exercice?: string) {
  await Promise.all([
    page.waitForResponse(r => chemin(r) === '/api/exploitation' && r.status() === 200),
    page.goto('/comptabilite/export', { waitUntil: 'domcontentloaded' }),
  ])
  if (exercice) await page.getByLabel('Exercice', { exact: true }).selectOption(exercice)
  const [verification] = await Promise.all([
    page.waitForResponse(r => chemin(r) === fec && new URL(r.url()).searchParams.get('check') === '1'),
    appuyer(bouton(page, /^Vérifier (le FEC|l.équilibre)$/)),
  ])
  expect(verification.status()).toBe(200)
  if (exercice) expect(new URL(verification.url()).searchParams.get('exercice')).toBe(exercice)
  expect((await verification.json()).validation).toMatchObject({
    equilibre: true, totalDebit: montant, totalCredit: montant,
  })
  await expect(page.getByText(/^Équilibre (Débit = Crédit )?vérifié$/)).toBeVisible()
  await preuve(page, nom)
  const [fichier] = await Promise.all([
    page.waitForEvent('download'),
    appuyer(bouton(page, 'Télécharger le FEC')),
  ])
  const annee = await page.getByLabel('Exercice', { exact: true }).inputValue()
  expect(fichier.suggestedFilename()).toBe(`000000000FEC${annee}1231.txt`)
  const octets = await readFile(await fichier.path())
  const contenu = octets.toString('utf8')
  const [entete, ...lignes] = contenu.replace(/^\uFEFF/, '').replace(/[\r\n]+$/, '').split(/\r?\n/).map(x => x.split('\t'))
  expect(entete).toEqual([
    'JournalCode', 'JournalLib', 'EcritureNum', 'EcritureDate', 'CompteNum', 'CompteLib',
    'CompAuxNum', 'CompAuxLib', 'PieceRef', 'PieceDate', 'EcritureLib', 'Debit', 'Credit',
    'EcritureLet', 'DateLet', 'ValidDate', 'Montantdevise', 'Idevise',
  ])
  // Vérification indépendante du bouton « Vérifier ». La recette doit se
  // retrouver dans le fichier, avec des écritures équilibrées au centime.
  const centimes = (texte: string) => {
    expect(texte).toMatch(/^\d+,\d{2}$/)
    return Number(texte.replace(',', ''))
  }
  let total = 0
  const soldes = new Map<string, number>()
  const pieces = lignes.map(l => {
    expect(l).toHaveLength(entete.length)
    const ligne = Object.fromEntries(entete.map((c, i) => [c, l[i]])) as Record<string, string>
    const debit = centimes(ligne.Debit)
    const credit = centimes(ligne.Credit)
    expect(debit > 0).not.toBe(credit > 0)
    total += debit
    const cle = ligne.JournalCode + '-' + ligne.EcritureNum
    soldes.set(cle, (soldes.get(cle) ?? 0) + debit - credit)
    return ligne
  })
  expect(total).toBe(Math.round(montant * 100))
  for (const [cle, solde] of soldes) expect(solde, cle).toBe(0)
  await garderDocument(nom + '.txt', octets)
  return pieces
}

export async function vendreEtAnnuler(page: Page, db: PrismaClient, ferme: Ferme, id: number) {
  const route = '/api/recoltes/' + id
  let envois = 0
  page.on('request', r => { if (r.method() === 'PATCH' && chemin(r) === route) envois++ })
  await appuyer(bouton(page, 'Vendre'))
  await page.locator('#vente-client').fill('Marché fictif')
  await page.locator('#vente-prix').fill('2')
  await page.locator('#vente-date').fill(ferme.jour)
  const quantite = page.locator('#vente-quantite')
  await quantite.fill('11')
  const valider = () => appuyer(bouton(page, 'Confirmer la vente'))
  await valider()
  await expect(page.getByText('Quantité trop élevée', { exact: true }).first()).toBeVisible()
  await preuve(page, 'survente-refusee')
  expect(envois).toBe(0)
  expect(await lots(db, ferme)).toMatchObject([{ id, quantite: 10, statut: 'en_stock', prixTotal: null }])

  await quantite.fill('6')
  await requete(page, 'PATCH', route, 200, valider)
  expect(envois).toBe(1)
  await expect(page.getByRole('tab', { name: /Vendu \(1\)/ })).toBeVisible()
  expect(await lots(db, ferme)).toMatchObject([
    { id, quantite: 6, statut: 'vendu', prixTotal: 12 },
    { quantite: 4, statut: 'en_stock', prixTotal: null },
  ])
  await preuve(page, 'stock-apres-vente')
  const lignes = await exporter(page, 12, 'fec-vente')
  const jour = ferme.jour.replaceAll('-', '')
  expect(lignes.map(l => [l.PieceRef, l.PieceDate, l.EcritureDate, l.CompteNum, l.Debit, l.Credit]).sort()).toEqual([
    ['RECOLTE-' + id, jour, jour, '411000', '12,00', '0,00'],
    ['RECOLTE-' + id, jour, jour, '445700', '0,00', '0,63'],
    ['RECOLTE-' + id, jour, jour, '701100', '0,00', '11,37'],
  ])

  await page.goto(stock, { waitUntil: 'domcontentloaded' })
  await appuyer(page.getByRole('tab', { name: /Vendu \(1\)/ }))
  await appuyer(bouton(page, 'Annuler la vente'))
  const dialogue = page.getByRole('dialog')
  await requete(page, 'PATCH', route, 200, () =>
    appuyer(dialogue.getByRole('button', { name: 'Annuler la vente', exact: true })))
  const rendus = await lots(db, ferme)
  expect(rendus.every(l => l.statut === 'en_stock' && l.prixTotal == null)).toBe(true)
  expect(rendus.reduce((total, l) => total + l.quantite, 0)).toBe(10)
  expect(await exporter(page, 0, 'fec-annulation')).toEqual([])
}
