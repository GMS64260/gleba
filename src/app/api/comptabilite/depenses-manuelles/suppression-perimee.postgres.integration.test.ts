/**
 * Suppression d'une écriture manuelle confirmée sur un poste pendant qu'un
 * autre la corrige (fiche du 2026-12-31) : dépenses et ventes, sur PostgreSQL,
 * par les routes de l'écran Transactions. Seule l'identité est simulée.
 */
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import prisma from '@/lib/prisma'
import { avecEtatVu } from '@/lib/api/etat-vu'
import { appeler, BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { GET as depenses } from '@/app/api/comptabilite/depenses/route'
import { GET as revenus } from '@/app/api/comptabilite/revenus/route'
import { DELETE as supprimerVente } from '@/app/api/comptabilite/ventes-manuelles/route'
import { PUT as partager } from '@/app/api/comptabilite/depenses/[id]/repartition/route'
import { DELETE as supprimerDepense } from './route'

type Ligne = { source: string; sourceId: number; montant: number; vu?: string; corrigeable?: boolean }
const annee = new Date().getFullYear()
const supprimer = (route: (r: NextRequest) => Promise<Response>, chemin: string, id: number, vu?: string) =>
  route(new NextRequest(vu === undefined ? `http://localhost/api/${chemin}?id=${id}` : avecEtatVu(`http://localhost/api/${chemin}?id=${id}`, vu), { method: 'DELETE' }))

describe.skipIf(!BASE_JETABLE)('suppression d’une écriture manuelle corrigée entre-temps', () => {
  let userId: string
  beforeEach(async () => { userId = await creerFerme('franchise-293b') })
  afterAll(async () => { await prisma.$disconnect() })

  const depenseLue = async (id: number) => ((await appeler(depenses, `comptabilite/depenses?year=${annee}`)).data as Ligne[]).find((l) => l.source === 'DepenseManuelle' && l.sourceId === id)!
  const venteLue = async (id: number) => ((await appeler(revenus, `comptabilite/revenus?year=${annee}`)).data as Ligne[]).find((l) => l.source === 'VenteManuelle' && l.sourceId === id)!

  it('dépense : la suppression confirmée à 12 € n’emporte pas l’écriture passée à 18 €', async () => {
    const d = await prisma.depenseManuelle.create({ data: { userId, date: new Date(), categorie: 'semences', description: 'Semences fictives', montant: 12, paye: false } })
    const ligne = await depenseLue(d.id)
    expect(ligne).toMatchObject({ montant: 12, corrigeable: true, vu: expect.stringMatching(/^[0-9a-f]{32}$/) })
    // Sur l'autre poste : « Corriger cette écriture », 18 €.
    await prisma.depenseManuelle.update({ where: { id: d.id }, data: { montant: 18 } })
    const refus = await supprimer(supprimerDepense, 'comptabilite/depenses-manuelles', d.id, ligne.vu)
    expect(refus.status).toBe(409)
    expect(await refus.json()).toMatchObject({ code: 'FICHE_CHANGEE', error: expect.stringMatching(/^Cette dépense a changé depuis que la question s’est affichée : rien n’a été supprimé/) })
    expect((await prisma.depenseManuelle.findUniqueOrThrow({ where: { id: d.id } })).montant).toBe(18)
    // La liste relue, la même question passe.
    expect((await supprimer(supprimerDepense, 'comptabilite/depenses-manuelles', d.id, (await depenseLue(d.id)).vu)).status).toBe(200)
    expect(await prisma.depenseManuelle.count({ where: { id: d.id } })).toBe(0)
  })

  // Contre-relecture du 2026-12-31 : la clé de partage s'écrit à part de la dépense et ne changeait pas son empreinte.
  it('dépense partagée entre ateliers pendant que la question reste ouverte : elle n’est pas emportée avec sa clé', async () => {
    const d = await prisma.depenseManuelle.create({ data: { userId, date: new Date(), categorie: 'semences', description: 'Semences fictives', montant: 12, paye: false, comptable: true, module: 'autre' } })
    const ligne = await depenseLue(d.id)
    // Sur l'autre poste : « Partager entre ateliers », par la route de l'écran.
    await appeler(partager, `comptabilite/depenses/x/repartition`, 'PUT', { base: 'pourcentage', parts: [{ atelier: 'potager', valeur: 60 }, { atelier: 'verger', valeur: 40 }], du: `${annee}-01-01`, au: `${annee}-12-31` }, String(d.id))
    expect(await prisma.repartitionCharge.count({ where: { userId, depenseId: d.id, remplaceeLe: null } })).toBe(1)
    const refus = await supprimer(supprimerDepense, 'comptabilite/depenses-manuelles', d.id, ligne.vu)
    expect([refus.status, (await refus.json()).code]).toEqual([409, 'FICHE_CHANGEE'])
    expect(await prisma.depenseManuelle.count({ where: { id: d.id } })).toBe(1)
    const relue = await depenseLue(d.id)
    expect(relue.vu).not.toBe(ligne.vu)
    expect((await supprimer(supprimerDepense, 'comptabilite/depenses-manuelles', d.id, relue.vu)).status).toBe(200)
  })

  it('vente : même garde, et la note ou le client corrigés comptent aussi', async () => {
    const v = await prisma.venteManuelle.create({ data: { userId, date: new Date(), categorie: 'legumes', description: 'Vente fictive de légumes', montant: 12, paye: false } })
    const ligne = await venteLue(v.id)
    expect(ligne.vu).toMatch(/^[0-9a-f]{32}$/)
    await prisma.venteManuelle.update({ where: { id: v.id }, data: { clientNom: 'Client fictif' } })
    const refus = await supprimer(supprimerVente, 'comptabilite/ventes-manuelles', v.id, ligne.vu)
    expect(refus.status).toBe(409)
    expect((await refus.json()).code).toBe('FICHE_CHANGEE')
    expect(await prisma.venteManuelle.count({ where: { id: v.id } })).toBe(1)
    expect((await supprimer(supprimerVente, 'comptabilite/ventes-manuelles', v.id, (await venteLue(v.id)).vu)).status).toBe(200)
  })

  it('sans empreinte (écran d’avant la mise à jour), la suppression passe comme avant', async () => {
    const d = await prisma.depenseManuelle.create({ data: { userId, date: new Date(), categorie: 'semences', description: 'Semences fictives', montant: 12, paye: false } })
    expect((await supprimer(supprimerDepense, 'comptabilite/depenses-manuelles', d.id)).status).toBe(200)
  })
})
