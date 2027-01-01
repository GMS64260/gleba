/**
 * Fiches QA-132 et QA-133 : lait d'une fabrication déjà vendue, et poids d'une
 * vente à la pièce. Scénarios joués par les routes sur PostgreSQL. Base jetable uniquement.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { DELETE as supprimerTraite, GET as lireTraites, PATCH as corrigerTraite, POST as saisirTraite } from '@/app/api/elevage/collectes-lait/route'
import { GET as economieLait } from '@/app/api/elevage/economie-lait/route'
import { DELETE as supprimerFromage, POST as fabriquer } from '@/app/api/elevage/lots-fromage/route'
import { DELETE as annulerVente, POST as vendre } from '@/app/api/elevage/ventes/route'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'

const JOUR = '2026-10-20'
async function jouer(route: (r: NextRequest) => Promise<Response>, chemin: string, methode: string, corps?: object) {
  const r = await route(new NextRequest(`http://localhost/api/elevage/${chemin}`, {
    method: methode, ...(corps ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) } : {}),
  }))
  return { statut: r.status, corps: await r.json() }
}
/** Douze litres par traite pour une seule chèvre : le volume inhabituel est déjà confirmé. */
const corriger = (corps: object) => jouer(corrigerTraite, 'collectes-lait', 'PATCH', { confirmerVolumeInhabituel: true, ...corps })
async function troupeau() {
  const userId = await creerFerme()
  const espece = await prisma.especeAnimale.create({ data: { id: `chevre_${randomUUID().slice(0, 8)}`, nom: 'Chèvre', type: 'mammifere_petit', production: 'lait' } })
  const animal = await prisma.animal.create({ data: { userId, especeAnimaleId: espece.id, nom: 'Rosalie', sexe: 'femelle', dateNaissance: new Date('2022-03-01') } })
  return { userId, animalId: animal.id }
}
/** Deux traites de 12,5 et 10,2 L, transformées en dix fromages de 2,5 kg au total. */
async function fabrication() {
  const ferme = await troupeau()
  const traites: string[] = []
  for (const [traite, quantiteLitres] of [['Matin', 12.5], ['Soir', 10.2]] as const) {
    const r = await jouer(saisirTraite, 'collectes-lait', 'POST', { date: JOUR, traite, animalId: ferme.animalId, quantiteLitres, confirmerVolumeInhabituel: true })
    expect(r.statut).toBe(201)
    traites.push(r.corps.data.id)
  }
  const r = await jouer(fabriquer, 'lots-fromage', 'POST', { dateFabrication: JOUR, typeFromage: 'Crottin', volumeLaitUtiliseL: 22.7, nbPieces: 10, poidsTotalKg: 2.5, collecteIds: traites })
  expect(r.statut).toBe(201)
  await prisma.lotFromage.update({ where: { id: r.corps.data.id }, data: { etat: 'pret' } })
  return { ...ferme, matin: traites[0], soir: traites[1], lotId: r.corps.data.id as string, numero: r.corps.data.numeroLot as string }
}
async function vente(lotFromageId: string, quantite: number, unite: string, prixUnitaire: number) {
  const r = await jouer(vendre, 'ventes', 'POST', { date: '2026-10-25', type: 'fromage', quantite, unite, prixUnitaire, paye: false, lotFromageId })
  expect(r.statut).toBe(201)
  return r.corps.data.id as number
}
const annuler = async (id: number) => expect((await jouer(annulerVente, `ventes?id=${id}`, 'DELETE')).statut).toBe(200)
const lot = (id: string) => prisma.lotFromage.findUniqueOrThrow({ where: { id } })
const traite = (id: string) => prisma.collecteLait.findUniqueOrThrow({ where: { id } })

describe.skipIf(!BASE_JETABLE)('QA-132 : volume d’une traite déjà dans un fromage', () => {
  afterAll(async () => { await prisma.$disconnect() })

  it('un fromage aux ventes annulées dit pourquoi il est figé, et son lait se rectifie avec la traite', async () => {
    const f = await fabrication()
    await annuler(await vente(f.lotId, 4, 'pièce', 3.65))
    await annuler(await vente(f.lotId, 0.5, 'kg', 14.6))
    expect(await prisma.mouvementFromage.count({ where: { lotFromageId: f.lotId } })).toBe(0)

    // Sans rectification demandée, rien ne bouge, et la consigne est praticable.
    const seul = await corriger({ id: f.matin, quantiteLitres: 10 })
    expect([seul.statut, seul.corps.code]).toEqual([409, 'COLLECTE_DEJA_TRANSFORMEE'])
    expect(seul.corps.error).toContain(f.numero)
    expect(seul.corps.error).toContain('ne se supprime plus')
    expect(seul.corps.error).toContain('Corriger le volume')
    const saisie = await jouer(saisirTraite, 'collectes-lait', 'POST', { date: JOUR, traite: 'Matin', animalId: f.animalId, quantiteLitres: 10, confirmerVolumeInhabituel: true })
    expect([saisie.statut, saisie.corps.code]).toEqual([409, 'COLLECTE_DEJA_TRANSFORMEE'])
    const suppression = await jouer(supprimerFromage, `lots-fromage?id=${f.lotId}`, 'DELETE')
    expect(suppression.statut).toBe(409)
    expect(suppression.corps.error).toContain('même annulées')
    expect(suppression.corps.error).toContain('Corriger le volume')
    expect((await jouer(supprimerTraite, `collectes-lait?id=${f.matin}`, 'DELETE')).corps.error).toContain('ne se supprime donc pas')

    // L'écran lit ce qu'il montre, puis l'envoie avec la correction.
    const lue = (await jouer(lireTraites, `collectes-lait?from=${JOUR}&to=${JOUR}`, 'GET')).corps.data.find((c: { id: string }) => c.id === f.matin)
    expect(lue.lotFromage).toMatchObject({ numeroLot: f.numero, verrouille: true })
    const demande = { id: f.matin, quantiteLitres: 10, rectifierFromage: { quantiteLitres: Number(lue.quantiteLitres), volumeLaitUtiliseL: Number(lue.lotFromage.volumeLaitUtiliseL) } }
    const corrige = await corriger(demande)
    expect([corrige.statut, corrige.corps.fromageRectifie]).toEqual([200, { numeroLot: f.numero, avant: 22.7, apres: 20.2 }])
    const [t, l] = [await traite(f.matin), await lot(f.lotId)]
    expect([Number(t.quantiteLitres), t.lotFromageId]).toEqual([10, f.lotId])
    expect([Number(l.volumeLaitUtiliseL), l.nbPieces, Number(l.poidsTotalKg), l.etat]).toEqual([20.2, 10, 2.5, 'pret'])
    for (const notes of [t.notes, l.notes]) expect(notes).toMatch(/de 12,5 L à 10 L.*de 22,7 L à 20,2 L/)
    // L'historique reste entier.
    expect(await prisma.venteProduit.count({ where: { lotFromageId: f.lotId, annule: true } })).toBe(2)

    // Réponse perdue puis renvoyée : une seule correction, une seule trace.
    expect((await corriger(demande)).statut).toBe(200)
    expect(Number((await lot(f.lotId)).volumeLaitUtiliseL)).toBe(20.2)
    expect((await traite(f.matin)).notes).toBe(t.notes)
  })

  it('une correction lue avant une autre est refusée, et seule la quantité se rectifie', async () => {
    const f = await fabrication()
    await vente(f.lotId, 1, 'pièce', 3.65)
    const vue = { quantiteLitres: 12.5, volumeLaitUtiliseL: 22.7 }
    expect((await corriger({ id: f.soir, quantiteLitres: 10, rectifierFromage: { ...vue, quantiteLitres: 10.2 } })).statut).toBe(200)
    const perime = await corriger({ id: f.matin, quantiteLitres: 11, rectifierFromage: vue })
    expect([perime.statut, perime.corps.code]).toEqual([409, 'FICHE_CHANGEE'])
    expect([Number((await traite(f.matin)).quantiteLitres), Number((await lot(f.lotId)).volumeLaitUtiliseL)]).toEqual([12.5, 22.5])
    for (const autre of [{ date: '2026-10-19' }, { traite: 'Unique' }, { lotFromageId: null }]) {
      const r = await corriger({ id: f.matin, quantiteLitres: 11, ...autre, rectifierFromage: { ...vue, volumeLaitUtiliseL: 22.5 } })
      expect([r.statut, r.corps.code]).toEqual([409, 'COLLECTE_DEJA_TRANSFORMEE'])
      expect(r.corps.error).toContain('figés')
    }
    expect(Number((await traite(f.matin)).quantiteLitres)).toBe(12.5)
  })

  it('une fabrication sans vente se supprime encore, et la consigne le dit', async () => {
    const f = await fabrication()
    const refus = await corriger({ id: f.matin, date: '2026-10-19' })
    expect(refus.corps.error).toContain('sans vente ni sortie de cave')
    expect(refus.corps.error).toContain('Supprimez d’abord cette fabrication')
    expect((await jouer(supprimerFromage, `lots-fromage?id=${f.lotId}`, 'DELETE')).statut).toBe(200)
    expect((await corriger({ id: f.matin, quantiteLitres: 10 })).statut).toBe(200)
  })

  it('une ancienne fabrication garde l’écart déclaré avec ses traites', async () => {
    const f = await fabrication()
    // 5 L achetés en plus des traites, déclarés avant le contrôle du volume.
    await prisma.lotFromage.update({ where: { id: f.lotId }, data: { volumeLaitUtiliseL: 27.7, notes: 'Lait du voisin' } })
    const r = await corriger({ id: f.matin, quantiteLitres: 10, rectifierFromage: { quantiteLitres: 12.5, volumeLaitUtiliseL: 27.7 } })
    expect(r.corps.fromageRectifie).toMatchObject({ avant: 27.7, apres: 25.2 })
    expect((await lot(f.lotId)).notes).toMatch(/^Lait du voisin · Volume corrigé/)
  })
})

describe.skipIf(!BASE_JETABLE)('QA-133 : poids d’une vente à la pièce', () => {
  const crottin = async () => (await jouer(economieLait, 'economie-lait?annee=2026', 'GET')).corps.fromages.find((f: { type: string }) => f.type === 'Crottin')

  it('reste estimé quand une vente à la coupe a précédé la vente à la pièce', async () => {
    const f = await fabrication()
    const pieces = await vente(f.lotId, 4, 'pièce', 3.65)
    expect(await crottin()).toMatchObject({ kgVendus: 1, prixMoyenKg: 14.6, poidsVenduEstime: true })
    await annuler(pieces)

    const coupe = await vente(f.lotId, 1, 'kg', 14.6)
    expect(await crottin()).toMatchObject({ kgVendus: 1, prixMoyenKg: 14.6, poidsVenduEstime: false })
    await vente(f.lotId, 4, 'pièce', 3.65)
    await annuler(coupe)
    // Le mouvement porte un poids, calculé par Gleba : ce n'est pas une pesée.
    expect(Number((await prisma.mouvementFromage.findFirstOrThrow({ where: { lotFromageId: f.lotId } })).poidsKg)).toBeGreaterThan(0)
    expect(await crottin()).toMatchObject({ ca: 14.6, poidsVenduEstime: true })
  })
})
