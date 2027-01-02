/**
 * Scénarios d'élevage de la revue du 2026-12-27, joués par les routes sur
 * PostgreSQL. Base jetable uniquement.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { PATCH as modifierAnimal } from '@/app/api/elevage/animaux/route'
import { PUT as ecrireAnimal } from '@/app/api/elevage/animaux/[id]/route'
import { POST as livrerLait } from '@/app/api/elevage/livraisons-lait/route'
import { PATCH as modifierLot } from '@/app/api/elevage/lots/route'
import { PATCH as modifierNaissance } from '@/app/api/elevage/naissances/route'
import { GET as paturage } from '@/app/api/elevage/paturage/route'
import { POST as peser } from '@/app/api/elevage/pesees/route'
import { DELETE as supprimerSoin, PATCH as modifierSoin, POST as creerSoin } from '@/app/api/elevage/soins/route'
import { PATCH as corrigerLotPharmacie } from '@/app/api/elevage/stock-medicaments/route'
import { POST as terminerTache } from '@/app/api/elevage/tournee/route'
import { vueConsigne } from '@/lib/elevage/consigne-tournee'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'

const jour = (j: string) => new Date(`${j}T00:00:00.000Z`)
/** Réponse de la route telle quelle : statut et corps. */
async function jouer(route: unknown, chemin: string, methode: string, corps?: object, id = '') {
  const r = await (route as (r: NextRequest, c: { params: Promise<{ id: string }> }) => Promise<Response>)(
    new NextRequest(`http://localhost/api/elevage/${chemin}`, { method: methode, ...(corps ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) } : {}) }),
    { params: Promise.resolve({ id }) },
  )
  return { statut: r.status, corps: await r.json() }
}
async function espece(nom: string, production = 'viande', plus: object = {}) {
  return (await prisma.especeAnimale.create({ data: { id: `${nom.toLowerCase()}_${randomUUID().slice(0, 8)}`, nom, type: 'mammifere_petit', production, ...plus } })).id
}

describe.skipIf(!BASE_JETABLE)("fiabilité de l'élevage (revue du 2026-12-27)", () => {
  afterAll(async () => { await prisma.$disconnect() })

  it('une naissance corrigée ne passe ni après un petit, ni après une pesée, et le reste se modifie', async () => {
    const userId = await creerFerme()
    const especeAnimaleId = await espece('Chevre', 'lait')
    const mere = await prisma.animal.create({ data: { userId, especeAnimaleId, nom: 'Rosalie', sexe: 'femelle', dateNaissance: jour('2022-03-01') } })
    await prisma.animal.create({ data: { userId, especeAnimaleId, nom: 'Lilas', mereId: mere.id, dateNaissance: jour('2025-02-10') } })
    for (const [route, methode, chemin, id] of [[modifierAnimal, 'PATCH', 'animaux', ''], [ecrireAnimal, 'PUT', `animaux/${mere.id}`, String(mere.id)]] as const) {
      const refus = await jouer(route, chemin, methode, { id: mere.id, especeAnimaleId, nom: 'Rosalie', sexe: 'femelle', dateNaissance: '2025-06-01' }, id)
      expect([refus.statut, refus.corps.champ]).toEqual([422, 'dateNaissance'])
      expect(refus.corps.error).toContain('Lilas')
    }
    expect((await jouer(modifierAnimal, 'animaux', 'PATCH', { id: mere.id, dateNaissance: '2022-04-01' })).statut).toBe(200)

    const jeune = await prisma.animal.create({ data: { userId, especeAnimaleId, nom: 'Muguet', dateNaissance: jour('2026-05-01') } })
    const avant = await jouer(peser, 'pesees', 'POST', { animalId: jeune.id, date: '2026-04-20', poidsKg: 4 })
    expect(avant.statut).toBe(422)
    expect((await jouer(peser, 'pesees', 'POST', { animalId: jeune.id, date: '2026-05-01', poidsKg: 3.4 })).statut).toBeLessThan(300)
    expect((await jouer(modifierAnimal, 'animaux', 'PATCH', { id: jeune.id, dateNaissance: '2026-05-12' })).statut).toBe(422)
    expect(await prisma.pesee.count({ where: { userId } })).toBe(1)
  })

  it("un lot habité ne change pas d'espèce, un lot vide si", async () => {
    const userId = await creerFerme()
    const chevre = await espece('Chevre'), brebis = await espece('Brebis')
    const lot = await prisma.lotAnimaux.create({ data: { userId, especeAnimaleId: chevre, nom: 'Bergerie', quantiteInitiale: 1, quantiteActuelle: 1 } })
    const animal = await prisma.animal.create({ data: { userId, especeAnimaleId: chevre, nom: 'Rosalie', lotId: lot.id } })
    const refus = await jouer(modifierLot, 'lots', 'PATCH', { id: lot.id, especeAnimaleId: brebis })
    expect([refus.statut, refus.corps.code]).toEqual([409, 'LOT_AUTRE_ESPECE'])
    expect(refus.corps.error).toContain('Rosalie')
    await prisma.animal.update({ where: { id: animal.id }, data: { lotId: null } })
    expect((await jouer(modifierLot, 'lots', 'PATCH', { id: lot.id, especeAnimaleId: brebis })).statut).toBe(200)
  })

  it('une mise bas qui clôt une saillie garde sa mère', async () => {
    const userId = await creerFerme()
    const especeAnimaleId = await espece('Chevre', 'lait')
    const [rosalie, lilas] = await Promise.all(['Rosalie', 'Lilas'].map((nom) => prisma.animal.create({ data: { userId, especeAnimaleId, nom, sexe: 'femelle' } })))
    const saillie = await prisma.saillie.create({ data: { userId, femelleId: rosalie.id, date: jour('2026-01-10'), dateMiseBasAttendue: jour('2026-06-09'), type: 'naturelle' } })
    const naissance = await prisma.naissanceAnimale.create({ data: { userId, mereId: rosalie.id, saillieId: saillie.id, date: jour('2026-06-10'), nombreNes: 2, nombreVivants: 2 } })
    const corps = { id: naissance.id, date: '2026-06-10', nombreNes: 2, nombreVivants: 2 }
    const refus = await jouer(modifierNaissance, 'naissances', 'PATCH', { ...corps, mereId: lilas.id })
    expect([refus.statut, refus.corps.code]).toEqual([409, 'MISE_BAS_LIEE_A_UNE_SAILLIE'])
    expect((await jouer(modifierNaissance, 'naissances', 'PATCH', { ...corps, mereId: rosalie.id, notes: 'Sans aide' })).statut).toBe(200)
    expect((await prisma.naissanceAnimale.findUniqueOrThrow({ where: { id: naissance.id } })).mereId).toBe(rosalie.id)
  })

  it('une livraison de lait vaut au moins un centilitre et ne se date pas demain', async () => {
    const userId = await creerFerme()
    const livrer = (litres: number, date: string) => jouer(livrerLait, 'livraisons-lait', 'POST', { litres, date, confirmerLaitIndisponible: true })
    const infime = await livrer(0.004, '2026-12-01')
    expect(infime.statut).toBe(400)
    expect(infime.corps.error).toContain('centilitre')
    expect((await livrer(20, new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10))).statut).toBe(422)
    expect((await livrer(20.5, '2026-12-01')).statut).toBeLessThan(300)
    expect((await prisma.livraisonLait.findMany({ where: { userId } })).map((l) => Number(l.litres))).toEqual([20.5])
  })

  it('le rappel d’un soin suit son animal, et sa suppression demande quoi en faire', async () => {
    const userId = await creerFerme()
    const especeAnimaleId = await espece('Chevre', 'lait')
    const [rosalie, lilas] = await Promise.all(['Rosalie', 'Lilas'].map((nom) => prisma.animal.create({ data: { userId, especeAnimaleId, nom } })))
    const saisir = async (animalId: number, date: string, datePrevue: string) => {
      const r = await jouer(creerSoin, 'soins', 'POST', { animalId, type: 'Vaccination', produit: 'Vaccin fictif', date, datePrevue, fait: true, tempsAttenteLaitJ: 0, tempsAttenteViandeJ: 0 })
      expect(r.statut, JSON.stringify(r.corps)).toBeLessThan(300)
      return r.corps.data.id as number
    }
    const rappels = () => prisma.soinAnimal.findMany({ where: { userId, fait: false }, select: { animalId: true }, orderBy: { id: 'asc' } })
    const soin = await saisir(rosalie.id, '2026-12-01', '2027-01-10')
    expect(await rappels()).toEqual([{ animalId: rosalie.id }])

    const deplace = await jouer(modifierSoin, 'soins', 'PATCH', { id: soin, animalId: lilas.id })
    expect(deplace.statut, JSON.stringify(deplace.corps)).toBe(200)
    expect(await rappels()).toEqual([{ animalId: lilas.id }])

    const annulation = { nature: 'erreur_saisie', motif: 'Saisi deux fois' }
    const question = await jouer(supprimerSoin, `soins?id=${soin}`, 'DELETE', { annulation })
    expect([question.statut, question.corps.code, question.corps.rappels?.length]).toEqual([409, 'RAPPELS_A_DECIDER', 1])
    expect(await prisma.soinAnimal.count({ where: { id: soin } })).toBe(1)
    const fin = await jouer(supprimerSoin, `soins?id=${soin}`, 'DELETE', { annulation, rappels: 'annuler' })
    expect([fin.statut, fin.corps.rappelsAnnules]).toEqual([200, 1])
    expect(await prisma.soinAnimal.count({ where: { userId } })).toBe(0)

    // « Garder » laisse le rappel, et le rappel d'un autre soin n'est jamais touché.
    const premier = await saisir(rosalie.id, '2026-12-02', '2027-01-11')
    await saisir(rosalie.id, '2026-12-05', '2027-01-20')
    expect((await jouer(supprimerSoin, `soins?id=${premier}`, 'DELETE', { annulation, rappels: 'annuler' })).corps.rappelsAnnules).toBe(1)
    expect(await rappels()).toHaveLength(1)
  })

  it('un lot de pharmacie se corrige sans écraser une dose prélevée entre-temps', async () => {
    const userId = await creerFerme()
    const nom = `Produit fictif ${randomUUID()}`
    const produit = await prisma.produitVeterinaire.create({ data: { id: nom, nom } })
    const lot = await prisma.stockMedicamentElevage.create({ data: { userId, produitId: produit.id, numeroLot: 'L1', quantite: 50, unite: 'mL', notes: 'Frigo' } })
    const corrige = await jouer(corrigerLotPharmacie, 'stock-medicaments', 'PATCH', { id: lot.id, quantite: 45, quantiteLue: 50 })
    expect([corrige.statut, corrige.corps.data.quantite, corrige.corps.data.produit.nom]).toEqual([200, 45, nom])
    expect(corrige.corps.data.notes).toMatch(/^Frigo\nQuantité corrigée le .+ : 50 mL → 45 mL\.$/)
    await prisma.stockMedicamentElevage.update({ where: { id: lot.id }, data: { quantite: 40 } })
    const perime = await jouer(corrigerLotPharmacie, 'stock-medicaments', 'PATCH', { id: lot.id, quantite: 60, quantiteLue: 45 })
    expect([perime.statut, perime.corps.code]).toEqual([409, 'STOCK_CHANGE'])
    // La péremption seule ne touche ni la quantité ni les notes.
    const date = await jouer(corrigerLotPharmacie, 'stock-medicaments', 'PATCH', { id: lot.id, datePeremption: '2027-08-01' })
    expect([date.corps.data.quantite, date.corps.data.notes]).toEqual([40, corrige.corps.data.notes])
  })

  it('un rucher posé sur une parcelle ne la pâture pas', async () => {
    const userId = await creerFerme()
    const abeille = await espece('Abeille', 'miel'), chevre = await espece('Chevre', 'lait')
    const parcelle = await prisma.parcelleGeo.create({ data: { userId, nom: 'Pré du haut', geometry: JSON.stringify({ type: 'Polygon', coordinates: [[[0, 43], [0.01, 43], [0.01, 43.01], [0, 43]]] }), surface: 1, usage: 'prairie' } })
    await prisma.lotAnimaux.create({ data: { userId, especeAnimaleId: abeille, nom: 'Rucher', quantiteInitiale: 12, quantiteActuelle: 12, parcelleGeoId: parcelle.id } })
    const lire = async () => {
      const { corps } = await jouer(paturage, 'paturage', 'GET')
      return corps.data.find((p: { id: string }) => p.id === parcelle.id)
    }
    const avecRucher = await lire()
    expect([avecRucher.totalTetes, avecRucher.ugb, avecRucher.joursOccupation, avecRucher.lots.map((l: { rucher?: boolean }) => l.rucher)]).toEqual([0, 0, null, [true]])
    await prisma.animal.create({ data: { userId, especeAnimaleId: chevre, nom: 'Rosalie', parcelleGeoId: parcelle.id, dateNaissance: jour('2022-03-01') } })
    expect((await lire()).totalTetes).toBe(1)
  })

  it('une tâche hebdomadaire garde son heure au passage à l’heure d’hiver', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-20T06:00:00Z') })
    try {
      const userId = await creerFerme()
      const tache = await prisma.tacheTerrainElevage.create({ data: { userId, titre: 'Eau au pré', prochaineEcheance: new Date('2026-10-20T05:30:00Z'), recurrenceJours: 7 } })
      const r = await jouer(terminerTache, 'tournee', 'POST', { tacheId: tache.id, dateEcheance: '2026-10-20T05:30:00.000Z', clientOperationId: randomUUID() })
      expect(r.statut, JSON.stringify(r.corps)).toBe(200)
      // 7 h 30 à Paris : 5 h 30 UTC en été, 6 h 30 UTC après le 25 octobre.
      expect((await prisma.tacheTerrainElevage.findUniqueOrThrow({ where: { id: tache.id } })).prochaineEcheance.toISOString()).toBe('2026-10-27T06:30:00.000Z')
    } finally { vi.useRealTimers() }
  })

  // Fiche du 2026-12-31 : « cuve nord » cochée hors connexion validait « cuve sud », qui l'avait remplacée au
  // bureau à la même échéance ; la nouvelle consigne, désactivée, disparaissait de la tournée.
  it('une consigne remplacée à échéance inchangée n’est pas validée par la case cochée avant', async () => {
    const userId = await creerFerme()
    const echeance = new Date(Date.now() - 3_600_000)
    const tache = await prisma.tacheTerrainElevage.create({ data: { userId, titre: 'Cuve nord', description: 'Vérifier le flotteur', categorie: 'controle', prochaineEcheance: echeance } })
    // Hors connexion, la case est cochée sur ce que le téléphone montrait.
    const cochee = { tacheId: tache.id, dateEcheance: echeance.toISOString(), dateRealisation: new Date().toISOString(), clientOperationId: randomUUID(), vu: vueConsigne(tache) }
    // Au bureau, la consigne est remplacée, à la même échéance.
    await prisma.tacheTerrainElevage.update({ where: { id: tache.id }, data: { titre: 'Cuve sud', description: 'Vérifier la vanne' } })
    const refus = await jouer(terminerTache, 'tournee', 'POST', cochee)
    expect([refus.statut, refus.corps.code]).toEqual([409, 'ECHEANCE_DEPLACEE'])
    expect(refus.corps.error).toContain('elle demande maintenant « Cuve sud »')
    expect(await prisma.tacheTerrainElevage.findUniqueOrThrow({ where: { id: tache.id } })).toMatchObject({ actif: true, titre: 'Cuve sud' })
    expect(await prisma.realisationTacheElevage.count({ where: { userId } })).toBe(0)
    // Cochée sur la consigne relue, elle est validée une fois ; le rejeu du même envoi ne la compte pas deux fois.
    const relue = await prisma.tacheTerrainElevage.findUniqueOrThrow({ where: { id: tache.id } })
    const envoi = { ...cochee, clientOperationId: randomUUID(), vu: vueConsigne(relue) }
    expect((await jouer(terminerTache, 'tournee', 'POST', envoi)).statut).toBe(200)
    expect((await jouer(terminerTache, 'tournee', 'POST', envoi)).corps.duplicate).toBe(true)
    expect([(await prisma.tacheTerrainElevage.findUniqueOrThrow({ where: { id: tache.id } })).actif, await prisma.realisationTacheElevage.count({ where: { userId } })]).toEqual([false, 1])
  })
})
