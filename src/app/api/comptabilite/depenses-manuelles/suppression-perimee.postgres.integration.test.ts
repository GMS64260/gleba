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
import { DELETE as supprimerVente, PATCH as corrigerVente, POST as creerVente } from '@/app/api/comptabilite/ventes-manuelles/route'
import { DELETE as retirerPartage, PUT as partager } from '@/app/api/comptabilite/depenses/[id]/repartition/route'
import { DELETE as supprimerDepense, PATCH as corrigerDepense, POST as creerDepense } from './route'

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

  // Fiche du 2027-01-01 : « Payé » préparé sur 18 € affichés, montant porté à 26 € au bureau ; le pointage soldait 26 €.
  it.each([
    ['dépense', corrigerDepense, 'comptabilite/depenses-manuelles', () => prisma.depenseManuelle.create({ data: { userId, date: new Date(), categorie: 'semences', description: 'Semences fictives', montant: 18, paye: false } }), depenseLue, (id: number) => prisma.depenseManuelle.findUniqueOrThrow({ where: { id } })],
    ['vente', corrigerVente, 'comptabilite/ventes-manuelles', () => prisma.venteManuelle.create({ data: { userId, date: new Date(), categorie: 'legumes', description: 'Vente fictive de légumes', montant: 18, paye: false } }), venteLue, (id: number) => prisma.venteManuelle.findUniqueOrThrow({ where: { id } })],
  ] as const)('%s : un règlement confirmé sur l’ancien montant ne solde pas le nouveau', async (_nom, route, chemin, creer, lue, relire) => {
    const { id } = await creer(), ouverte = await lue(id)
    const corriger = (corps: object, vu?: string) => route(new NextRequest(vu === undefined ? `http://localhost/api/${chemin}` : avecEtatVu(`http://localhost/api/${chemin}`, vu), { method: 'PATCH', body: JSON.stringify({ id, ...corps }) }))
    expect((await corriger({ montant: 26 }, ouverte.vu)).status).toBe(200)
    const refus = await corriger({ paye: true, modeReglement: 'Virement' }, ouverte.vu)
    expect([refus.status, await refus.json()]).toEqual([409, expect.objectContaining({ code: 'FICHE_CHANGEE', error: expect.stringContaining('rien n’a été enregistré') })])
    expect(await relire(id)).toMatchObject({ montant: 26, paye: false, modeReglement: null })
    // Relue à 26 €, le même geste passe ; sans empreinte (assistant, écran d'avant), comme avant.
    expect((await corriger({ paye: true, modeReglement: 'Virement' }, (await lue(id)).vu)).status).toBe(200)
    expect(await relire(id)).toMatchObject({ montant: 26, paye: true, modeReglement: 'Virement' })
    expect((await corriger({ description: 'Note' })).status).toBe(200)
  })

  // Fiche du 2027-01-01 : retirer le partage 60 / 40 resté ouvert supprimait celui à 25 / 75 fait entre-temps.
  it('partage : le retrait et le remplacement valent pour le partage que la fenêtre montrait', async () => {
    const d = await prisma.depenseManuelle.create({ data: { userId, date: new Date(), categorie: 'autre', description: 'Charge fictive', montant: 100, paye: false, comptable: true, module: 'potager' } })
    const contexte = { params: Promise.resolve({ id: String(d.id) }) }, adresse = `http://localhost/api/comptabilite/depenses/${d.id}/repartition`
    const poser = (potager: number, vu?: string) => partager(new NextRequest(vu === undefined ? adresse : avecEtatVu(adresse, vu), { method: 'PUT', body: JSON.stringify({ base: 'pourcentage', parts: [{ atelier: 'potager', valeur: potager }, { atelier: 'verger', valeur: 100 - potager }], du: `${annee}-01-01`, au: `${annee}-12-31`, motif: 'Essai' }) }), contexte)
    const retirer = (vu?: string) => retirerPartage(new NextRequest(vu === undefined ? `${adresse}?motif=Erreur` : avecEtatVu(`${adresse}?motif=Erreur`, vu), { method: 'DELETE' }), contexte)
    const actif = () => prisma.repartitionCharge.findFirst({ where: { userId, depenseId: d.id, remplaceeLe: null } })
    expect((await poser(60, 'aucun')).status).toBe(200)
    const ouvert = (await actif())!
    expect((await poser(25, ouvert.id)).status).toBe(200)
    const actuel = (await actif())!
    for (const reponse of [await retirer(ouvert.id), await poser(50, ouvert.id), await poser(50, 'aucun')]) {
      expect([reponse.status, (await reponse.json()).code]).toEqual([409, 'FICHE_CHANGEE'])
    }
    expect(await actif()).toMatchObject({ id: actuel.id, remplaceeMotif: null })
    expect((await retirer(actuel.id)).status).toBe(200)
    expect(await actif()).toBeNull()
    // Déjà retiré ailleurs : la fenêtre restée ouverte l'apprend, sans nouvelle suppression.
    expect((await (await retirer(actuel.id)).json()).code).toBe('FICHE_CHANGEE')
  })

  // Fiche du 2027-01-01 : un virement daté du 10 refusé dans Règlements, accepté par « Payé », neuf jours d'avance au FEC.
  it.each([
    ['dépense', creerDepense, corrigerDepense, 'comptabilite/depenses-manuelles', { categorie: 'semences', tauxTVA: 20 }],
    ['vente', creerVente, corrigerVente, 'comptabilite/ventes-manuelles', { categorie: 'legumes', tauxTVA: 5.5 }],
  ] as const)('%s datée d’un jour à venir : elle ne se dit pas déjà réglée', async (_nom, creer, corriger, chemin, champs) => {
    const jour = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
    const envoyer = async (route: (r: NextRequest) => Promise<Response>, method: string, corps: object) => { const r = await route(new NextRequest(`http://localhost/api/${chemin}`, { method, body: JSON.stringify(corps) })); const j = await r.json(); return { statut: r.status, champ: j.champ as string | undefined, id: (j.data?.id ?? j.id) as number } }
    const base = { description: 'Écriture fictive', montant: 13.67, module: 'potager', modeReglement: null, ...champs }
    expect(await envoyer(creer, 'POST', { ...base, date: jour(9), paye: true })).toMatchObject({ statut: 400, champ: 'paye' })
    const { statut, id } = await envoyer(creer, 'POST', { ...base, date: jour(9), paye: false })
    expect(statut).toBe(201)
    expect(await envoyer(corriger, 'PATCH', { id, paye: true, modeReglement: 'Virement' })).toMatchObject({ statut: 400, champ: 'paye' })
    // Une note se corrige ; ramenée à aujourd'hui, l'écriture se règle ; payée, elle ne repart pas dans le futur.
    expect((await envoyer(corriger, 'PATCH', { id, notes: 'Facture reçue' })).statut).toBe(200)
    expect((await envoyer(corriger, 'PATCH', { id, date: jour(0), paye: true, modeReglement: 'Virement' })).statut).toBe(200)
    expect(await envoyer(corriger, 'PATCH', { id, date: jour(9) })).toMatchObject({ statut: 400, champ: 'paye' })
  })
})
