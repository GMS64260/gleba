/**
 * Un lot ne produit rien avant d'arriver, ne perd pas plus de têtes qu'il n'en a
 * reçu, et ne se supprime pas sur une réponse donnée à une fiche corrigée depuis
 * (fiches du 2027-01-02). Par les routes de l'écran, sur PostgreSQL. Seule
 * l'identité est simulée.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)
vi.mock('@/lib/abonnement/serveur', () => ({ serviceAutorise: async () => true }))

import db from '@/lib/prisma'
import { avecEtatVu, vueFicheElevage } from '@/lib/api/etat-vu'
import { jourLocalISO } from '@/lib/jour-civil'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { PATCH as corrigerAbattage } from './abattages/route'
import { DELETE as supprimerAnimal, PUT as corrigerAnimal } from './animaux/[id]/route'
import { POST as traire } from './collectes-lait/route'
import { PATCH as corrigerDistribution, POST as distribuer } from './consommations-aliments/route'
import { DELETE as supprimerLot, PATCH as corrigerLot } from './lots/route'
import { DELETE as supprimerNaissance, PATCH as corrigerNaissance } from './naissances/route'
import { PATCH as corrigerPonte, POST as ramasser } from './production-oeufs/route'
import { POST as recolterRuche } from './production-ruche/route'

type Corps = Record<string, unknown>
const env = (method: string, corps: object) => new NextRequest('http://localhost/api/elevage/x', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps) })
const lire = async (r: Response, statut: number) => { const c = await r.json(); expect(r.status, JSON.stringify(c)).toBe(statut); return c }
const jour = (decalage: number) => { const d = new Date(`${jourLocalISO(new Date())}T00:00:00.000Z`); d.setUTCDate(d.getUTCDate() + decalage); return d }
const iso = (decalage: number) => jour(decalage).toISOString().slice(0, 10)
const especes: string[] = []

describe.skipIf(!BASE_JETABLE)('élevage : avant l’entrée, au-delà de l’effectif, après une correction', () => {
  let userId: string, poule: string, chevre: string
  beforeEach(async () => {
    userId = await creerFerme()
    poule = randomUUID(); chevre = randomUUID(); especes.push(poule, chevre)
    await db.especeAnimale.create({ data: { id: poule, nom: `Poule ${poule}`, type: 'volaille', production: 'oeufs' } })
    await db.especeAnimale.create({ data: { id: chevre, nom: `Chèvre ${chevre}`, type: 'caprin', production: 'lait' } })
  })
  afterAll(async () => { await db.$disconnect() })

  const lot = (plus: Corps = {}) => db.lotAnimaux.create({ data: { userId, especeAnimaleId: poule, nom: 'Poules fictives', quantiteInitiale: 12, quantiteActuelle: 12, dateArrivee: jour(-10), ...plus } })
  const perdre = async (lotId: number, tetes: number, decalage: number) => {
    await db.mouvementEffectifLot.create({ data: { userId, lotId, date: jour(decalage), nature: 'mort', quantite: -tetes } })
    await db.lotAnimaux.update({ where: { id: lotId }, data: { quantiteActuelle: { decrement: tetes } } })
  }
  const effectif = async (id: number) => { const l = await db.lotAnimaux.findUniqueOrThrow({ where: { id } }); return [l.quantiteInitiale, l.quantiteActuelle] }

  describe('suppression confirmée sur une fiche corrigée depuis', () => {
    const effacer = (id: number, vue?: { version: number; statut: string }) => {
      const url = `http://localhost/api/elevage/lots?id=${id}`
      return supprimerLot(new NextRequest(vue ? avecEtatVu(url, vueFicheElevage(vue)) : url, { method: 'DELETE' }))
    }

    it('le lot enrichi d’un prix d’achat reste, avec sa charge ; relu, sa suppression retire les deux', async () => {
      const vu = await lot()
      await lire(await corrigerLot(env('PATCH', { id: vu.id, prixAchatTotal: 84, versionLue: vu.version })), 200)
      expect(await db.depenseManuelle.count({ where: { userId } })).toBe(1)
      expect(await lire(await effacer(vu.id, vu), 409)).toMatchObject({ code: 'FICHE_CHANGEE', error: expect.stringMatching(/^Ce lot a changé/) })
      expect([await db.lotAnimaux.count({ where: { userId } }), await db.depenseManuelle.count({ where: { userId } })]).toEqual([1, 1])
      await lire(await effacer(vu.id, await db.lotAnimaux.findUniqueOrThrow({ where: { id: vu.id } })), 200)
      expect([await db.lotAnimaux.count({ where: { userId } }), await db.depenseManuelle.count({ where: { userId } })]).toEqual([0, 0])
      await lire(await effacer(vu.id), 404)
    })

    it('le lot d’un autre compte est introuvable, et un lot qui porte une collecte reste', async () => {
      const autre = await lot()
      userId = await creerFerme()
      await lire(await effacer(autre.id, autre), 404)
      const mien = await lot()
      await lire(await ramasser(env('POST', { lotId: mien.id, date: iso(-1), quantite: 3 })), 201)
      expect((await lire(await effacer(mien.id, mien), 409)).error).toContain('porte 1 production')
      expect(await db.lotAnimaux.count({ where: { id: { in: [autre.id, mien.id] } } })).toBe(2)
    })

    it('un animal dont le prix vient d’être saisi reste aussi', async () => {
      const vu = await db.animal.create({ data: { userId, especeAnimaleId: chevre, nom: 'Chèvre fictive', sexe: 'femelle', dateArrivee: jour(-10) } })
      const contexte = { params: Promise.resolve({ id: String(vu.id) }) }
      const effacerAnimal = (fiche: typeof vu) => supprimerAnimal(new NextRequest(avecEtatVu(`http://localhost/api/elevage/animaux/${vu.id}`, vueFicheElevage(fiche)), { method: 'DELETE' }), contexte)
      await lire(await corrigerAnimal(env('PUT', { prixAchat: 120, versionLue: vu.version }), contexte), 200)
      expect(await lire(await effacerAnimal(vu), 409)).toMatchObject({ code: 'FICHE_CHANGEE', error: expect.stringMatching(/^Cet animal a changé/) })
      expect([await db.animal.count({ where: { userId } }), await db.depenseManuelle.count({ where: { userId } })]).toEqual([1, 1])
      await lire(await effacerAnimal(await db.animal.findUniqueOrThrow({ where: { id: vu.id } })), 200)
      expect([await db.animal.count({ where: { userId } }), await db.depenseManuelle.count({ where: { userId } })]).toEqual([0, 0])
    })
  })

  describe('production avant l’entrée', () => {
    const refus = { code: 'AVANT_ENTREE', champ: 'date', error: expect.any(String) }

    it('sept œufs la veille de l’arrivée sont refusés, même forcés ; le jour même passe, et n’y recule pas', async () => {
      const { id: lotId } = await lot()
      const ponte = { lotId, date: iso(-11), quantite: 7 }
      for (const force of [{}, { overrideCoherence: true, confirmerDoublon: true }]) expect(await lire(await ramasser(env('POST', { ...ponte, ...force })), 422)).toMatchObject(refus)
      const { data } = await lire(await ramasser(env('POST', { ...ponte, date: iso(-10) })), 201)
      expect(await lire(await corrigerPonte(env('PATCH', { id: data.id, date: iso(-11) })), 422)).toMatchObject(refus)
      expect((await db.productionOeuf.findMany({ where: { userId } })).map((p) => [p.date.toISOString().slice(0, 10), p.quantite])).toEqual([[iso(-10), 7]])
    })

    it('une ponte déjà mal datée se corrige encore, sans redate', async () => {
      const { id: lotId } = await lot()
      const ancienne = await db.productionOeuf.create({ data: { userId, lotId, date: jour(-12), quantite: 7 } })
      await lire(await corrigerPonte(env('PATCH', { id: ancienne.id, date: iso(-12), quantite: 6 })), 200)
      await lire(await corrigerPonte(env('PATCH', { id: ancienne.id, date: iso(-9) })), 200)
    })

    it('ni lait ni miel non plus, et rien n’est contrôlé sans date d’entrée', async () => {
      const animal = await db.animal.create({ data: { userId, especeAnimaleId: chevre, nom: 'Chèvre fictive', sexe: 'femelle', dateArrivee: jour(-10) } })
      const traite = { animalId: animal.id, traite: 'Matin', quantiteLitres: 2 }
      expect(await lire(await traire(env('POST', { ...traite, date: iso(-11) })), 422)).toMatchObject(refus)
      await lire(await traire(env('POST', { ...traite, date: iso(-10) })), 201)
      const ruche = randomUUID(); especes.push(ruche)
      await db.especeAnimale.create({ data: { id: ruche, nom: `Abeille ${ruche}`, type: 'apiculture', production: 'miel' } })
      const rucher = await lot({ especeAnimaleId: ruche }), ancien = await lot({ especeAnimaleId: ruche, dateArrivee: null })
      const miel = { date: iso(-11), produit: 'miel', quantite: 5, unite: 'kg' }
      expect(await lire(await recolterRuche(env('POST', { ...miel, lotId: rucher.id })), 422)).toMatchObject(refus)
      await lire(await recolterRuche(env('POST', { ...miel, lotId: ancien.id })), 201)
      expect([await db.collecteLait.count({ where: { userId } }), await db.productionRuche.count({ where: { userId } })]).toEqual([1, 1])
    })

    it('aucun aliment ne sort pour un lot absent : ni distribution, ni stock, ni charge', async () => {
      const { id: lotId } = await lot()
      const alimentId = `granules-${randomUUID()}`
      await db.aliment.create({ data: { id: alimentId, nom: 'Granulés fictifs', ownerUserId: userId, origine: 'prive', prix: 0.62 } })
      await db.userStockAliment.create({ data: { userId, alimentId, stock: 8.5, prix: 0.62 } })
      const etat = async () => [(await db.userStockAliment.findFirstOrThrow({ where: { userId } })).stock, (await db.consommationAliment.findMany({ where: { userId } })).map((c) => c.date.toISOString().slice(0, 10)), (await db.depenseManuelle.findMany({ where: { userId } })).map((d) => d.montant)]
      const repas = { alimentId, lotId, date: iso(-11), quantite: 1.5 }
      for (const force of [{}, { overrideStock: true }]) expect(await lire(await distribuer(env('POST', { ...repas, ...force })), 422)).toMatchObject(refus)
      expect(await etat()).toEqual([8.5, [], []])
      const { data } = await lire(await distribuer(env('POST', { ...repas, date: iso(-10) })), 201)
      expect(await lire(await corrigerDistribution(env('PATCH', { ...repas, id: data.id })), 422)).toMatchObject(refus)
      expect(await etat()).toEqual([7, [iso(-10)], [0.93]])
      // Le lot ne peut plus être arrivé après ce repas ; sans lot, la même date passe.
      expect((await lire(await corrigerLot(env('PATCH', { id: lotId, dateArrivee: iso(-9) })), 422)).error).toContain('Une distribution d’aliment est notée')
      await lire(await corrigerDistribution(env('PATCH', { ...repas, id: data.id, lotId: null })), 200)
      await lire(await corrigerDistribution(env('PATCH', { ...repas, id: data.id, lotId })), 422)
      await db.consommationAliment.deleteMany({ where: { alimentId } })
      await db.aliment.delete({ where: { id: alimentId } })
    })

    it('l’arrivée ne se repousse pas après une ponte notée, mais s’avance et se repousse jusqu’à elle', async () => {
      const { id } = await lot()
      await lire(await ramasser(env('POST', { lotId: id, date: iso(-8), quantite: 5 })), 201)
      const arriver = (decalage: number) => corrigerLot(env('PATCH', { id, dateArrivee: iso(decalage) }))
      expect(await lire(await arriver(-7), 422)).toMatchObject({ code: 'AVANT_ENTREE', error: expect.stringContaining('Une collecte d’œufs est notée') })
      await lire(await arriver(-8), 200)
      await lire(await arriver(-20), 200)
    })

    it('une arrivée repoussée pendant qu’une ponte s’enregistre : l’une des deux est refusée', async () => {
      for (let i = 0; i < 6; i++) {
        const { id: lotId } = await lot()
        const reponses = await Promise.all([ramasser(env('POST', { lotId, date: iso(-10), quantite: 4 })), corrigerLot(env('PATCH', { id: lotId, dateArrivee: iso(-5) }))])
        const statuts = reponses.map((r) => r.status)
        const [{ dateArrivee }, pontes] = [await db.lotAnimaux.findUniqueOrThrow({ where: { id: lotId } }), await db.productionOeuf.findMany({ where: { lotId } })]
        expect(pontes.every((p) => p.date >= dateArrivee!), JSON.stringify(statuts)).toBe(true)
        expect([[201, 422], [422, 200]], JSON.stringify(statuts)).toContainEqual(statuts)
      }
    })
  })

  describe('clôture confirmée pour un autre effectif', () => {
    const fermer = (id: number, plus: Corps = {}) => corrigerLot(env('PATCH', { id, statut: 'termine', ...plus }))
    const accord = (effectifConfirme: number) => ({ dateReforme: iso(0), forcerCloture: true, effectifConfirme })

    it('accordée pour douze têtes, elle n’en sort pas dix-sept', async () => {
      const { id } = await lot()
      expect(await lire(await fermer(id), 409)).toMatchObject({ code: 'LOT_NON_SOLDE', effectifRestant: 12 })
      await lire(await corrigerLot(env('PATCH', { id, quantiteInitiale: 17 })), 200)
      expect(await lire(await fermer(id, accord(12)), 409)).toMatchObject({ code: 'LOT_NON_SOLDE', effectifRestant: 17 })
      expect(await db.lotAnimaux.findUniqueOrThrow({ where: { id } })).toMatchObject({ statut: 'actif', dateReforme: null })
      await lire(await fermer(id, accord(17)), 200)
      expect((await db.lotAnimaux.findUniqueOrThrow({ where: { id } })).statut).toBe('termine')
    })

    it('corrigé au même instant, le lot ne se ferme jamais sur un nombre non confirmé', async () => {
      for (let i = 0; i < 6; i++) {
        const { id } = await lot()
        const [cloture, correction] = await Promise.all([fermer(id, accord(12)), corrigerLot(env('PATCH', { id, quantiteInitiale: 17 }))])
        expect(correction.status).toBe(200)
        // Fermé d'abord, à douze ; ou corrigé d'abord, et la clôture se confirme de nouveau.
        expect([(await db.lotAnimaux.findUniqueOrThrow({ where: { id } })).statut, cloture.status]).toEqual(cloture.status === 200 ? ['termine', 200] : ['actif', 409])
      }
    })
  })

  describe('plus de sorties que d’entrées', () => {
    it('douze ramenées à six après huit pertes : refusé ; à huit, le lot est vide', async () => {
      const { id } = await lot()
      await perdre(id, 8, -3)
      const corriger = (quantiteInitiale: number) => corrigerLot(env('PATCH', { id, quantiteInitiale }))
      expect(await lire(await corriger(6), 409)).toMatchObject({ code: 'SOLDE_LOT_NEGATIF', champ: 'quantiteInitiale', error: expect.stringMatching(/8 têtes/) })
      expect(await effectif(id)).toEqual([12, 4])
      await lire(await corriger(8), 200)
      expect(await effectif(id)).toEqual([8, 0])
      await lire(await corriger(12), 200)
      expect(await effectif(id)).toEqual([12, 4])
    })

    it('des têtes sorties sans date comptent aussi, et le message dit comment trancher', async () => {
      const { id } = await lot({ quantiteActuelle: 4 })
      expect(await lire(await corrigerLot(env('PATCH', { id, quantiteInitiale: 6 })), 409)).toMatchObject({ code: 'SOLDE_LOT_NEGATIF', error: expect.stringContaining('comptage') })
      expect(await effectif(id)).toEqual([12, 4])
      await lire(await corrigerLot(env('PATCH', { id, quantiteInitiale: 8 })), 200)
      expect(await effectif(id)).toEqual([8, 0])
    })

    it('un lot déjà impossible se répare par étapes, sans s’aggraver', async () => {
      const { id } = await lot({ quantiteInitiale: 6, quantiteActuelle: 0 })
      await db.mouvementEffectifLot.create({ data: { userId, lotId: id, date: jour(-3), nature: 'mort', quantite: -8 } })
      await lire(await corrigerLot(env('PATCH', { id, quantiteInitiale: 5 })), 409)
      await lire(await corrigerLot(env('PATCH', { id, quantiteInitiale: 7 })), 200)
      await lire(await corrigerLot(env('PATCH', { id, quantiteInitiale: 8 })), 200)
    })

    it('une naissance réduite, retirée ou repoussée ne laisse pas de morts sans vivants', async () => {
      const { id: lotId } = await lot({ quantiteInitiale: 2, quantiteActuelle: 6 })
      const n = await db.naissanceAnimale.create({ data: { userId, lotId, date: jour(-6), nombreNes: 4, nombreVivants: 4 } })
      await perdre(lotId, 5, -4)
      expect(await effectif(lotId)).toEqual([2, 1])
      const corriger = (corps: Corps) => corrigerNaissance(env('PATCH', { id: n.id, lotId, nombreNes: 4, nombreVivants: 4, ...corps }))
      for (const corps of [{ nombreVivants: 2 }, { date: iso(-3) }, { lotId: null }]) expect(await lire(await corriger(corps), 409)).toMatchObject({ code: 'SOLDE_LOT_NEGATIF' })
      expect(await lire(await supprimerNaissance(new NextRequest(`http://localhost/api/elevage/naissances?id=${n.id}`, { method: 'DELETE' })), 409)).toMatchObject({ code: 'SOLDE_LOT_NEGATIF' })
      expect(await effectif(lotId)).toEqual([2, 1])
      await lire(await corriger({ nombreVivants: 3 }), 200)
      expect(await effectif(lotId)).toEqual([2, 0])
      await lire(await corriger({ nombreNes: 5, nombreVivants: 5 }), 200)
      expect(await effectif(lotId)).toEqual([2, 2])
    })

    it('un abattage ne se redate pas avant la naissance qui l’a permis', async () => {
      const { id: lotId } = await lot({ quantiteInitiale: 2, quantiteActuelle: 3 })
      await db.naissanceAnimale.create({ data: { userId, lotId, date: jour(-6), nombreNes: 4, nombreVivants: 4 } })
      const a = await db.abattage.create({ data: { userId, lotId, date: jour(-4), quantite: 3, destination: 'auto_consommation' } })
      expect(await lire(await corrigerAbattage(env('PATCH', { id: a.id, date: iso(-7) })), 409)).toMatchObject({ code: 'SOLDE_LOT_NEGATIF' })
      await lire(await corrigerAbattage(env('PATCH', { id: a.id, date: iso(-5) })), 200)
    })

    it('une perte enregistrée pendant la correction : les deux ne passent pas ensemble', async () => {
      const { POST: noterMouvement } = await import('./lots/[id]/effectif/route')
      for (let i = 0; i < 5; i++) {
        const { id } = await lot()
        const perte = noterMouvement(env('POST', { date: iso(-1), nature: 'mort', quantite: 8 }), { params: Promise.resolve({ id: String(id) }) })
        const statuts = (await Promise.all([perte, corrigerLot(env('PATCH', { id, quantiteInitiale: 6 }))])).map((r) => r.status)
        const [initiale, actuelle] = await effectif(id)
        const pertes = -((await db.mouvementEffectifLot.aggregate({ where: { lotId: id }, _sum: { quantite: true } }))._sum.quantite ?? 0)
        expect([actuelle, statuts.filter((s) => s < 300).length], JSON.stringify(statuts)).toEqual([initiale - pertes, 1])
      }
    })
  })
})
