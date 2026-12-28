/**
 * Commandes des clients (#14) par leurs routes, sur PostgreSQL. Base jetable
 * uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const identite = vi.hoisted(() => ({ userId: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: identite.userId, acteurId: identite.userId, peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import prisma from '@/lib/prisma'
import { exportAccount, importAccount } from '@/lib/account-transfer'
import { GET as lister, POST as creer } from '@/app/api/planification/commandes/route'
import { GET as lire, PATCH as changer, PUT as modifier } from '@/app/api/planification/commandes/[id]/route'
import { agirSurDocument, creerDocument, modifierDocument, supprimerBrouillon } from '@/lib/commercial/service'
import type { ContenuDocument } from '@/lib/commercial/regles'
import { lundiDe } from './couverture'
import type { CommandeVue, TableauCommandes } from './service'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const API = 'http://localhost/api/planification/commandes'
const appel = (method: string, corps?: unknown, chemin = '') => new NextRequest(API + chemin, { method, ...(corps !== undefined && { body: JSON.stringify(corps) }) })
const de = (id: string) => ({ params: Promise.resolve({ id }) })
const jourDans = (jours: number) => new Date(Date.now() + jours * 86_400_000).toISOString().slice(0, 10)

describe.skipIf(!active)('commandes des clients', () => {
  let userId: string, clientId: number, especeId: string
  beforeEach(async () => {
    userId = randomUUID(); identite.userId = userId; especeId = `Navet-${userId}`
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    clientId = (await prisma.client.create({ data: { userId, nom: 'Restaurant fictif' } })).id
    await prisma.espece.create({ data: { id: especeId, nom: 'Navet', userId, type: 'legume', rendement: 2, uniteRendement: 'kg_m2' } })
  })
  afterAll(async () => { await prisma.$disconnect() })

  const contenu = (plus: object = {}) => ({ cle: randomUUID(), clientId, dateLivraison: jourDans(14), notes: '', lignes: [{ especeId, produit: '', quantite: 12, unite: 'kg' }], ...plus })
  const commander = async (plus: object = {}) => {
    const r = await creer(appel('POST', contenu(plus)))
    expect(r.status).toBe(201)
    return (await r.json()).data.id as string
  }
  const tableau = async (): Promise<TableauCommandes> => (await (await lister(appel('GET'))).json()).data
  const passees = async (): Promise<CommandeVue[]> => (await (await lister(appel('GET', undefined, '?historique=1'))).json()).data

  it('compte la récolte d’une culture créée et le stock vendable, pas le lot périmé', async () => {
    const planche = await prisma.planche.create({ data: { userId, nom: 'P1', largeur: 1, longueur: 4 } })
    const recolte = new Date(`${jourDans(14)}T12:00:00Z`)
    await prisma.culture.create({ data: { userId, especeId, plancheId: planche.id, longueur: 4, annee: recolte.getUTCFullYear(), datePlantation: new Date(`${jourDans(-30)}T12:00:00Z`), dateRecolte: recolte } })
    await commander()
    let t = await tableau()
    expect(t.semaines).toHaveLength(1)
    expect(t.semaines[0].lundi).toBe(lundiDe(jourDans(14)))
    // 4 m² à 2 kg/m² : 8 kg pour 12 commandés.
    expect(t.semaines[0].besoins[0]).toMatchObject({ nom: 'Navet', commande: 12, aConfirmer: 12, prevu: 8, manque: 4, verdict: 'manque' })
    expect(t.produits).toEqual([{ especeId, nom: 'Navet', unite: 'kg' }])

    const lot = { userId, especeId, date: new Date(`${jourDans(-1)}T12:00:00Z`), unite: 'kg', statut: 'en_stock' }
    await prisma.recolte.create({ data: { ...lot, quantite: 5 } })
    await prisma.recolte.create({ data: { ...lot, quantite: 50, datePeremption: new Date(`${jourDans(-2)}T12:00:00Z`) } })
    t = await tableau()
    expect(t.semaines[0].besoins[0]).toMatchObject({ garde: 5, manque: 0, verdict: 'si_garde' })
  })

  it('confirme, livre et rouvre ; une commande close ne se modifie plus et ne pèse plus', async () => {
    const id = await commander()
    expect((await changer(appel('PATCH', { statut: 'confirmee', versionLue: 0 }), de(id))).status).toBe(200)
    expect((await tableau()).semaines[0].besoins[0]).toMatchObject({ commande: 12, aConfirmer: 0 })
    // Écran resté ouvert ailleurs : refus, rien n'est écrasé.
    expect((await modifier(appel('PUT', { ...contenu(), versionLue: 0 }), de(id))).status).toBe(409)
    expect((await modifier(appel('PUT', { ...contenu({ lignes: [{ especeId: null, produit: 'Miel', quantite: 3, unite: 'piece' }] }), versionLue: 1 }), de(id))).status).toBe(200)
    expect((await tableau()).semaines[0]).toMatchObject({ besoins: [], commandes: [{ lignes: [{ produit: 'Miel', quantite: 3, unite: 'piece' }] }] })

    expect((await changer(appel('PATCH', { statut: 'livree', versionLue: 2 }), de(id))).status).toBe(200)
    expect((await tableau()).semaines).toEqual([])
    expect(await passees()).toMatchObject([{ id, statut: 'livree', clientNom: 'Restaurant fictif' }])
    expect((await modifier(appel('PUT', { ...contenu(), versionLue: 3 }), de(id))).status).toBe(409)
    expect((await changer(appel('PATCH', { statut: 'confirmee', versionLue: 3 }), de(id))).status).toBe(200)
    expect((await tableau()).semaines).toHaveLength(1)
  })

  it('étale une récolte longue et laisse à la boutique son stock', async () => {
    const planche = await prisma.planche.create({ data: { userId, nom: 'P1', largeur: 1, longueur: 4 } })
    const debut = new Date(`${lundiDe(jourDans(14))}T12:00:00Z`), fin = new Date(debut.getTime() + 27 * 86_400_000)
    await prisma.culture.create({ data: { userId, especeId, plancheId: planche.id, longueur: 4, annee: debut.getUTCFullYear(), datePlantation: new Date(`${jourDans(-30)}T12:00:00Z`), dateRecolte: debut, finRecolte: fin } })
    const lot = await prisma.recolte.create({ data: { userId, especeId, date: new Date(`${jourDans(-1)}T12:00:00Z`), unite: 'kg', statut: 'en_stock', quantite: 30 } })
    const boutique = await prisma.boutique.create({ data: { userId, slug: randomUUID(), nom: 'Boutique fictive' } })
    await prisma.produitBoutique.create({ data: { userId, boutiqueId: boutique.id, nom: 'Navet en ligne', prix: 3, unite: 'kg', recolteId: lot.id, stockDispo: 30 } })
    await commander()
    // 8 kg sur quatre semaines, et rien des 30 kg déjà proposés en ligne.
    expect((await tableau()).semaines[0].besoins[0]).toMatchObject({ prevu: 2, garde: 0, manque: 10, verdict: 'manque' })
  })

  it('un envoi rejoué ne crée pas une seconde commande', async () => {
    const corps = contenu()
    const ids = await Promise.all([1, 2].map(async () => (await (await creer(appel('POST', corps))).json()).data.id))
    expect(ids[0]).toBe(ids[1])
    expect(await prisma.commandeClient.count({ where: { userId } })).toBe(1)
  })

  const exploitation = () => prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
  const bonLibre = (quantite: number, client = clientId): ContenuDocument => ({
    type: 'livraison', clientId: client, date: jourDans(0), dateValidite: null, dateLivraison: jourDans(0), objet: 'Navets', notes: '', adresseLivraison: '', categorieOperation: 'biens',
    lignes: [{ description: 'Navet', quantite, unite: 'kg', articleStockType: null, articleStockId: null, prixUnitaire: 2, tauxTVA: 5.5 }],
  })

  // Fiche du 2026-12-27 : livrer le bon du client B soldait la commande du client A.
  it('un bon garde le client de sa commande, à la création, à la correction et à la livraison', async () => {
    await exploitation()
    const autre = (await prisma.client.create({ data: { userId, nom: 'Autre client' } })).id
    const id = await commander({ dateLivraison: jourDans(0) })
    await expect(creerDocument(userId, randomUUID(), bonLibre(12, autre), { id })).rejects.toThrow(/reste à son nom/)
    const bon = await creerDocument(userId, randomUUID(), bonLibre(12), { id })
    await expect(modifierDocument(userId, bon.id, bonLibre(12, autre))).rejects.toThrow(/reste à son nom/)
    await expect(modifierDocument(userId, bon.id, bonLibre(12))).resolves.toMatchObject({ clientId })
    // Bon établi avant ce refus : il se livre, mais ne solde pas la commande d'un autre.
    await prisma.documentCommercial.update({ where: { id: bon.id }, data: { clientId: autre, clientNom: 'Autre client' } })
    await agirSurDocument(userId, bon.id, 'emettre')
    await agirSurDocument(userId, bon.id, 'livrer', jourDans(0))
    expect((await tableau()).semaines[0].commandes).toMatchObject([{ id, statut: 'a_confirmer', bon: null }])
  })

  // Fiche du 2026-12-27 : passée de 3 à 30 kg, la commande se fermait sur un bon de 3 kg.
  it('un bon en cours fige le client et les quantités de la commande, pas sa date', async () => {
    await exploitation()
    const lignes = (quantite: number) => [{ especeId, produit: '', quantite, unite: 'kg' }]
    const id = await commander({ lignes: lignes(3) })
    const bon = await creerDocument(userId, randomUUID(), bonLibre(3), { id, version: 0 })
    const changee = async (plus: object) => { const r = await modifier(appel('PUT', { ...contenu(plus) }), de(id)); return { status: r.status, error: (await r.json()).error as string | undefined } }
    expect(await changee({ lignes: lignes(30) })).toMatchObject({ status: 409, error: expect.stringContaining('en brouillon') })
    await agirSurDocument(userId, bon.id, 'emettre')
    expect(await changee({ lignes: lignes(30) })).toMatchObject({ status: 409, error: expect.stringMatching(/BL-\d{4}-\d+ est déjà émis/) })
    expect(await changee({ lignes: lignes(3), dateLivraison: jourDans(21), notes: 'Sonner deux fois' })).toMatchObject({ status: 200 })
    await agirSurDocument(userId, bon.id, 'annuler')
    expect(await changee({ lignes: lignes(30) })).toMatchObject({ status: 200 })
    // Bon préparé sur l'écran d'avant la correction : refusé.
    await expect(creerDocument(userId, randomUUID(), bonLibre(3), { id, version: 0 })).rejects.toThrow(/a changé/)
  })

  it('un bon qui livre moins que la commande demande confirmation avant de la clore', async () => {
    await exploitation()
    const id = await commander({ dateLivraison: jourDans(0) })
    const bon = await creerDocument(userId, randomUUID(), bonLibre(5), { id })
    await agirSurDocument(userId, bon.id, 'emettre')
    const refus = await agirSurDocument(userId, bon.id, 'livrer', jourDans(0)).catch((e) => e)
    expect(refus).toMatchObject({ status: 422, code: 'COMMANDE_PARTIELLE', message: expect.stringContaining('il manque 7 kg') })
    expect((await tableau()).semaines[0].commandes).toMatchObject([{ id, bon: { statut: 'emis' } }])
    await agirSurDocument(userId, bon.id, 'livrer', jourDans(0), { commandePartielle: true })
    expect(await passees()).toMatchObject([{ id, statut: 'livree' }])
    await expect(creerDocument(userId, randomUUID(), bonLibre(7), { id })).rejects.toThrow(/déjà livrée/)
  })

  it('un seul bon par commande, et le bon livré la clôt en sortant le stock', async () => {
    await prisma.exploitation.create({ data: { userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    const lot = await prisma.recolte.create({ data: { userId, especeId, date: new Date(`${jourDans(-1)}T12:00:00Z`), unite: 'kg', statut: 'en_stock', quantite: 20 } })
    const id = await commander({ dateLivraison: jourDans(0) })
    await changer(appel('PATCH', { statut: 'confirmee', versionLue: 0 }), de(id))
    const bon: ContenuDocument = {
      type: 'livraison', clientId, date: jourDans(0), dateValidite: null, dateLivraison: jourDans(0), objet: 'Navets', notes: '', adresseLivraison: '', categorieOperation: 'biens',
      lignes: [{ description: 'Navet', quantite: 12, unite: 'kg', articleStockType: 'recolte', articleStockId: String(lot.id), prixUnitaire: 2, tauxTVA: 5.5 }],
    }
    const premier = await creerDocument(userId, randomUUID(), bon, { id })
    expect((await tableau()).semaines[0].commandes[0].bon).toMatchObject({ id: premier.id, statut: 'brouillon' })
    await expect(creerDocument(userId, randomUUID(), bon, { id })).rejects.toThrow(/déjà son bon/)
    // Brouillon supprimé : la commande peut en préparer un autre.
    await supprimerBrouillon(userId, premier.id)
    expect((await tableau()).semaines[0].commandes[0].bon).toBeNull()
    const second = await creerDocument(userId, randomUUID(), bon, { id })
    await agirSurDocument(userId, second.id, 'emettre')
    await agirSurDocument(userId, second.id, 'livrer', jourDans(0))
    expect((await tableau()).semaines).toEqual([])
    expect(await passees()).toMatchObject([{ id, statut: 'livree', bon: { id: second.id, statut: 'livre' } }])
    expect((await prisma.recolte.findUniqueOrThrow({ where: { id: lot.id } })).stockDisponibleCommercial).toBe(8)
    // La commande d'une autre exploitation ne se rattache pas.
    await expect(creerDocument(randomUUID(), randomUUID(), bon, { id })).rejects.toThrow(/introuvable/)
  })

  it('refuse une saisie incomplète et tout ce qui vient d’une autre exploitation', async () => {
    expect((await (await creer(appel('POST', contenu({ clientId: undefined })))).json()).error).toBe('Choisissez un client')
    for (const faux of [{ lignes: [{ especeId, produit: '', unite: 'kg' }] }, { dateLivraison: '2027-02-30' }, { lignes: [] }, { lignes: [{ especeId, produit: '', quantite: 0, unite: 'kg' }] }, { lignes: [{ especeId: null, produit: ' ', quantite: 1, unite: 'kg' }] }]) {
      const r = await creer(appel('POST', contenu(faux)))
      expect(r.status).toBe(400)
      expect((await r.json()).error).toMatch(/^[A-ZÀ-Ý]/)
    }
    const id = await commander()
    const voisin = randomUUID()
    await prisma.user.create({ data: { id: voisin, email: `${voisin}@example.invalid` } })
    identite.userId = voisin
    expect((await lire(appel('GET'), de(id))).status).toBe(404)
    expect((await changer(appel('PATCH', { statut: 'annulee' }), de(id))).status).toBe(404)
    expect((await creer(appel('POST', contenu()))).status).toBe(400)
    const sien = (await prisma.client.create({ data: { userId: voisin, nom: 'Autre' } })).id
    // Espèce privée d'un autre compte : traitée comme inexistante.
    expect((await creer(appel('POST', contenu({ clientId: sien })))).status).toBe(400)
    expect(await prisma.commandeClient.count({ where: { userId: voisin } })).toBe(0)
  })

  it('garde le nom du client supprimé, et suit la sauvegarde du compte', async () => {
    const id = await commander()
    const sauvegarde = await exportAccount(userId)
    await prisma.client.delete({ where: { id: clientId } })
    expect((await (await lire(appel('GET'), de(id))).json()).data).toMatchObject({ clientId: null, clientNom: 'Restaurant fictif' })

    // Reprise sur une autre instance : l'original n'y est pas.
    await prisma.user.delete({ where: { id: userId } })
    await prisma.espece.deleteMany({ where: { id: especeId } })
    const copie = randomUUID()
    await prisma.user.create({ data: { id: copie, email: `${copie}@example.invalid` } })
    await importAccount(copie, JSON.parse(JSON.stringify(sauvegarde)))
    const reprise = await prisma.commandeClient.findFirstOrThrow({ where: { userId: copie }, include: { lignes: true, client: true } })
    expect(reprise.client).toMatchObject({ userId: copie, nom: 'Restaurant fictif' })
    expect(reprise.lignes).toMatchObject([{ produit: 'Navet', quantite: 12, unite: 'kg' }])
  })
})
