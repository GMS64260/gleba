/**
 * Lot de récolte corrigé pendant qu'un document ou une transformation le désigne (voisines de la fiche du 2027-01-01 :
 * « 2,5 kg de radis » vendus en poireaux). Le lien ne porte qu'un numéro : le bon livrait les poireaux sous le nom et
 * au prix des radis, et le « jus d'orange » sortait des mangues. Sur PostgreSQL, par les routes.
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, acteurId: auth.id, peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import db from '@/lib/prisma'
import { PUT as CORRIGER_LEGUME } from '@/app/api/recoltes/[id]/route'
import { PUT as CORRIGER_FRUIT } from '@/app/api/arbres/recoltes/[id]/route'
import { POST as TRANSFORMER } from '@/app/api/arbres/transformations/route'
import { bloquerLot, leverBlocage } from '@/lib/blocage/blocage.server'
import { aujourdhuiPiece } from '@/lib/facture-regles'
import { chargerCatalogueStock } from './catalogue-stock'
import { contenuDocumentSchema, type ContenuDocument } from './regles'
import { agirSurDocument, convertirEnLivraison, creerDocument, modifierDocument, supprimerBrouillon } from './service'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const comptes: string[] = []
const jour = (n = 0) => aujourdhuiPiece(new Date(Date.now() + n * 86_400_000))
const midi = (n = 0) => new Date(`${jour(n)}T12:00:00Z`)
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
const req = (method: string, corps: object) => new NextRequest('http://localhost/api/essai', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps) })
const lire = async (r: Response, statut = 200) => { const c = await r.json(); expect(r.status, JSON.stringify(c)).toBe(statut); return c }

describe.skipIf(!active)('lot corrigé alors qu’un document ou une transformation le désigne', () => {
  let clientId: number, radis: string, poireau: string
  beforeEach(async () => {
    auth.id = randomUUID(); comptes.push(auth.id)
    radis = `radis-${auth.id.slice(0, 8)}`; poireau = `poireau-${auth.id.slice(0, 8)}`
    await db.user.create({ data: { id: auth.id, email: `${auth.id}@example.invalid` } })
    await db.exploitation.create({ data: { userId: auth.id, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    await db.espece.createMany({ data: [{ id: radis, nom: 'Radis fictif', userId: auth.id }, { id: poireau, nom: 'Poireau fictif', userId: auth.id }] })
    clientId = (await db.client.create({ data: { userId: auth.id, nom: 'Restaurant fictif' } })).id
  })
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: comptes } } }).catch(() => null); await db.$disconnect() })

  const culture = (especeId: string) => db.culture.create({ data: { userId: auth.id, especeId, annee: Number(jour().slice(0, 4)), dateSemis: midi(-60), semisFait: true, dateRecolte: midi(-2), recolteFaite: true } })
  const lotDeRadis = async () => {
    const origine = await culture(radis), cible = await culture(poireau)
    const lot = await db.recolte.create({ data: { userId: auth.id, especeId: radis, cultureId: origine.id, quantite: 2.5, unite: 'kg', date: midi(-1) } })
    const ranger = (statut?: number) => CORRIGER_LEGUME(req('PUT', { cultureId: cible.id, especeId: poireau }), params(lot.id)).then((r) => lire(r, statut))
    return { lot, ranger }
  }
  const document = (type: 'devis' | 'livraison', articleStockType: 'recolte' | 'fruit' | 'boutique', id: number, plus: object = {}): ContenuDocument => contenuDocumentSchema.parse({
    type, clientId, date: jour(), dateValidite: type === 'devis' ? jour(30) : null, dateLivraison: jour(), objet: 'Légumes', categorieOperation: 'biens',
    lignes: [{ description: 'Radis fictif', quantite: 2.5, unite: 'kg', prixUnitaire: 4, tauxTVA: 5.5, articleStockType, articleStockId: String(id), ...plus }],
  })

  it('stock corrigé entre son choix et l’enregistrement : le document est refusé et nomme le produit du moment', async () => {
    const { lot, ranger } = await lotDeRadis()
    const nomDuLot = async () => (await chargerCatalogueStock(auth.id)).find((a) => a.type === 'recolte' && a.id === String(lot.id))!.nom
    const articleNom = await nomDuLot()
    await ranger()
    for (const type of ['devis', 'livraison'] as const) {
      await expect(creerDocument(auth.id, randomUUID(), document(type, 'recolte', lot.id, { articleNom }))).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/« Radis fictif ».*c’est maintenant « Poireau fictif ».*Rien n’est enregistré/) })
    }
    expect(await db.documentCommercial.count({ where: { userId: auth.id } })).toBe(0)
    // Choisi à nouveau, le stock passe ; le nom lu ne s'enregistre pas avec la ligne.
    const bon = await creerDocument(auth.id, randomUUID(), document('livraison', 'recolte', lot.id, { description: 'Poireau fictif', articleNom: await nomDuLot() }))
    expect(bon.lignes).toMatchObject([{ description: 'Poireau fictif', articleStockId: String(lot.id) }])
    // Un brouillon rouvert, qui n'a pas relu le nom, s'enregistre comme avant.
    await modifierDocument(auth.id, bon.id, document('livraison', 'recolte', lot.id, { description: 'Poireaux en botte' }), bon.version)
  })

  it('sur un bon ou un devis encore à livrer, la récolte ne change pas d’espèce ; retirée du document, elle se corrige', async () => {
    const { lot, ranger } = await lotDeRadis()
    const avant = await db.recolte.findUniqueOrThrow({ where: { id: lot.id } })
    const bon = await creerDocument(auth.id, randomUUID(), document('livraison', 'recolte', lot.id))
    expect((await ranger(409)).error).toMatch(/le brouillon de bon de livraison de Restaurant fictif/)
    const emis = await agirSurDocument(auth.id, bon.id, 'emettre')
    expect((await ranger(409)).error).toContain(`le bon de livraison ${emis.numero} de Restaurant fictif`)
    expect(await db.recolte.findUniqueOrThrow({ where: { id: lot.id } })).toEqual(avant)
    // Le reste de la fiche se corrige toujours.
    await lire(await CORRIGER_LEGUME(req('PUT', { notes: 'Calibre vérifié' }), params(lot.id)))
    await agirSurDocument(auth.id, bon.id, 'annuler')

    const devis = await creerDocument(auth.id, randomUUID(), document('devis', 'recolte', lot.id))
    expect((await ranger(409)).error).toContain('le brouillon de devis de Restaurant fictif')
    await supprimerBrouillon(auth.id, devis.id)
    await ranger()
    expect(await db.recolte.findUniqueOrThrow({ where: { id: lot.id } })).toMatchObject({ especeId: poireau })
  })

  it('fruits : même règle sur le bon, et la transformation vaut pour les lots affichés', async () => {
    const planter = (nom: string, espece: string) => db.arbre.create({ data: { userId: auth.id, nom, type: 'fruitier', espece, posX: 0, posY: 0 } })
    const oranger = await planter('Oranger fictif', 'Oranger'), autreOranger = await planter('Oranger voisin', 'Oranger'), manguier = await planter('Manguier fictif', 'Manguier')
    const lot = await db.recolteArbre.create({ data: { userId: auth.id, arbreId: oranger.id, date: midi(-1), quantite: 10, numLot: 'LOT-FICTIF', especeSnapshot: 'Oranger' } })
    const ranger = (arbreId: number, statut = 200) => CORRIGER_FRUIT(req('PUT', { arbreId }), params(lot.id)).then((r) => lire(r, statut))

    const bon = await creerDocument(auth.id, randomUUID(), document('livraison', 'fruit', lot.id, { description: 'Oranger · Oranger fictif' }))
    expect((await ranger(manguier.id, 409)).error).toMatch(/le brouillon de bon de livraison/)
    // Un autre arbre du même fruit ne change ni le nom vendu ni le prix.
    await ranger(autreOranger.id)
    // Fiche de l'arbre corrigée depuis la pesée : le lot garde son étiquette, et c'est elle que le bon a vendue.
    await db.arbre.update({ where: { id: autreOranger.id }, data: { espece: 'Manguier' } })
    const reprendre = () => CORRIGER_FRUIT(req('PUT', { reprendreIdentite: true }), params(lot.id))
    expect((await lire(await reprendre(), 409)).error).toMatch(/le brouillon de bon de livraison/)
    expect((await ranger(manguier.id, 409)).error).toMatch(/le brouillon de bon de livraison/)
    await ranger(oranger.id)
    expect(await db.recolteArbre.findUniqueOrThrow({ where: { id: lot.id } })).toMatchObject({ arbreId: oranger.id, especeSnapshot: 'Oranger' })
    await supprimerBrouillon(auth.id, bon.id)

    const { version: lue } = await db.recolteArbre.findUniqueOrThrow({ where: { id: lot.id } })
    await ranger(manguier.id)
    const cle = randomUUID()
    const jus = (versionLue?: number, cleIdempotence = cle) => TRANSFORMER(req('POST', { sources: [{ fruitId: lot.id, quantite: 4, versionLue }], produit: 'Jus d’orange', quantite: 3, unite: 'bouteille', date: jour(), tauxTVA: 5.5, cleIdempotence }))
    expect(await lire(await jus(lue), 409)).toMatchObject({ code: 'LOT_CHANGE', error: expect.stringMatching(/Manguier fictif \(Manguier\), 10 kg.*Rien n’est transformé/) })
    expect(await db.lotTransforme.count({ where: { userId: auth.id } })).toBe(0)
    expect(await db.recolteArbre.findUniqueOrThrow({ where: { id: lot.id } })).toMatchObject({ stockDisponibleCommercial: null, quantite: 10 })
    await lire(await jus(lue + 1), 201)
    // Le même envoi reparti après une réponse perdue reste reconnu, même si la fiche a changé depuis.
    await db.recolteArbre.update({ where: { id: lot.id }, data: { version: { increment: 1 } } })
    await lire(await jus(lue + 1), 201)
    expect(await db.lotTransforme.count({ where: { userId: auth.id } })).toBe(1)
  })

  // Fiche du 2027-01-02 : bon en brouillon, lot bloqué ensuite, et « Émettre » imprimait un bon de livraison définitif.
  it('lot bloqué après le brouillon : rien ne se fige, le brouillon reste modifiable, et la levée laisse émettre', async () => {
    const { lot } = await lotDeRadis()
    const autre = await db.recolte.create({ data: { userId: auth.id, especeId: radis, quantite: 4, unite: 'kg', date: midi(-1) } })
    const bon = await creerDocument(auth.id, randomUUID(), document('livraison', 'recolte', lot.id))
    const veille = await creerDocument(auth.id, randomUUID(), { ...document('livraison', 'recolte', lot.id), dateLivraison: jour(-1) })
    const devis = await creerDocument(auth.id, randomUUID(), document('devis', 'recolte', lot.id))
    const accepte = await creerDocument(auth.id, randomUUID(), document('devis', 'recolte', lot.id))
    await agirSurDocument(auth.id, accepte.id, 'emettre'); await agirSurDocument(auth.id, accepte.id, 'accepter')
    const bloquer = () => bloquerLot(auth.id, null, { type: 'recolte', id: String(lot.id) }, { date: jour(), motif: 'Isoler ce lot', avecDerives: true })
    const { id: blocage } = await bloquer()
    const etat = (id: string) => db.documentCommercial.findUniqueOrThrow({ where: { id }, select: { statut: true, numero: true, version: true } })

    for (const d of [bon, devis]) {
      const avant = await etat(d.id)
      await expect(agirSurDocument(auth.id, d.id, 'emettre')).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/^Ce document reste en brouillon\. « Radis fictif » : Lot bloqué depuis le .+ : Isoler ce lot\..+« Modifier » pour choisir un autre lot/) })
      expect(await etat(d.id)).toEqual(avant)
    }
    await expect(convertirEnLivraison(auth.id, accepte.id)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/^Aucun bon n’est créé\. .+Isoler ce lot/) })
    // Livré hier, bloqué aujourd'hui, saisi ensuite : le bon de ce départ s'établit encore.
    expect((await agirSurDocument(auth.id, veille.id, 'emettre')).statut).toBe('emis')
    // L'autre lot choisi, le même brouillon s'émet.
    const corrige = await modifierDocument(auth.id, bon.id, document('livraison', 'recolte', autre.id), bon.version)
    expect((await agirSurDocument(auth.id, corrige.id, 'emettre')).numero).toMatch(/^BL-/)
    await leverBlocage(auth.id, null, blocage, { date: jour(), motif: 'Contrôle terminé' })
    expect((await agirSurDocument(auth.id, devis.id, 'emettre')).statut).toBe('emis')
    expect((await convertirEnLivraison(auth.id, accepte.id)).numero).toMatch(/^BL-/)
  })

  it('lot bloqué puis jeté, œufs bloqués : la pièce ne se fige pas davantage', async () => {
    const { lot } = await lotDeRadis()
    const bon = await creerDocument(auth.id, randomUUID(), document('livraison', 'recolte', lot.id))
    await bloquerLot(auth.id, null, { type: 'recolte', id: String(lot.id) }, { date: jour(), motif: 'Isoler ce lot', avecDerives: true })
    await db.recolte.update({ where: { id: lot.id }, data: { statut: 'perdu' } })
    await expect(agirSurDocument(auth.id, bon.id, 'emettre')).rejects.toMatchObject({ status: 409, message: expect.stringContaining('« Radis fictif » : Lot bloqué depuis le') })

    const ponte = (quantite: number) => db.productionOeuf.create({ data: { userId: auth.id, date: midi(-1), quantite } })
    const [suspecte] = [await ponte(12), await ponte(6)]
    const oeufs = (quantite: number): ContenuDocument => contenuDocumentSchema.parse({ type: 'livraison', clientId, date: jour(), dateValidite: null, dateLivraison: jour(), objet: 'Œufs', categorieOperation: 'biens', lignes: [{ description: 'Œufs', quantite, unite: 'pièce', prixUnitaire: 0.4, tauxTVA: 5.5, articleStockType: 'oeufs', articleStockId: 'stock' }] })
    const [douze, six] = [await creerDocument(auth.id, randomUUID(), oeufs(12)), await creerDocument(auth.id, randomUUID(), oeufs(6))]
    await bloquerLot(auth.id, null, { type: 'oeufs', id: String(suspecte.id) }, { date: jour(), motif: 'Coquilles fêlées', avecDerives: true })
    await expect(agirSurDocument(auth.id, douze.id, 'emettre')).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/« Œufs » : il en faut 12 et il n’en reste que 6 à vendre, sans compter \d+ de bloqué\. Lot bloqué depuis le .+ : Coquilles fêlées\./) })
    expect((await agirSurDocument(auth.id, six.id, 'emettre')).statut).toBe('emis')
    // Un départ à venir s'émet comme avant ; un besoin encore plus grand ne contourne pas le blocage.
    const trente = await creerDocument(auth.id, randomUUID(), oeufs(30)), demain = await creerDocument(auth.id, randomUUID(), { ...oeufs(12), dateLivraison: jour(1) })
    expect((await agirSurDocument(auth.id, demain.id, 'emettre')).statut).toBe('emis')
    await expect(agirSurDocument(auth.id, trente.id, 'emettre')).rejects.toMatchObject({ status: 409 })
    // La ponte bloquée jetée, il ne reste qu'une rupture ordinaire : le document s'émet, la livraison dira le manque.
    await db.mouvementStockOeuf.create({ data: { userId: auth.id, productionId: suspecte.id, date: midi(), type: 'casse', quantite: suspecte.quantite } })
    expect((await agirSurDocument(auth.id, trente.id, 'emettre')).statut).toBe('emis')

    // Le miel suit la même règle.
    const miel = (quantite: number) => db.productionRuche.create({ data: { userId: auth.id, date: midi(-1), produit: 'miel', quantite, unite: 'kg' } })
    const [suspect] = [await miel(3), await miel(1)]
    const pots: ContenuDocument = contenuDocumentSchema.parse({ type: 'livraison', clientId, date: jour(), dateValidite: null, dateLivraison: jour(), objet: 'Miel', categorieOperation: 'biens', lignes: [{ description: 'Miel', quantite: 2, unite: 'kg', prixUnitaire: 12, tauxTVA: 5.5, articleStockType: 'ruche', articleStockId: 'miel' }] })
    const bonMiel = await creerDocument(auth.id, randomUUID(), pots)
    await bloquerLot(auth.id, null, { type: 'ruche', id: String(suspect.id) }, { date: jour(), motif: 'Humidité', avecDerives: true })
    await expect(agirSurDocument(auth.id, bonMiel.id, 'emettre')).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/« Miel » : il en faut 2 et il n’en reste que 1 à vendre, sans compter 3 de bloqué\. Lot bloqué depuis le .+ : Humidité\./) })
  })

  // Contre-relecture du 2027-01-02 : périmé, le produit quittait le catalogue et son blocage avec lui.
  it('produit de la boutique fait d’une récolte bloquée : le bon reste en brouillon, même une fois la récolte hors date', async () => {
    const { lot } = await lotDeRadis()
    const boutique = await db.boutique.create({ data: { userId: auth.id, slug: randomUUID(), nom: 'Ferme fictive' } })
    const produit = await db.produitBoutique.create({ data: { userId: auth.id, boutiqueId: boutique.id, nom: 'Botte de radis', prix: 2, unite: 'kg', stockDispo: 5, recolteId: lot.id } })
    const bon = await creerDocument(auth.id, randomUUID(), document('livraison', 'boutique', produit.id, { description: 'Botte de radis' }))
    await bloquerLot(auth.id, null, { type: 'recolte', id: String(lot.id) }, { date: jour(), motif: 'Isoler ce lot', avecDerives: true })
    const refus = { status: 409, message: expect.stringMatching(/« Botte de radis » : Lot bloqué depuis le .+ : Isoler ce lot/) }
    await expect(agirSurDocument(auth.id, bon.id, 'emettre')).rejects.toMatchObject(refus)
    await db.recolte.update({ where: { id: lot.id }, data: { datePeremption: midi(-1) } })
    await expect(agirSurDocument(auth.id, bon.id, 'emettre')).rejects.toMatchObject(refus)
  })
})
