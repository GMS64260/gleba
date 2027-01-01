/**
 * Récoltes de légumes : ce que la culture sait de sa récolte après une
 * correction, et ce que le registre montre d'une vente facturée. Sur
 * PostgreSQL, par les routes de l'écran ; seule l'identité est simulée.
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base `gleba_tests`).
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ id: '' }))
vi.mock('@/lib/auth-utils', () => ({
  requireAuthApi: async () => ({ error: null, session: { user: { id: auth.id, name: 'Camille Essai', acteurId: auth.id, role: 'USER', peutEcrireExploitation: true, estProprietaireExploitation: true } } }),
}))

import db from '@/lib/prisma'
import { GET as LIRE, POST as PESER } from '@/app/api/recoltes/route'
import { DELETE as SUPPRIMER, PATCH as CHANGER, PUT as CORRIGER } from '@/app/api/recoltes/[id]/route'
import { avecEtatVu, vueCultureAffichee, vueRecolte, vueVente } from '@/lib/api/etat-vu'
import { GET as LISTER_CULTURES } from '@/app/api/cultures/route'
import { DELETE as SUPPRIMER_CULTURE, PATCH as COCHER_ETAPE } from '@/app/api/cultures/[id]/route'
import { GET as LIRE_PESEES, POST as ANNULER_RECOLTE } from '@/app/api/cultures/[id]/annuler-recolte/route'
import { POST as TOUT_COCHER } from '@/app/api/cultures/bulk-fait/route'
import { bloquerLot } from '@/lib/blocage/blocage.server'
import { nomDuLot } from '@/lib/blocage/nom-lot.server'
import { POST as SORTIR_DU_STOCK } from '@/app/api/consommations/route'
import { DELETE as ANNULER_SORTIE } from '@/app/api/consommations/[id]/route'

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === '/gleba_tests'
const comptes: string[] = []
const jour = (n = 0) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })
const midi = (n: number) => new Date(`${jour(n)}T12:00:00Z`)
const jourDe = (d: Date | null | undefined) => (d ? d.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }) : null)
const req = (chemin: string, method = 'GET', corps?: object) => new NextRequest(`http://localhost/api/${chemin}`, { method, ...(corps && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps) }) })
const lire = async (r: Response, statut = 200) => { const c = await r.json(); expect(r.status, JSON.stringify(c)).toBe(statut); return c }
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })

describe.skipIf(!active)('récolte de légumes corrigée, vendue, facturée', () => {
  let especeId: string
  beforeEach(async () => {
    auth.id = randomUUID(); comptes.push(auth.id)
    await db.user.create({ data: { id: auth.id, email: `${auth.id}@example.invalid` } })
    await db.exploitation.create({ data: { userId: auth.id, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA', regimeTva: 'reel-normal', territoire: 'METROPOLE', devise: 'EUR', adresseSiege: '1 rue fictive', codePostal: '64000', ville: 'Essai', emailContact: 'qa@example.invalid' } })
    especeId = `radis-${auth.id.slice(0, 8)}`
    await db.espece.create({ data: { id: especeId, nom: 'Radis fictif', userId: auth.id } })
  })
  afterAll(async () => { await db.user.deleteMany({ where: { id: { in: comptes } } }).catch(() => null); await db.$disconnect() })

  /** Culture semée il y a deux mois, récolte prévue aujourd'hui, encore sans pesée. */
  const culture = () => db.culture.create({ data: { userId: auth.id, especeId, annee: Number(jour().slice(0, 4)), dateSemis: midi(-60), semisFait: true, dateRecolte: midi(0) } })
  const peser = async (cultureId: number, quantite: number, n: number): Promise<{ id: number }> => {
    const corps = await lire(await PESER(req('recoltes', 'POST', { especeId, cultureId, quantite, date: jour(n) })), 201)
    return Array.isArray(corps) ? corps[0] : corps.data ?? corps
  }
  const etat = async (id: number) => {
    const c = await db.culture.findUniqueOrThrow({ where: { id } })
    return { faite: c.recolteFaite, debut: jourDe(c.dateRecolte), plan: jourDe(c.dateRecoltePlan) }
  }

  // QA-16 : la pesée du 27 corrigée au 30 laissait un début de récolte au 27, sans plus aucune pesée ce jour-là.
  it('redater la première pesée ramène le début de récolte à la première pesée restante, plan gardé', async () => {
    const c = await culture()
    const premiere = await peser(c.id, 2, -4)
    await peser(c.id, 3, -2)
    expect(await etat(c.id)).toEqual({ faite: true, debut: jour(-4), plan: jour(0) })
    await lire(await CORRIGER(req(`recoltes/${premiere.id}`, 'PUT', { date: jour(-1), quantite: 2, notes: null }), params(premiere.id)))
    expect(await etat(c.id)).toEqual({ faite: true, debut: jour(-2), plan: jour(0) })
    // Ramenée avant les autres, elle redevient le début.
    await lire(await CORRIGER(req(`recoltes/${premiere.id}`, 'PUT', { date: jour(-5), quantite: 2, notes: null }), params(premiere.id)))
    expect((await etat(c.id)).debut).toBe(jour(-5))
  })

  it('un début de récolte choisi à la main n’est pas touché par la correction d’une pesée', async () => {
    const c = await culture()
    const premiere = await peser(c.id, 2, -4)
    await peser(c.id, 3, -2)
    // La personne a daté elle-même le début : il ne vient plus de la pesée.
    await db.culture.update({ where: { id: c.id }, data: { dateRecolte: midi(-6) } })
    await lire(await CORRIGER(req(`recoltes/${premiere.id}`, 'PUT', { date: jour(-1), quantite: 2, notes: null }), params(premiere.id)))
    expect((await etat(c.id)).debut).toBe(jour(-6))
  })

  // Fiche du 2027-01-01 : culture terminée le 30, 2,25 kg pesés le 1er depuis un téléphone qui l'avait gardée en mémoire.
  it('une culture terminée ne reçoit plus de pesée au-delà de sa fin, à la saisie comme à la correction', async () => {
    const c = await culture(), refus = expect.stringContaining('Cette culture est terminée depuis le')
    await peser(c.id, 1.25, -6)
    await db.culture.update({ where: { id: c.id }, data: { terminee: 'x', termineeLe: midi(-3) } })
    // Rattrapage d'avant la fin, et pesée du dernier jour : acceptés.
    await peser(c.id, 0.75, -4)
    const derniere = await peser(c.id, 1, -3)
    expect(await lire(await PESER(req('recoltes', 'POST', { especeId, cultureId: c.id, quantite: 2.25, date: jour() })), 400)).toMatchObject({ champ: 'date', error: refus })
    const corriger = async (id: number, corps: object, statut: number) => lire(await CORRIGER(req(`recoltes/${id}`, 'PUT', corps), params(id)), statut)
    expect(await corriger(derniere.id, { date: jour(-2) }, 400)).toMatchObject({ champ: 'date', error: refus })
    await corriger(derniere.id, { date: jour(-4) }, 200)
    await corriger(derniere.id, { date: jour(-3) }, 200)
    // Une récolte d'une autre culture ne s'y rattache pas non plus.
    const ailleurs = await peser((await culture()).id, 2, -1)
    expect(await corriger(ailleurs.id, { cultureId: c.id }, 400)).toMatchObject({ error: refus })
    expect(await db.recolte.aggregate({ where: { cultureId: c.id }, _sum: { quantite: true } })).toMatchObject({ _sum: { quantite: 3 } })
    // Lot ancien déjà daté d'après la fin : sa note se corrige toujours. Une vivace laissée en place (« v ») se récolte encore.
    const ancien = await db.recolte.create({ data: { userId: auth.id, especeId, cultureId: c.id, quantite: 1, unite: 'kg', date: midi(-1) } })
    await corriger(ancien.id, { notes: 'Pesée fictive' }, 200)
    await db.culture.update({ where: { id: c.id }, data: { terminee: 'v' } })
    await peser(c.id, 1, 0)
  })

  it('choisi à la main le jour même de la pesée (plan libéré par la fiche de la culture), il reste aussi', async () => {
    const c = await culture()
    const premiere = await peser(c.id, 2, -4)
    await peser(c.id, 3, -2)
    // Ce qu'écrit la fiche d'une culture quand sa date de récolte est saisie : la date, et la mémoire du plan libérée.
    await db.culture.update({ where: { id: c.id }, data: { dateRecolte: midi(-4), dateRecoltePlan: null } })
    await lire(await CORRIGER(req(`recoltes/${premiere.id}`, 'PUT', { date: jour(-1), quantite: 2, notes: null }), params(premiere.id)))
    expect(await etat(c.id)).toEqual({ faite: true, debut: jour(-4), plan: null })
  })

  it('une pesée qui n’ouvrait pas la récolte se redate sans rien changer à la culture', async () => {
    const c = await culture()
    await peser(c.id, 2, -4)
    const seconde = await peser(c.id, 3, -2)
    const avant = await etat(c.id)
    await lire(await CORRIGER(req(`recoltes/${seconde.id}`, 'PUT', { date: jour(-1), quantite: 3, notes: null }), params(seconde.id)))
    expect(await etat(c.id)).toEqual(avant)
  })

  // QA-17 : la culture qui reçoit une pesée restait « à récolter », et la suivante datait son début trop tard.
  it('une pesée rattachée à une autre culture la marque récoltée à son jour ; la culture quittée reprend ses propres pesées', async () => {
    const [a, b] = [await culture(), await culture()]
    const lot = await peser(a.id, 3, -4)
    await peser(a.id, 1, -1)
    await lire(await CORRIGER(req(`recoltes/${lot.id}`, 'PUT', { cultureId: b.id, especeId }), params(lot.id)))
    expect(await etat(b.id)).toEqual({ faite: true, debut: jour(-4), plan: jour(0) })
    // A n'a plus que sa pesée d'hier : son début la suit.
    expect(await etat(a.id)).toEqual({ faite: true, debut: jour(-1), plan: jour(0) })
    // Une pesée suivante sur B ne repousse pas son début.
    await peser(b.id, 1, -2)
    expect((await etat(b.id)).debut).toBe(jour(-4))
  })

  it('la culture quittée sans plus aucune pesée garde son étape, comme après une suppression', async () => {
    const [a, b] = [await culture(), await culture()]
    const lot = await peser(a.id, 3, -4)
    const avant = await etat(a.id)
    await lire(await CORRIGER(req(`recoltes/${lot.id}`, 'PUT', { cultureId: b.id, especeId }), params(lot.id)))
    expect(await etat(a.id)).toEqual(avant)
    expect((await etat(b.id)).debut).toBe(jour(-4))
  })

  // QA-13 : l'empreinte que l'écran calcule sur la ligne servie est celle que le serveur recalcule sous verrou.
  it('supprimer : la réponse vaut pour la ligne lue ; date limite corrigée depuis, rien n’est supprimé', async () => {
    const c = await culture()
    const lot = await peser(c.id, 4, -3)
    const ligne = async () => ((await lire(await LIRE(req('recoltes')))).data as Array<Parameters<typeof vueRecolte>[0] & { id: number }>).find((l) => l.id === lot.id)!
    const supprimer = (vue: string) => SUPPRIMER(new NextRequest(avecEtatVu(`http://localhost/api/recoltes/${lot.id}`, vue), { method: 'DELETE' }), params(lot.id))
    const vue = vueRecolte(await ligne())
    // Sur un autre poste : la date limite est corrigée. Ni le statut ni le poids ne changent.
    await lire(await CHANGER(req(`recoltes/${lot.id}`, 'PATCH', { datePeremption: jour(6) }), params(lot.id)))
    // Ce refus-là ne porte pas de code : l'écran relit sa liste sur tout 409.
    expect((await lire(await supprimer(vue), 409)).error).toMatch(/a changé depuis que la question s’est affichée : rien n’a été supprimé/)
    expect(await db.recolte.count({ where: { id: lot.id } })).toBe(1)
    // La liste relue, la même question passe.
    await lire(await supprimer(vueRecolte(await ligne())))
    expect(await db.recolte.count({ where: { id: lot.id } })).toBe(0)
  })

  // QA-12 : « Annuler la vente » ouverte sur la vente d'un client, pendant qu'elle est refaite pour un autre.
  it('annuler la vente : la réponse vaut pour la vente lue ; refaite pour un autre client, elle reste', async () => {
    const c = await culture()
    const lot = await peser(c.id, 5, -2)
    const [premier, second] = await Promise.all(['Épicerie fictive', 'Cantine fictive'].map((nom) => db.client.create({ data: { userId: auth.id, nom } })))
    const vendre = (client: { id: number; nom: string }) => CHANGER(req(`recoltes/${lot.id}`, 'PATCH', { statut: 'vendu', dateVente: jour(), prixKg: 2, prixTotal: 10, quantiteVendue: 5, clientId: client.id, clientNom: client.nom }), params(lot.id))
    type Vente = { id: number; statut: string; version?: number; clientId: number | null; clientNom: string | null; dateVente: string | null; prixTotal: number | null; factureId: number | null }
    // L'empreinte de l'écran, sur la ligne que le registre lui sert.
    const vue = async () => {
      const v = ((await lire(await LIRE(req('recoltes?statut=vendu')))).data as Vente[]).find((l) => l.id === lot.id)!
      return vueVente({ statut: v.statut, version: v.version, clientId: v.clientId, clientNom: v.clientNom, dateVente: v.dateVente, montant: v.prixTotal, factureId: v.factureId })
    }
    const annuler = (vu: string) => CHANGER(req(`recoltes/${lot.id}`, 'PATCH', { statut: 'en_stock', vu }), params(lot.id))
    await lire(await vendre(premier))
    const vueDuPremier = await vue()
    // Sur un autre poste : vente annulée, puis refaite pour la cantine.
    await lire(await annuler(vueDuPremier))
    await lire(await vendre(second))
    expect((await lire(await annuler(vueDuPremier), 409)).code).toBe('FICHE_CHANGEE')
    expect(await db.recolte.findUniqueOrThrow({ where: { id: lot.id } })).toMatchObject({ statut: 'vendu', clientId: second.id })
    // Relue, la vente de la cantine s'annule.
    await lire(await annuler(await vue()))
    expect((await db.recolte.findUniqueOrThrow({ where: { id: lot.id } })).statut).toBe('en_stock')
  })

  /** Traitement fictif sous autorisation sur la culture, délai de 3 jours : fait à J-6, une récolte de J-5 ou J-4 ne se vend pas, celle de J-3 oui. */
  const traiter = (cultureId: number, n = -6) => db.intervention.create({ data: { userId: auth.id, date: midi(n), type: 'traitement_phyto', cultureId, fait: true, produitPhyto: 'Produit fictif', numAMM: '2990001', dar: 3 } })
  const vendre = (id: number, n: number) => CHANGER(req(`recoltes/${id}`, 'PATCH', { statut: 'vendu', dateVente: jour(n), prixKg: 2, clientNom: 'Marché fictif' }), params(id))
  const lot = (id: number) => db.recolte.findUniqueOrThrow({ where: { id } })

  // QA-22 : la vente directe au 30 était refusée sous un blocage du 29, mais la vente du 28 se redatait au 30.
  // Fiche du 2027-01-01 : « Radis - 2,5 kg » au téléphone, le lot rattaché aux poireaux au bureau, vendu au prix des radis.
  it('vendre ou sortir : la réponse vaut pour le lot lu ; corrigé vers une autre culture, rien n’est écrit', async () => {
    const poireau = `poireau-${auth.id.slice(0, 8)}`
    await db.espece.create({ data: { id: poireau, nom: 'Poireau fictif', userId: auth.id } })
    const radis = await culture()
    const poireaux = await db.culture.create({ data: { userId: auth.id, especeId: poireau, annee: radis.annee, dateSemis: midi(-60), semisFait: true, dateRecolte: midi(0) } })
    const lot = await peser(radis.id, 2.5, 0)
    const { version: lue } = await db.recolte.findUniqueOrThrow({ where: { id: lot.id } })
    await lire(await CORRIGER(req(`recoltes/${lot.id}`, 'PUT', { date: jour(), quantite: 2.5, notes: null, versionLue: lue, cultureId: poireaux.id, especeId: poireau }), params(lot.id)))
    const avant = await db.recolte.findUniqueOrThrow({ where: { id: lot.id } })
    expect(avant).toMatchObject({ especeId: poireau, version: lue + 1 })

    const vente = { statut: 'vendu', dateVente: jour(), prixKg: 4, prixTotal: 10, quantiteVendue: 2.5, clientNom: 'Marché fictif', creerFacture: true }
    const refus = await lire(await CHANGER(req(`recoltes/${lot.id}`, 'PATCH', { ...vente, versionLue: lue }), params(lot.id)), 409)
    expect(refus).toMatchObject({ code: 'LOT_CHANGE', versionActuelle: lue + 1 })
    expect(refus.error).toMatch(/Poireau fictif, 2,5 kg, récolté le .*Rien n’est vendu/)
    for (const statut of ['perte', 'don', 'consomme']) {
      const sortie = await lire(await CHANGER(req(`recoltes/${lot.id}`, 'PATCH', { statut, quantiteSortie: 1, versionLue: lue }), params(lot.id)), 409)
      expect(sortie).toMatchObject({ code: 'LOT_CHANGE', error: expect.stringContaining('Rien n’est sorti du stock') })
    }
    expect(await db.recolte.findUniqueOrThrow({ where: { id: lot.id } })).toEqual(avant)
    expect(await db.recolte.count({ where: { userId: auth.id } })).toBe(1)
    expect(await db.venteManuelle.count({ where: { userId: auth.id } })).toBe(0)
    expect(await db.facture.count({ where: { userId: auth.id } })).toBe(0)
    await lire(await CHANGER(req(`recoltes/${lot.id}`, 'PATCH', { ...vente, versionLue: 'hier' }), params(lot.id)), 400)

    // Le lot relu se vend ; une part vendue ne fait pas croire le reste corrigé.
    await lire(await CHANGER(req(`recoltes/${lot.id}`, 'PATCH', { ...vente, creerFacture: false, quantiteVendue: 1, prixTotal: 4, versionLue: lue + 1 }), params(lot.id)))
    const reste = await db.recolte.findFirstOrThrow({ where: { userId: auth.id, statut: 'en_stock' } })
    await lire(await CHANGER(req(`recoltes/${reste.id}`, 'PATCH', { statut: 'perte', quantiteSortie: 1.5, versionLue: reste.version }), params(reste.id)))
    // Une application qui n'envoie pas de version garde le comportement d'avant.
    const autre = await peser(radis.id, 2, 0)
    await lire(await CORRIGER(req(`recoltes/${autre.id}`, 'PUT', { date: jour(), quantite: 2, notes: 'Calibre' }), params(autre.id)))
    await lire(await CHANGER(req(`recoltes/${autre.id}`, 'PATCH', { ...vente, creerFacture: false, quantiteVendue: 2, prixTotal: 8 }), params(autre.id)))
  })

  it('une vente déjà notée ne se redate pas dans le blocage du lot ; la ramener avant reste permis', async () => {
    const c = await culture()
    const r = await peser(c.id, 2, -5)
    await bloquerLot(auth.id, null, { type: 'recolte', id: String(r.id) }, { date: jour(-2), motif: 'Suspicion fictive', avecDerives: true })
    expect((await lire(await vendre(r.id, -1), 409)).code).toBe('DAR_EN_COURS')
    await lire(await vendre(r.id, -3))
    const refus = await lire(await CHANGER(req(`recoltes/${r.id}`, 'PATCH', { statut: 'vendu', dateVente: jour(-1) }), params(r.id)), 409)
    expect(refus).toMatchObject({ code: 'LOT_BLOQUE', champ: 'dateVente', error: expect.stringMatching(/^Date de vente refusée\. Lot bloqué depuis le /) })
    expect(jourDe((await lot(r.id)).dateVente)).toBe(jour(-3))
    // Sans changer de jour, ou vers un jour d'avant le blocage, la vente se corrige encore.
    await lire(await CHANGER(req(`recoltes/${r.id}`, 'PATCH', { statut: 'vendu', dateVente: jour(-3), notes: 'Calibre contrôlé' }), params(r.id)))
    await lire(await CHANGER(req(`recoltes/${r.id}`, 'PATCH', { statut: 'vendu', dateVente: jour(-4) }), params(r.id)))
    expect(jourDe((await lot(r.id)).dateVente)).toBe(jour(-4))
  })

  // QA-32 : pesé pendant le délai, vente refusée ; redaté après le délai, vendu ; remis dans le délai, il restait vendu.
  it('un lot vendu ne se redate pas dans un délai avant récolte : sa vente s’annule d’abord', async () => {
    const c = await culture()
    await traiter(c.id)
    const r = await peser(c.id, 2, -4)
    expect((await lire(await vendre(r.id, 0), 409)).code).toBe('DAR_EN_COURS')
    await lire(await CORRIGER(req(`recoltes/${r.id}`, 'PUT', { date: jour(-3), quantite: 2, notes: null }), params(r.id)))
    await lire(await vendre(r.id, 0))
    const refus = await lire(await CORRIGER(req(`recoltes/${r.id}`, 'PUT', { date: jour(-4), quantite: 2, notes: null }), params(r.id)), 409)
    expect(refus).toMatchObject({ code: 'DAR_EN_COURS', champ: 'date', traitements: [{ produit: 'Produit fictif' }] })
    expect(refus.error).toMatch(/Annulez d’abord sa vente, puis corrigez la date\.$/)
    expect(await lot(r.id)).toMatchObject({ statut: 'vendu', prixTotal: 4 })
    expect(jourDe((await lot(r.id)).date)).toBe(jour(-3))
    // Hors délai, un lot vendu se redate encore ; vente annulée, il reprend son vrai jour et ne se revend pas.
    await lire(await CORRIGER(req(`recoltes/${r.id}`, 'PUT', { date: jour(-2), quantite: 2, notes: null }), params(r.id)))
    await lire(await CHANGER(req(`recoltes/${r.id}`, 'PATCH', { statut: 'en_stock' }), params(r.id)))
    await lire(await CORRIGER(req(`recoltes/${r.id}`, 'PUT', { date: jour(-4), quantite: 2, notes: null }), params(r.id)))
    expect((await lire(await vendre(r.id, 0), 409)).code).toBe('DAR_EN_COURS')
  })

  // QA-33 : la vente du lot était refusée pour son délai, son don passait sans un mot depuis l'écran voisin.
  it('donner ou consommer un lot pesé pendant un délai se confirme, et la confirmation reste sur le lot', async () => {
    const c = await culture()
    await traiter(c.id)
    const r = await peser(c.id, 2, -4)
    const sortir = (id: number, statut: string, extras: object = {}) => CHANGER(req(`recoltes/${id}`, 'PATCH', { statut, quantiteSortie: 2, ...extras }), params(id))
    let darVu = ''
    for (const statut of ['don', 'consomme']) {
      const refus = await lire(await sortir(r.id, statut), 409)
      expect(refus).toMatchObject({ code: 'DAR_A_CONFIRMER', traitements: [{ produit: 'Produit fictif' }], darVu: expect.stringMatching(/^1:[0-9a-z]+$/) })
      darVu = refus.darVu
      expect(refus.error).toMatch(/^Délai avant récolte en cours sur ce lot\. .*Produit fictif.*notez plutôt une perte\.$/)
      expect(refus.error).not.toMatch(/ne peut pas être mise en vente/)
    }
    expect(await lot(r.id)).toMatchObject({ statut: 'en_stock', notes: null })
    // La confirmation ne vaut que pour le délai montré : sans son empreinte, ou avec une autre, elle se redemande.
    await lire(await sortir(r.id, 'don', { confirmerDar: true }), 409)
    await lire(await sortir(r.id, 'don', { confirmerDar: true, darVu: '1:autre' }), 409)
    expect(await lot(r.id)).toMatchObject({ statut: 'en_stock', notes: null })
    await lire(await sortir(r.id, 'don', { confirmerDar: true, darVu, notes: 'Banque alimentaire fictive' }))
    const donne = await lot(r.id)
    expect(donne.statut).toBe('don')
    expect(donne.notes).toMatch(/^Banque alimentaire fictive · Don confirmé le \d{2}\/\d{2}\/\d{4} pendant un délai avant récolte \(Produit fictif du \d{2}\/\d{2}\/\d{4}, délai jusqu’au \d{2}\/\d{2}\/\d{4}\)\.$/)
    // Remis en stock, le lot ne garde pas la confirmation d'un don qui n'a plus lieu ; sa propre note reste.
    await lire(await CHANGER(req(`recoltes/${r.id}`, 'PATCH', { statut: 'en_stock' }), params(r.id)))
    expect(await lot(r.id)).toMatchObject({ statut: 'en_stock', notes: 'Banque alimentaire fictive' })
    // Une perte se note sans confirmation ; un lot pesé après le délai se donne sans rien demander.
    const ecarte = await peser(c.id, 2, -4)
    await lire(await sortir(ecarte.id, 'perte'))
    const libre = await peser(c.id, 2, -1)
    await lire(await sortir(libre.id, 'don'))
    expect((await lot(libre.id)).notes).toBeNull()
  })

  // Contre-relecture : périmé le J-2, le lot vendu le J-3 se redatait au J-1, que la vente directe refuse.
  // QA-51 : 10 kg pesés, 3 kg vendus puis les 7 kg restants plus tôt ; la part de 3 kg redatée après la vente des 7 kg.
  it('une récolte vendue en deux parts garde un seul jour : refusé après la vente d’une part, sinon appliqué aux deux', async () => {
    const c = await culture()
    const pesee = await peser(c.id, 10, -16)
    await lire(await CHANGER(req(`recoltes/${pesee.id}`, 'PATCH', { statut: 'vendu', dateVente: jour(-3), prixKg: 2, quantiteVendue: 3, clientNom: 'Marché fictif' }), params(pesee.id)))
    const reliquat = await db.recolte.findFirstOrThrow({ where: { userId: auth.id, recolteOrigineId: pesee.id } })
    expect([(await lot(pesee.id)).quantite, reliquat.quantite, reliquat.statut]).toEqual([3, 7, 'en_stock'])
    await lire(await vendre(reliquat.id, -13))
    const avant = await lot(reliquat.id)

    const corriger = (n: number) => CORRIGER(req(`recoltes/${pesee.id}`, 'PUT', { date: jour(n), quantite: 3, notes: null }), params(pesee.id))
    // Le 3 kg est vendu à J-3, mais les 7 kg l'ont été à J-13 : une récolte à J-6 les ferait vendre avant d'être récoltés.
    const refus = await lire(await corriger(-6), 400)
    expect(refus.error).toMatch(/^Une autre part de cette récolte \(7 kg\) a été vendue le \d{2}\/\d{2}\/\d{4} : la récolte ne peut pas être datée après ce jour/)
    expect([jourDe((await lot(pesee.id)).date), jourDe((await lot(reliquat.id)).date)]).toEqual([jour(-16), jour(-16)])

    // Avant les deux ventes, la correction passe et vaut pour les deux parts : un seul historique.
    await lire(await corriger(-14))
    const apres = await lot(reliquat.id)
    expect([jourDe((await lot(pesee.id)).date), jourDe(apres.date)]).toEqual([jour(-14), jour(-14)])
    expect(apres.version).toBeGreaterThan(avant.version)
    // Le titre du suivi part de la récolte d'origine, quelle que soit la part consultée : même sur des
    // parts laissées à deux jours différents par l'ancien défaut, le reliquat porte le jour de l'origine.
    await db.recolte.update({ where: { id: reliquat.id }, data: { date: midi(-15) } })
    const [depuisPart, depuisReliquat] = await Promise.all([pesee.id, reliquat.id].map((id) => db.$transaction((tx) => nomDuLot(tx, auth.id, { type: 'recolte', id: String(id) }))))
    expect(depuisReliquat).toBe(depuisPart)
    await db.recolte.update({ where: { id: reliquat.id }, data: { date: midi(-14) } })
    // La fiche du reliquat, restée ouverte sur l'ancienne version, ne ramène pas l'ancien jour.
    const perime = await CORRIGER(req(`recoltes/${reliquat.id}`, 'PUT', { date: jour(-16), quantite: 7, notes: null, versionLue: avant.version }), params(reliquat.id))
    expect(perime.status).toBe(409)
    expect(jourDe((await lot(pesee.id)).date)).toBe(jour(-14))
  })

  it('une vente déjà notée ne se redate pas après la date limite du lot', async () => {
    const c = await culture()
    const r = await peser(c.id, 2, -5)
    await lire(await CHANGER(req(`recoltes/${r.id}`, 'PATCH', { datePeremption: jour(-2) }), params(r.id)))
    expect((await lire(await vendre(r.id, -1), 409)).code).toBe('RECOLTE_PERIMEE')
    await lire(await vendre(r.id, -3))
    const refus = await lire(await CHANGER(req(`recoltes/${r.id}`, 'PATCH', { statut: 'vendu', dateVente: jour(-1) }), params(r.id)), 409)
    expect(refus).toMatchObject({ code: 'RECOLTE_PERIMEE', champ: 'dateVente' })
    expect(jourDe((await lot(r.id)).dateVente)).toBe(jour(-3))
    // Sans changer de jour, la vente se corrige encore.
    await lire(await CHANGER(req(`recoltes/${r.id}`, 'PATCH', { statut: 'vendu', dateVente: jour(-3), notes: 'Calibre contrôlé' }), params(r.id)))
  })

  // Fiche du 2026-12-31 : la confirmation de suppression restée ouverte au bureau emportait la pesée faite au champ.
  it('supprimer une culture : la réponse vaut pour les récoltes montrées ; pesée depuis, rien n’est supprimé', async () => {
    const c = await culture()
    await peser(c.id, 2, -2)
    const lue = async () => ((await lire(await LISTER_CULTURES(req('cultures?pageSize=50')))).data as Array<{ id: number; version?: number; recoltes?: unknown[]; totalRecolte?: number; totalRecolteParUnite?: Record<string, number> }>).find((x) => x.id === c.id)
    const vu = vueCultureAffichee(await lue())
    expect(vu).not.toBeNull()
    // Au champ, une seconde pesée pendant que la question reste ouverte au bureau.
    await peser(c.id, 2.875, -1)
    // Le cumul pesé de la culture garde le gramme (fiche du 2026-12-31 : 3,125 kg lus « 3,13 kg »).
    expect([(await lue())?.totalRecolte, (await lue())?.totalRecolteParUnite]).toEqual([4.875, { kg: 4.875 }])
    const refus = await lire(await SUPPRIMER_CULTURE(req(avecEtatVu(`cultures/${c.id}`, vu!), 'DELETE'), params(c.id)), 409)
    expect(refus.code).toBe('FICHE_CHANGEE')
    expect(refus.error).toBe(`La culture #${c.id} a changé depuis que la question s’est affichée : rien n’a été supprimé. Elle porte maintenant 2 récoltes : 2 kg, 2,875 kg.`)
    expect([await db.culture.count({ where: { id: c.id } }), await db.recolte.count({ where: { cultureId: c.id } })]).toEqual([1, 2])
    // Sur la culture relue, avec ses deux récoltes, la suppression passe.
    await lire(await SUPPRIMER_CULTURE(req(avecEtatVu(`cultures/${c.id}`, vueCultureAffichee(await lue())!), 'DELETE'), params(c.id)))
    expect([await db.culture.count({ where: { id: c.id } }), await db.recolte.count({ where: { cultureId: c.id } })]).toEqual([0, 0])
    // Sans rien dire de ce qu'il voyait (assistant, ancien écran), l'appelant garde le comportement d'avant.
    const autre = await culture()
    await lire(await SUPPRIMER_CULTURE(req(`cultures/${autre.id}`, 'DELETE'), params(autre.id)))
    expect(await db.culture.count({ where: { id: autre.id } })).toBe(0)
  })

  // Fiche du 2026-12-31 (Tâches) : la question d'annulation restée ouverte supprimait aussi la pesée qui avait
  // remplacé, entre-temps, celle déjà retirée au bureau.
  it('annuler une récolte : la réponse vaut pour les pesées montrées ; retirée puis repesée, rien n’est annulé', async () => {
    const c = await culture()
    const premiere = await peser(c.id, 2.5, -2)
    const montrees = await lire(await LIRE_PESEES(req(`cultures/${c.id}/annuler-recolte`), params(c.id)))
    expect(montrees.lots.map((l: { quantite: number }) => l.quantite)).toEqual([2.5])
    // Au bureau, la pesée est retirée ; au champ, une autre est notée.
    await lire(await SUPPRIMER(req(`recoltes/${premiere.id}`, 'DELETE'), params(premiere.id)))
    await peser(c.id, 3.75, -1)
    const refus = await lire(await ANNULER_RECOLTE(req(avecEtatVu(`cultures/${c.id}/annuler-recolte`, montrees.vu), 'POST'), params(c.id)), 409)
    expect(refus.code).toBe('FICHE_CHANGEE')
    expect(refus.error).toMatch(/rien n’a été annulé\. La culture porte maintenant un lot : 3,75 kg\./)
    expect(await db.recolte.count({ where: { cultureId: c.id } })).toBe(1)
    // Sur les pesées relues, l'annulation passe.
    const relues = await lire(await LIRE_PESEES(req(`cultures/${c.id}/annuler-recolte`), params(c.id)))
    await lire(await ANNULER_RECOLTE(req(avecEtatVu(`cultures/${c.id}/annuler-recolte`, relues.vu), 'POST'), params(c.id)))
    expect([await db.recolte.count({ where: { cultureId: c.id } }), (await etat(c.id)).faite]).toEqual([0, false])
  })

  // Fiche du 2026-12-31 (Tâches) : le semis de radis coché au téléphone validait les navets qui les avaient remplacés.
  it('cocher une étape : la version de la ligne affichée est contrôlée ; culture remplacée depuis, rien n’est coché', async () => {
    const c = await db.culture.create({ data: { userId: auth.id, especeId, annee: Number(jour().slice(0, 4)), dateSemis: midi(0), semisFait: false } })
    // Au bureau, la culture est remplacée : sa version avance.
    await db.culture.update({ where: { id: c.id }, data: { notes: 'Remplacée par une autre espèce', version: { increment: 1 } } })
    const refus = await lire(await COCHER_ETAPE(req(`cultures/${c.id}`, 'PATCH', { semisFait: true, versionLue: c.version }), params(c.id)), 409)
    expect(refus.code).toBe('MODIFIE_AILLEURS')
    expect((await db.culture.findUniqueOrThrow({ where: { id: c.id } })).semisFait).toBe(false)
    // Sur la ligne relue, l'étape se coche ; sans version (ancien écran), aussi.
    const cochee = await lire(await COCHER_ETAPE(req(`cultures/${c.id}`, 'PATCH', { semisFait: true, versionLue: c.version + 1 }), params(c.id)))
    expect([cochee.semisFait, cochee.version]).toEqual([true, c.version + 2])
    await lire(await COCHER_ETAPE(req(`cultures/${c.id}`, 'PATCH', { semisFait: false }), params(c.id)))
  })

  // Fiche du 2026-12-31, « Tout fait » : la culture remplacée ailleurs n'est pas cochée avec les autres.
  it('tout cocher : seule la culture que la liste montrait encore est cochée, l’autre est rendue refusée', async () => {
    const annee = Number(jour().slice(0, 4))
    const [a, b] = await Promise.all([0, 1].map(() => db.culture.create({ data: { userId: auth.id, especeId, annee, dateSemis: midi(0), semisFait: false } })))
    // Au bureau, la seconde est remplacée : sa version avance.
    await db.culture.update({ where: { id: b.id }, data: { notes: 'Remplacée par une autre espèce', version: { increment: 1 } } })
    const rendu = await lire(await TOUT_COCHER(req('cultures/bulk-fait', 'POST', { ids: [a.id, b.id], type: 'semis', versions: { [a.id]: a.version, [b.id]: b.version } })))
    expect(rendu.updated).toBe(1)
    expect(rendu.refusees).toEqual([{ id: b.id, error: 'Culture corrigée ou remplacée sur un autre poste depuis l’affichage : elle n’a pas été cochée. Vérifiez sa ligne.' }])
    expect((await db.culture.findMany({ where: { id: { in: [a.id, b.id] } }, orderBy: { id: 'asc' }, select: { semisFait: true } })).map((c) => c.semisFait)).toEqual([true, false])
    // Sans versions (ancien écran), tout se coche comme avant.
    expect((await lire(await TOUT_COCHER(req('cultures/bulk-fait', 'POST', { ids: [b.id], type: 'semis' })))).updated).toBe(1)
  })

  // Fiche du 2026-12-31 : la péremption d'un lot vendu, ramenée avant sa vente, était acceptée sans un mot.
  it('la péremption d’un lot vendu ne passe avant sa vente qu’après confirmation, et la vente reste', async () => {
    const c = await culture()
    const r = await peser(c.id, 2, -9)
    await lire(await CHANGER(req(`recoltes/${r.id}`, 'PATCH', { datePeremption: jour(-1) }), params(r.id)))
    await lire(await vendre(r.id, -2))
    const corrigee = { date: jour(-9), quantite: 2, notes: null, datePeremption: new Date(`${jour(-3)}T00:00:00.000Z`).toISOString() }
    const question = await lire(await CORRIGER(req(`recoltes/${r.id}`, 'PUT', corrigee), params(r.id)), 409)
    expect(question).toMatchObject({ code: 'PEREMPTION_AVANT_VENTE', champ: 'datePeremption' })
    expect(question.error).toMatch(/Ce lot a été vendu le .* La vente reste enregistrée telle quelle/)
    expect(jourDe((await lot(r.id)).datePeremption)).toBe(jour(-1))
    // Confirmée : la date est corrigée, la vente et son jour ne bougent pas.
    await lire(await CORRIGER(req(`recoltes/${r.id}`, 'PUT', { ...corrigee, confirmerPeremption: true }), params(r.id)))
    const apres = await lot(r.id)
    expect([jourDe(apres.datePeremption), apres.statut, jourDe(apres.dateVente)]).toEqual([jour(-3), 'vendu', jour(-2)])
    // Par l'autre chemin de correction (PATCH), la même question.
    expect(await lire(await CHANGER(req(`recoltes/${r.id}`, 'PATCH', { datePeremption: jour(-4) }), params(r.id)), 409)).toMatchObject({ code: 'PEREMPTION_AVANT_VENTE' })
    expect(jourDe((await lot(r.id)).datePeremption)).toBe(jour(-3))
    // Une péremption qui ne contredit pas la vente ne demande rien ; le jour même de la vente non plus.
    await lire(await CORRIGER(req(`recoltes/${r.id}`, 'PUT', { ...corrigee, datePeremption: new Date(`${jour(-2)}T00:00:00.000Z`).toISOString() }), params(r.id)))
    expect(jourDe((await lot(r.id)).datePeremption)).toBe(jour(-2))
  })

  // Contre-relecture : donner hors délai puis corriger la date contournait la confirmation demandée au don.
  it('un lot donné redaté dans un délai garde la trace de la correction', async () => {
    const c = await culture()
    await traiter(c.id)
    const r = await peser(c.id, 2, -3)
    await lire(await CHANGER(req(`recoltes/${r.id}`, 'PATCH', { statut: 'don', quantiteSortie: 2 }), params(r.id)))
    expect((await lot(r.id)).notes).toBeNull()
    await lire(await CORRIGER(req(`recoltes/${r.id}`, 'PUT', { date: jour(-4), quantite: 2 }), params(r.id)))
    expect((await lot(r.id)).notes).toMatch(/^Date de récolte corrigée le \d{2}\/\d{2}\/\d{4} : elle tombe dans un délai avant récolte \(Produit fictif du /)
    // Redaté hors délai, rien de plus n'est écrit.
    const notes = (await lot(r.id)).notes
    await lire(await CORRIGER(req(`recoltes/${r.id}`, 'PUT', { date: jour(-3), quantite: 2 }), params(r.id)))
    expect((await lot(r.id)).notes).toBe(notes)
  })

  // Contre-relecture du 2027-01-01 : la part donnée suivait la date corrigée sur le reste, sans un mot.
  it('une part donnée hors délai, redatée sous un délai par la correction du reste, en garde la trace', async () => {
    const c = await culture()
    await traiter(c.id)
    const pesee = await peser(c.id, 10, -3)
    await lire(await CHANGER(req(`recoltes/${pesee.id}`, 'PATCH', { statut: 'don', quantiteSortie: 3 }), params(pesee.id)))
    const parts = await db.recolte.findMany({ where: { userId: auth.id, OR: [{ id: pesee.id }, { recolteOrigineId: pesee.id }] }, orderBy: { id: 'asc' } })
    const donnee = parts.find((p) => p.statut === 'don')!
    const reste = parts.find((p) => p.statut === 'en_stock')!
    expect([donnee.quantite, reste.quantite]).toEqual([3, 7])
    expect(donnee.notes ?? '').not.toMatch(/délai avant récolte/)

    await lire(await CORRIGER(req(`recoltes/${reste.id}`, 'PUT', { date: jour(-4), quantite: 7 }), params(reste.id)))
    const [apresDon, apresReste] = [await lot(donnee.id), await lot(reste.id)]
    expect([jourDe(apresDon.date), jourDe(apresReste.date)]).toEqual([jour(-4), jour(-4)])
    expect(apresDon.notes).toMatch(/Date de récolte corrigée le \d{2}\/\d{2}\/\d{4} : elle tombe dans un délai avant récolte \(Produit fictif du /)
    expect(apresDon.version).toBeGreaterThan(donnee.version)
    // Le reste, encore en stock, n'a rien à tracer : sa vente sera jugée au jour corrigé.
    expect(apresReste.notes ?? '').not.toMatch(/délai avant récolte/)
  })

  // Contre-relecture : le même don saisi depuis Stocks > Consommations prenait le lot sous délai sans un mot.
  it('Stocks > Consommations : un don qui prend un lot sous délai se confirme aussi ; une perte non', async () => {
    for (const id of ['Don', 'Pertes']) await db.destination.upsert({ where: { id }, create: { id }, update: {} })
    const c = await culture()
    await traiter(c.id)
    const r = await peser(c.id, 5, -4)
    const sortir = (corps: object) => SORTIR_DU_STOCK(req('consommations', 'POST', { especeId, quantite: 2, unite: 'kg', ...corps }))
    const refus = await lire(await sortir({ destinationId: 'Don' }), 409)
    expect(refus).toMatchObject({ code: 'DAR_A_CONFIRMER', traitements: [{ produit: 'Produit fictif' }] })
    // Personne n'a choisi de lot ici : le message dit lequel la sortie prendrait.
    expect(refus.error).toMatch(/^Délai avant récolte en cours sur un lot que cette sortie prendrait dans le stock\. .*Produit fictif/)
    // Rien n'est sorti : ni en-tête, ni part de lot.
    expect(await db.consommation.count({ where: { userId: auth.id } })).toBe(0)
    expect(await lot(r.id)).toMatchObject({ statut: 'en_stock', quantite: 5 })
    // `confirmerDar: false` n'est pas une erreur de saisie, et une confirmation sans l'empreinte montrée se redemande.
    await lire(await sortir({ destinationId: 'Don', confirmerDar: false }), 409)
    await lire(await sortir({ destinationId: 'Don', confirmerDar: true }), 409)
    expect(await db.consommation.count({ where: { userId: auth.id } })).toBe(0)
    const sortie = await lire(await sortir({ destinationId: 'Don', confirmerDar: true, darVu: refus.darVu, notes: 'Banque alimentaire fictive' }), 201)
    expect(sortie.notes).toMatch(/^Banque alimentaire fictive · Don confirmé le \d{2}\/\d{2}\/\d{4} pendant un délai avant récolte \(Produit fictif du /)
    const part = await db.recolte.findFirstOrThrow({ where: { userId: auth.id, consommationId: sortie.id } })
    expect(part).toMatchObject({ statut: 'don', quantite: 2 })
    expect(part.notes).toMatch(/Don confirmé le .* pendant un délai avant récolte/)
    // Le reste du lot, encore en stock, ne porte pas la trace.
    expect((await lot(r.id)).notes).toBeNull()
    // La part sortie a changé de notes : sa version a avancé, une fiche restée ouverte ne l'écrase pas.
    expect(part.version).toBeGreaterThan(0)
    // Le don annulé dans Consommations, la part rendue au stock ne garde pas sa confirmation.
    await lire(await ANNULER_SORTIE(req(`consommations/${sortie.id}`, 'DELETE'), { params: Promise.resolve({ id: String(sortie.id) }) }))
    const rendue = await db.recolte.findUniqueOrThrow({ where: { id: part.id } })
    expect(rendue).toMatchObject({ statut: 'en_stock', consommationId: null })
    // Seule la confirmation part : la note de scission de la part reste.
    expect(rendue.notes).toMatch(/^Part sortie de la récolte #\d+$/)
    // Une perte se note sans confirmation ; un lot pesé après le délai se donne sans rien demander.
    await lire(await sortir({ destinationId: 'Pertes' }), 201)
    const libre = await db.culture.create({ data: { userId: auth.id, especeId, annee: Number(jour().slice(0, 4)), dateSemis: midi(-60), semisFait: true, dateRecolte: midi(0) } })
    await db.recolte.updateMany({ where: { userId: auth.id, statut: 'en_stock' }, data: { statut: 'perte' } })
    await peser(libre.id, 2, -1)
    await lire(await sortir({ destinationId: 'Don' }), 201)
  })

  // QA-15 : prix, total et chiffre d'affaires d'une vente facturée s'affichaient « — », même en euros.
  it('le registre sert la devise d’une vente facturée, et les avoirs émis sur sa facture', async () => {
    const c = await culture()
    const lot = await peser(c.id, 6, -1)
    const client = await db.client.create({ data: { userId: auth.id, nom: 'Épicerie fictive' } })
    const vendu = await lire(await CHANGER(req(`recoltes/${lot.id}`, 'PATCH', { statut: 'vendu', dateVente: jour(), prixKg: 2, prixTotal: 12, quantiteVendue: 6, clientId: client.id, clientNom: client.nom, creerFacture: true }), params(lot.id)))
    expect(vendu.factureId).toBeTruthy()
    const ventes = async () => (await lire(await LIRE(req('recoltes?statut=vendu')))).data as Array<{ id: number; monnaie?: string | null; avoirsTTC?: number; emetteurSnapshot?: unknown }>
    expect(await ventes()).toMatchObject([{ id: lot.id, monnaie: 'EUR', avoirsTTC: 0 }])
    // Seule la devise sort, pas l'instantané de l'émetteur.
    expect((await ventes())[0]).not.toHaveProperty('emetteurSnapshot')
    // Avoir de 5 € émis sur la facture : la vente en porte sa part.
    const facture = await db.facture.findUniqueOrThrow({ where: { id: vendu.factureId } })
    // Même pièce, en avoir : les champs vides et les clés uniques ne se recopient pas.
    const copie = Object.fromEntries(Object.entries(facture).filter(([cle, valeur]) => valeur !== null && !['id', 'numero', 'cleCreationStock', 'createdAt', 'updatedAt'].includes(cle)))
    await db.facture.create({ data: { ...copie, numero: `AV-ESSAI-${auth.id.slice(0, 8)}`, type: 'avoir', statut: 'emise', factureOrigineId: facture.id, totalHT: 4.74, totalTVA: 0.26, totalTTC: 5 } as never })
    expect(await ventes()).toMatchObject([{ id: lot.id, monnaie: 'EUR', avoirsTTC: 5 }])
    // Un lot en stock ne porte pas de devise de vente.
    const stock = await peser(c.id, 1, -1)
    const lignes = (await lire(await LIRE(req('recoltes')))).data as Array<{ id: number; monnaie?: string }>
    expect(lignes.find((l) => l.id === stock.id)).not.toHaveProperty('monnaie')
  })
})
