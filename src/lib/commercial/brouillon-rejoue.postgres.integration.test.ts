/**
 * Bons de livraison ouverts sur deux postes (fiches du 2026-12-31) : le réessai
 * d'une création ne remplace pas un brouillon modifié depuis, et l'émission
 * vaut pour le bon que l'écran montrait. Sur PostgreSQL ; seule l'identité est simulée.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const compte = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: async () => ({ error: null, session: { user: { id: compte.userId } } }) }))
import prisma from '@/lib/prisma'
import { DELETE as supprimerRoute, PATCH as agirRoute } from '@/app/api/comptabilite/documents/[id]/route'
import { creerDocument, modifierDocument } from '@/lib/commercial/service'
import { jourParis } from '@/lib/elevage/bilan-lait'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'

describe.skipIf(!active)('bon de livraison ouvert sur deux postes', () => {
  const comptes: string[] = []
  let clientId: number
  beforeAll(() => { process.env.GLEBA_ABONNEMENTS_ACTIFS = 'false' })
  beforeEach(async () => {
    compte.userId = randomUUID(); comptes.push(compte.userId)
    await prisma.user.create({ data: { id: compte.userId, email: `${compte.userId}@example.invalid` } })
    await prisma.exploitation.create({ data: { userId: compte.userId, raisonSociale: 'Ferme synthétique', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'franchise-293b', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue de test', codePostal: '64000', ville: 'Ville test', emailContact: 'qa@example.invalid' } })
    clientId = (await prisma.client.create({ data: { userId: compte.userId, nom: 'Client synthétique', adresse: '2 rue de test', codePostal: '64000', ville: 'Ville test' } })).id
  })
  afterAll(async () => { await prisma.user.deleteMany({ where: { id: { in: comptes } } }).catch(() => null); await prisma.$disconnect() })

  /** Le bon tel que le formulaire l'envoie : `kg` kilos à 3 € le kilo. */
  const contenu = (kg: number, notes = '') => ({
    type: 'livraison' as const, clientId, date: jourParis(new Date()), dateValidite: null, dateLivraison: null,
    objet: 'Bon synthétique', notes, categorieOperation: 'biens' as const, adresseLivraison: '',
    lignes: [{ description: 'Carottes synthétiques', quantite: kg, unite: 'kg', prixUnitaire: 3, tauxTVA: 0 as const }],
  })
  const lu = async (id: string) => {
    const d = await prisma.documentCommercial.findUniqueOrThrow({ where: { id }, include: { lignes: true } })
    return { version: d.version, statut: d.statut, total: d.totalTTC, kg: d.lignes[0].quantite, notes: d.notes }
  }
  const agir = (id: string, corps: object) => agirRoute(
    new NextRequest(`http://localhost/api/comptabilite/documents/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps) }),
    { params: Promise.resolve({ id }) },
  )

  // QA-39 : la réponse de la création perdue sur le téléphone, le bureau corrige 2 kg en 5 kg, le téléphone réessaie.
  it('le réessai d’une création ne remplace pas le brouillon corrigé depuis sur un autre poste', async () => {
    const cle = randomUUID()
    const cree = await creerDocument(compte.userId, cle, contenu(2))
    await modifierDocument(compte.userId, cree.id, contenu(5), cree.version)
    await expect(creerDocument(compte.userId, cle, contenu(2))).rejects.toThrow(/ce brouillon a été modifié depuis\. Rien n’est remplacé/)
    expect(await lu(cree.id)).toMatchObject({ version: 1, total: 15, kg: 5 })
    expect(await prisma.documentCommercial.count({ where: { userId: compte.userId } })).toBe(1)
  })

  it('répété à l’identique, il rend le même brouillon sans y toucher', async () => {
    const cle = randomUUID()
    const cree = await creerDocument(compte.userId, cle, contenu(2))
    const repris = await creerDocument(compte.userId, cle, contenu(2))
    expect(repris.id).toBe(cree.id)
    expect(await lu(cree.id)).toMatchObject({ version: 0, total: 6, kg: 2 })
    // Corrigé ailleurs, puis ce contenu-là renvoyé : c'est encore le brouillon actuel, rendu tel quel.
    await modifierDocument(compte.userId, cree.id, contenu(5), 0)
    expect((await creerDocument(compte.userId, cle, contenu(5))).id).toBe(cree.id)
    expect(await lu(cree.id)).toMatchObject({ version: 1, kg: 5 })
  })

  it('formulaire corrigé sur le même poste après la réponse perdue : le brouillon prend la dernière saisie', async () => {
    const cle = randomUUID()
    const cree = await creerDocument(compte.userId, cle, contenu(2))
    await creerDocument(compte.userId, cle, contenu(3, 'Livrer avant midi'))
    expect(await lu(cree.id)).toMatchObject({ version: 1, total: 9, kg: 3, notes: 'Livrer avant midi' })
  })

  // QA-38 : « Émettre » confirmé sur le téléphone à 6 €, pendant que le bureau passait le bon à 15 €.
  // Contre-relecture du 2026-12-31 : le bureau émet le bon pendant que le téléphone attend ; la correction du
  // téléphone, renvoyée avec la même clé, recevait 201 et se perdait sans un mot.
  it('émis entre-temps : le rejeu identique rend le bon, une correction est refusée et rien ne change', async () => {
    const cle = randomUUID()
    const cree = await creerDocument(compte.userId, cle, contenu(2))
    expect((await agir(cree.id, { action: 'emettre', versionLue: 0 })).status).toBe(200)
    const emis = await lu(cree.id)
    const repris = await creerDocument(compte.userId, cle, contenu(2))
    expect(repris.id).toBe(cree.id)
    await expect(creerDocument(compte.userId, cle, contenu(3))).rejects.toThrow(/premier envoi était bien enregistré.*n’est plus un brouillon/)
    expect(await lu(cree.id)).toEqual(emis)
    expect(await prisma.documentCommercial.count({ where: { userId: compte.userId } })).toBe(1)
  })

  // Contre-relecture du 2026-12-31 : « Supprimer ce brouillon ? » restée ouverte pendant que le bureau le corrigeait.
  it('la suppression confirmée sur l’ancienne version est refusée ; relue, ou sans version, elle passe', async () => {
    const supprimer = (id: string, corps?: object) => supprimerRoute(
      new NextRequest(`http://localhost/api/comptabilite/documents/${id}`, { method: 'DELETE', ...(corps ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps) } : {}) }),
      { params: Promise.resolve({ id }) },
    )
    const cree = await creerDocument(compte.userId, randomUUID(), contenu(2))
    await modifierDocument(compte.userId, cree.id, contenu(5), 0)
    const refus = await supprimer(cree.id, { versionLue: 0 })
    expect([refus.status, (await refus.json()).code]).toEqual([409, 'MODIFIE_AILLEURS'])
    expect((await lu(cree.id)).kg).toBe(5)
    expect((await supprimer(cree.id, { versionLue: 1 })).status).toBe(200)
    const autre = await creerDocument(compte.userId, randomUUID(), contenu(2))
    expect((await supprimer(autre.id)).status).toBe(200)
    expect(await prisma.documentCommercial.count({ where: { userId: compte.userId } })).toBe(0)
  })

  it('l’émission confirmée sur l’ancienne version est refusée ; sur la version relue, elle passe', async () => {
    const cree = await creerDocument(compte.userId, randomUUID(), contenu(2))
    await modifierDocument(compte.userId, cree.id, contenu(5), cree.version)
    const refus = await agir(cree.id, { action: 'emettre', versionLue: 0 })
    expect(refus.status).toBe(409)
    expect(await refus.json()).toMatchObject({ code: 'MODIFIE_AILLEURS', versionActuelle: 1 })
    expect(await lu(cree.id)).toMatchObject({ statut: 'brouillon', total: 15 })
    const emis = await agir(cree.id, { action: 'emettre', versionLue: 1 })
    expect(emis.status).toBe(200)
    expect((await lu(cree.id)).statut).toBe('emis')
  })

  it('sans version (écran d’avant la mise à jour), l’émission passe comme avant ; une version illisible est refusée', async () => {
    const cree = await creerDocument(compte.userId, randomUUID(), contenu(2))
    expect((await agir(cree.id, { action: 'emettre', versionLue: 'x' })).status).toBe(400)
    expect((await agir(cree.id, { action: 'emettre' })).status).toBe(200)
  })
})
