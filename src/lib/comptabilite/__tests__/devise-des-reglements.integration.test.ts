/**
 * Devise d'un règlement quand la ferme change de territoire (FB-UNVER4) : la
 * pièce sans devise figée suit la devise courante, une dépense garde celle de
 * son journal, et une pièce ne se rapproche que d'un compte de sa devise.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, email: 'qa@example.invalid', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { DELETE as annulerRoute, GET as suiviRoute, POST as reglerRoute } from '@/app/api/comptabilite/reglements/route'
import { GET as ciblesRoute } from '@/app/api/comptabilite/reglements/cibles/route'
import { chargerFecReglements } from '@/lib/comptabilite/banque/fec-reglements'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

type Cible = { type: 'VenteManuelle' | 'DepenseManuelle'; id: number }

async function appeler(route: unknown, chemin: string, methode = 'GET', corps?: object) {
  const r = await (route as (r: NextRequest) => Promise<Response>)(new NextRequest(`http://localhost/api/comptabilite/${chemin}`, corps
    ? { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) } : { method: methode }))
  const json = await r.json()
  expect(r.status, JSON.stringify(json)).toBeLessThan(300)
  return json
}

describe.skipIf(!active)('devise des règlements d’une ferme qui change de territoire (FB-UNVER4)', () => {
  let userId: string
  beforeEach(async () => {
    userId = randomUUID(); identite.userId = userId
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
  })
  afterAll(async () => { await prisma.$disconnect() })

  const passerAuxFrancs = () => prisma.exploitation.update({ where: { userId }, data: { territoire: 'NOUVELLE_CALEDONIE', devise: 'XPF', regimeTva: 'tgc' } })
  const base = { date: new Date('2026-06-01'), montant: 120, paye: false }
  const vente = async (): Promise<Cible> => ({ type: 'VenteManuelle', id: (await prisma.venteManuelle.create({ data: { ...base, userId, categorie: 'legumes', description: 'Panier fictif' } })).id })
  const depense = async (): Promise<Cible> => ({ type: 'DepenseManuelle', id: (await prisma.depenseManuelle.create({ data: { ...base, userId, categorie: 'materiel', description: 'Outil fictif' } })).id })
  const suivi = (c: Cible) => appeler(suiviRoute, `reglements?type=${c.type}&id=${c.id}`)
  /** La fenêtre « Règlements » envoie la devise dans laquelle elle montre les montants. */
  const regler = async (c: Cible, montant: string) => (await appeler(reglerRoute, 'reglements', 'POST', {
    ...c, montant, devise: (await suivi(c)).devise, date: '2026-06-20', modeReglement: 'Virement', reference: '', notes: '', remboursement: false, regularisationHistorique: false, cleIdempotence: randomUUID(),
  })).data.id as string

  it('vente sans devise figée : devise du moment', async () => {
    const avant = await vente()
    expect(await suivi(avant)).toMatchObject({ devise: 'EUR' })
    await passerAuxFrancs()
    expect(await suivi(avant)).toMatchObject({ devise: 'XPF', resteAPayer: 120 })
    await regler(avant, '120')
    expect(await suivi(avant)).toMatchObject({ devise: 'XPF', resteAPayer: 0 })
  })

  it('dépense réglée en partie en euros : le solde se règle en euros', async () => {
    const achat = await depense()
    await regler(achat, '20')
    await passerAuxFrancs()
    expect(await suivi(achat)).toMatchObject({ devise: 'EUR', resteAPayer: 100 })
    expect((await appeler(ciblesRoute, 'reglements/cibles?q=Outil')).data).toEqual([expect.objectContaining({ id: achat.id, devise: 'EUR', resteAPayer: 100 })])
    await regler(achat, '100')
    expect(await suivi(achat)).toMatchObject({ devise: 'EUR', montantRegle: 120, resteAPayer: 0 })
  })

  it('vente dont l’unique saisie en euros est annulée : elle se règle ensuite dans la devise du moment', async () => {
    const panier = await vente()
    const saisie = await regler(panier, '20')
    await appeler(annulerRoute, 'reglements', 'DELETE', { id: saisie, motif: 'Saisie par erreur' })
    await passerAuxFrancs()
    expect(await suivi(panier)).toMatchObject({ devise: 'XPF', resteAPayer: 120 })
    await regler(panier, '120')
    expect(await suivi(panier)).toMatchObject({ devise: 'XPF', resteAPayer: 0 })
  })

  it('territoire corrigé : les francs annulés et repris en euros ne bloquent plus le FEC', async () => {
    await passerAuxFrancs()
    const panier = await vente()
    const francs = await regler(panier, '120')
    await prisma.exploitation.update({ where: { userId }, data: { territoire: 'METROPOLE', devise: 'EUR', regimeTva: 'reel-normal' } })
    const journal = async () => (await chargerFecReglements(userId, new Date('2026-01-01'), new Date('2026-12-31T23:59:59Z'))).reglements.map((r) => [r.montant, r.annuleLe])
    // Tant que ce versement est actif, l'export demande sa conversion.
    await expect(journal()).rejects.toThrow('mouvements en XPF')
    await appeler(annulerRoute, 'reglements', 'DELETE', { id: francs, motif: 'Saisie en francs' })
    await regler(panier, '120')
    expect(await journal()).toEqual([[120, null]])
  })

  it('les acomptes de réservation n’évincent aucune vente de la liste proposée en banque', async () => {
    const ancienne = await prisma.venteManuelle.create({ data: { ...base, userId, paye: true, categorie: 'legumes', description: 'Panier ancien', date: new Date('2026-01-05') } })
    const acompte = (n: number) => ({ userId, date: new Date('2026-06-02'), categorie: 'animal_vivant', description: `Acompte ${n}`, montant: 30, paye: true, auto: true, sourceType: 'reservation_elevage', sourceRef: `R${n}:acompte` })
    await prisma.venteManuelle.createMany({ data: Array.from({ length: 101 }, (_, n) => acompte(n)) })
    // Un acompte annulé, lui, reste à rendre : il se règle ici.
    await prisma.venteManuelle.create({ data: { ...acompte(7), description: 'Annulation', montant: -30, sourceRef: 'R7:acompte:annulation' } })
    const { data } = await appeler(ciblesRoute, 'reglements/cibles?q=')
    expect(data.map((c: { libelle: string }) => c.libelle).sort()).toEqual(['Acompte 7', 'Panier ancien'])
    expect(data.find((c: { id: number }) => c.id === ancienne.id)).toMatchObject({ devise: 'EUR', montantTotal: 120 })
  })
})
