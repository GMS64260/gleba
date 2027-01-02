/**
 * Fiches du 2026-12-31 : un semis, un binage ou la perte d'un lot livré, dont la réponse se perd puis que
 * l'on ressaisit après rechargement, comptaient deux fois. Le serveur rend la première réponse sous la même
 * clé, dit s'il a été supprimé depuis sans le refaire, et sert la portée sous laquelle l'écran garde
 * cette clé. Base jetable uniquement.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { ENTETE_CLE_CREATION, ENTETE_DEJA_CREE, ENTETE_PORTEES_CREATION, GESTES_PAR_ADRESSE } from '@/lib/creation-cliente'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { GET as lireDepenses } from '@/app/api/comptabilite/depenses/route'
import { GET as lireFactures, POST as creerPiece } from '@/app/api/comptabilite/factures/route'
import { POST as creerDepense } from '@/app/api/comptabilite/depenses-manuelles/route'
import { POST as creerVente } from '@/app/api/comptabilite/ventes-manuelles/route'
import { GET as lireConsommations, POST as sortir } from '@/app/api/consommations/route'
import { GET as lireAffinage } from '@/app/api/elevage/affinage/route'
import { GET as lireAnimaux } from '@/app/api/elevage/animaux/route'
import { GET as lireRuche } from '@/app/api/elevage/production-ruche/route'
import { GET as lireStockOeufs } from '@/app/api/elevage/stock-oeufs/route'
import { GET as lireVentesElevage } from '@/app/api/elevage/ventes/route'
import { POST as creerCulture } from '@/app/api/cultures/route'
import { GET as lireEspeces } from '@/app/api/especes/route'
import { GET as lireInterventions, POST as intervenir } from '@/app/api/interventions/route'
import { GET as lirePlanches } from '@/app/api/planches/route'
import { GET as lirePortees } from '@/app/api/portees-creation/route'
import { GET as lireRecoltes, POST as peser } from '@/app/api/recoltes/route'
import { DELETE as retirerPesee } from '@/app/api/recoltes/[id]/route'
import { POST as annulerRecolte } from '@/app/api/cultures/[id]/annuler-recolte/route'
import { POST as cueillir } from '@/app/api/arbres/recoltes/route'

type Route = (r: NextRequest) => Promise<Response>
const envoyer = (route: Route, chemin: string, corps: object, cle: string) =>
  route(new NextRequest(`http://localhost${chemin}`, { method: 'POST', headers: { 'content-type': 'application/json', [ENTETE_CLE_CREATION]: cle }, body: JSON.stringify(corps) }))
const lire = (route: Route, chemin: string) => route(new NextRequest(`http://localhost${chemin}`))
const rejouee = (r: Response) => [r.status, r.headers.has(ENTETE_DEJA_CREE)]
/** Annulé ou supprimé depuis : le réessai ne refait rien et le dit ; un nouvel envoi, lui, enregistre. */
async function annuleeDepuis(route: Route, chemin: string, corps: object, cle: string) {
  const refus = await envoyer(route, chemin, corps, cle)
  expect([refus.status, (await refus.json()).code], chemin).toEqual([409, 'ENVOI_ANNULE'])
  expect(rejouee(await envoyer(route, chemin, corps, randomUUID())), chemin).toEqual([201, false])
}

describe.skipIf(!BASE_JETABLE)('créations rejouées : une seule fois, et la portée part avec les lectures', () => {
  afterAll(async () => { await prisma.$disconnect() })

  it('semis : même clé, une seule culture, même ressaisi après un accord de rotation ; supprimée depuis, le réessai le dit', async () => {
    const userId = await creerFerme('franchise-293b')
    const espece = await prisma.espece.create({ data: { userId, nom: `Radis fictif ${randomUUID().slice(0, 8)}`, nomNormalise: `radis fictif ${randomUUID()}`, type: 'legume' } })
    const planche = await prisma.planche.create({ data: { userId, nom: `Planche fictive ${randomUUID().slice(0, 8)}`, largeur: 1, longueur: 10 } })
    const semis = { especeId: espece.id, plancheId: planche.id, annee: 2026, longueur: 4, nbRangs: 2, espacement: 20, dateSemis: '2026-05-07', semisFait: true, plantationFaite: false, recolteFaite: false, confirmRotation: false }
    const cle = randomUUID()
    const premiere = await envoyer(creerCulture, '/api/cultures', semis, cle)
    expect(premiere.status, JSON.stringify(await premiere.clone().json())).toBe(201)
    expect(rejouee(await envoyer(creerCulture, '/api/cultures', semis, cle))).toEqual([201, true])
    // L'accord à une question du serveur ne fait pas une autre saisie.
    expect(rejouee(await envoyer(creerCulture, '/api/cultures', { ...semis, confirmRotation: true }, cle))).toEqual([201, true])
    expect(await prisma.culture.count({ where: { userId } })).toBe(1)
    await prisma.culture.deleteMany({ where: { userId } })
    await annuleeDepuis(creerCulture, '/api/cultures', semis, cle)
    expect(await prisma.culture.count({ where: { userId } })).toBe(1)

    // Les lectures des écrans qui créent une culture portent sa portée, la même partout.
    const portees = await Promise.all([lire(lirePlanches, '/api/planches?pageSize=500'), lire(lireEspeces, '/api/especes?pageSize=500')])
    const valeurs = portees.map((r) => r.headers.get(ENTETE_PORTEES_CREATION))
    expect(valeurs[0]).toMatch(/^\/api\/cultures=[0-9a-f]{64}$/)
    expect(valeurs[1]).toBe(valeurs[0])
  })

  it('binage : même clé, une seule intervention ; supprimée depuis, le réessai le dit ; la lecture sert la portée', async () => {
    const userId = await creerFerme('franchise-293b')
    const binage = { type: 'binage', date: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10), fait: true, dureeMinutes: 15, nbPersonnes: 1, description: 'Binage fictif' }
    const cle = randomUUID()
    const premiere = await envoyer(intervenir, '/api/interventions', binage, cle)
    expect(premiere.status, JSON.stringify(await premiere.clone().json())).toBe(201)
    expect(rejouee(await envoyer(intervenir, '/api/interventions', binage, cle))).toEqual([201, true])
    expect(await prisma.intervention.count({ where: { userId } })).toBe(1)
    await prisma.intervention.deleteMany({ where: { userId } })
    await annuleeDepuis(intervenir, '/api/interventions', binage, cle)
    expect(await prisma.intervention.count({ where: { userId } })).toBe(1)
    expect((await (await lire(lireInterventions, '/api/interventions?annee=all')).json()).porteeSaisie).toMatch(/^[0-9a-f]{64}$/)
  })

  it('achat et vente saisis dans Transactions : même clé, une seule ligne ; supprimée depuis, le réessai le dit ; la lecture porte les deux portées', async () => {
    const userId = await creerFerme('franchise-293b')
    const commun = { date: '2026-12-10', description: 'Saisie fictive', montant: 23.47, paye: false, tauxTVA: 0, modeReglement: null, numeroPiece: 'PIECE-FICTIVE-1', pjUrl: null }
    const achat = { ...commun, categorie: 'semences', module: 'potager', journal: 'AC', fournisseurNom: null }
    const vente = { ...commun, categorie: 'oeufs', module: 'elevage', journal: 'VE', quantite: 1, unite: 'lot', prixUnitaire: 23.47, clientNom: null }
    for (const [route, chemin, corps, compter, vider] of [
      [creerDepense, '/api/comptabilite/depenses-manuelles', achat, () => prisma.depenseManuelle.count({ where: { userId } }), () => prisma.depenseManuelle.deleteMany({ where: { userId } })],
      [creerVente, '/api/comptabilite/ventes-manuelles', vente, () => prisma.venteManuelle.count({ where: { userId } }), () => prisma.venteManuelle.deleteMany({ where: { userId } })],
    ] as const) {
      const cle = randomUUID()
      const premiere = await envoyer(route, chemin, corps, cle)
      expect(premiere.status, JSON.stringify(await premiere.clone().json())).toBe(201)
      expect(rejouee(await envoyer(route, chemin, corps, cle)), chemin).toEqual([201, true])
      expect(await compter(), chemin).toBe(1)
      await vider()
      await annuleeDepuis(route, chemin, corps, cle)
      expect(await compter(), chemin).toBe(1)
    }
    const portees = (await lire(lireDepenses, '/api/comptabilite/depenses?year=2026&limit=50')).headers.get(ENTETE_PORTEES_CREATION)
    expect(portees).toMatch(/^\/api\/comptabilite\/depenses-manuelles=[0-9a-f]{64};\/api\/comptabilite\/ventes-manuelles=[0-9a-f]{64}$/)
  })

  it('avoir partiel : même clé, un seul avoir ; annulé depuis, le réessai le dit ; la liste sert la portée des avoirs', async () => {
    const userId = await creerFerme('franchise-293b')
    const client = await prisma.client.create({ data: { userId, nom: 'Client fictif', type: 'particulier', adresse: '2 rue fictive', codePostal: '64000', ville: 'Essai' } })
    const ligne = (montant: number) => ({ description: 'Radis', quantite: 1, unite: 'kg', prixUnitaire: montant, tauxTVA: 0, montantHT: montant, montantTVA: 0, montantTTC: montant })
    const aujourdhui = new Date().toISOString().slice(0, 10)
    const emise = await envoyer(creerPiece, '/api/comptabilite/factures', { type: 'facture', statut: 'emise', clientId: client.id, clientNom: 'Client fictif', date: aujourdhui, totalHT: 3.47, totalTVA: 0, totalTTC: 3.47, lignes: [ligne(3.47)] }, randomUUID())
    expect(emise.status, JSON.stringify(await emise.clone().json())).toBe(201)
    const facture = (await emise.json()).data as { id: number; numero: string }
    const avoir = { type: 'avoir', factureOrigineId: facture.id, date: aujourdhui, clientId: client.id, clientNom: 'Client fictif', clientAdresse: null, objet: `Avoir sur facture ${facture.numero} — remise fictive`, notes: 'remise fictive', totalHT: 1.1, totalTVA: 0, totalTTC: 1.1, lignes: [ligne(1.1)] }
    const cle = randomUUID()
    const premier = await envoyer(creerPiece, '/api/comptabilite/factures', avoir, cle)
    expect(premier.status, JSON.stringify(await premier.clone().json())).toBe(201)
    expect(rejouee(await envoyer(creerPiece, '/api/comptabilite/factures', avoir, cle))).toEqual([201, true])
    const avoirs = () => prisma.facture.count({ where: { userId, type: 'avoir', statut: { not: 'annulee' } } })
    expect(await avoirs()).toBe(1)
    await prisma.facture.updateMany({ where: { userId, type: 'avoir' }, data: { statut: 'annulee' } })
    await annuleeDepuis(creerPiece, '/api/comptabilite/factures', avoir, cle)
    expect(await avoirs()).toBe(1)
    expect((await (await lire(lireFactures, `/api/comptabilite/factures?year=${aujourdhui.slice(0, 4)}`)).json()).porteeAvoirs).toMatch(/^[0-9a-f]{64}$/)
  })

  /** Un lot pesé hier, sur une culture de radis. */
  const culture = async (userId: string) => {
    const espece = await prisma.espece.create({ data: { userId, nom: `Radis fictif ${randomUUID().slice(0, 8)}`, nomNormalise: `radis fictif ${randomUUID()}`, type: 'legume' } })
    return prisma.culture.create({ data: { userId, especeId: espece.id, annee: new Date().getFullYear() } })
  }
  const hier = () => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)

  it('pesée de légumes ou de fruits : supprimée depuis, elle n’est ni refaite ni annoncée enregistrée', async () => {
    const userId = await creerFerme('franchise-293b')
    const { id: cultureId, especeId } = await culture(userId)
    const arbre = await prisma.arbre.create({ data: { userId, nom: 'Pommier fictif', type: 'fruitier', espece: 'Pommier', posX: 0, posY: 0 } })
    for (const [route, chemin, corps, compter, vider] of [
      [peser, '/api/recoltes', { especeId, cultureId, date: hier(), quantite: 2 }, () => prisma.recolte.count({ where: { userId } }), () => prisma.recolte.deleteMany({ where: { userId } })],
      [cueillir, '/api/arbres/recoltes', { arbreId: arbre.id, date: hier(), quantite: 2 }, () => prisma.recolteArbre.count({ where: { userId } }), () => prisma.recolteArbre.deleteMany({ where: { userId } })],
    ] as const) {
      const cle = randomUUID()
      const premiere = await envoyer(route, chemin, corps, cle)
      expect(premiere.status, JSON.stringify(await premiere.clone().json())).toBe(201)
      expect(rejouee(await envoyer(route, chemin, corps, cle)), chemin).toEqual([201, true])
      await vider()
      await annuleeDepuis(route, chemin, corps, cle)
      expect(await compter(), chemin).toBe(1)
    }
  })

  // Fiches du 2027-01-02 : retirée du registre, la pesée était recréée en silence ; annulée dans Tâches, annoncée enregistrée.
  it('pesée retirée dans Récoltes ou annulée dans Tâches : le réessai dit la même chose et ne crée rien', async () => {
    const userId = await creerFerme('franchise-293b')
    const geste = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
    const demande = (chemin: string, method: string) => new NextRequest(`http://localhost${chemin}`, { method })
    for (const retirer of [
      (id: number) => retirerPesee(demande(`/api/recoltes/${id}?prudent=1`, 'DELETE'), geste(id)),
      (_id: number, cultureId: number) => annulerRecolte(demande(`/api/cultures/${cultureId}/annuler-recolte`, 'POST'), geste(cultureId)),
    ]) {
      const { id: cultureId, especeId } = await culture(userId), cle = randomUUID()
      const pesee = { especeId, cultureId, date: hier(), quantite: 1.875 }
      const { id } = await (await envoyer(peser, '/api/recoltes', pesee, cle)).json()
      expect((await retirer(id, cultureId)).status).toBe(200)
      await annuleeDepuis(peser, '/api/recoltes', pesee, cle)
      expect(await prisma.recolte.findMany({ where: { userId, cultureId }, select: { quantite: true } })).toEqual([{ quantite: 1.875 }])
    }
  })

  it('pesée triée puis retirée du stock : la part perdue est nommée, rien n’est repesé sans un nouvel envoi', async () => {
    const userId = await creerFerme('franchise-293b')
    await prisma.destination.createMany({ data: [{ id: 'Pertes' }], skipDuplicates: true })
    const { id: cultureId, especeId } = await culture(userId), cle = randomUUID()
    const pesee = { especeId, cultureId, date: hier(), quantite: 2.125 }
    const { id } = await (await envoyer(peser, '/api/recoltes', pesee, cle)).json()
    const perte = await envoyer(sortir, '/api/consommations', { date: hier(), especeId, recolteId: id, destinationId: 'Pertes', quantite: 0.25, unite: 'kg' }, randomUUID())
    expect(perte.status, JSON.stringify(await perte.clone().json())).toBe(201)
    expect((await retirerPesee(new NextRequest(`http://localhost/api/recoltes/${id}?prudent=1`, { method: 'DELETE' }), { params: Promise.resolve({ id: String(id) }) })).status).toBe(200)
    const lots = () => prisma.recolte.findMany({ where: { userId }, orderBy: { id: 'asc' }, select: { quantite: true, statut: true } })
    // Le même poids, ou le poids corrigé au champ : les deux attendent que l'on ait lu le message.
    for (const quantite of [2.125, 1.875]) {
      const refus = await envoyer(peser, '/api/recoltes', { ...pesee, quantite }, cle)
      expect([refus.status, await refus.json()]).toEqual([409, { code: 'ENVOI_ANNULE', error: expect.stringMatching(/^La pesée de 2,125\s*kg de Radis fictif .+ avait bien été enregistrée, puis elle a été retirée en partie : il en reste 0,25\s*kg \(perte\)\. Elle n’est pas refaite/) }])
      expect(await lots()).toEqual([{ quantite: 0.25, statut: 'perte' }])
    }
    expect(rejouee(await envoyer(peser, '/api/recoltes', { ...pesee, quantite: 1.875 }, randomUUID()))).toEqual([201, false])
    expect(await lots()).toEqual([{ quantite: 0.25, statut: 'perte' }, { quantite: 1.875, statut: 'en_stock' }])
  })

  // Contre-relecture du 2027-01-01 : « En ajouter un second » renvoie le même formulaire, donc la même clé de stock.
  it('facture sur un lot : le même envoi rend la première, « En ajouter un second » en émet bien une seconde', async () => {
    const userId = await creerFerme('franchise-293b')
    const { id: cultureId, especeId } = await culture(userId)
    const client = await prisma.client.create({ data: { userId, nom: 'Client fictif', type: 'particulier', adresse: '2 rue fictive', codePostal: '64000', ville: 'Essai' } })
    const lot = await prisma.recolte.create({ data: { userId, especeId, cultureId, date: new Date(`${hier()}T12:00:00.000Z`), quantite: 10, unite: 'kg' } })
    const jour = new Date().toISOString().slice(0, 10)
    const facture = {
      type: 'facture', statut: 'emise', clientId: client.id, clientNom: client.nom, date: jour, objet: 'Radis fictifs', totalHT: 6, totalTVA: 0, totalTTC: 6, cleCreationStock: randomUUID(),
      lignes: [{ description: 'Radis', quantite: 3, unite: 'kg', prixUnitaire: 2, tauxTVA: 0, montantHT: 6, montantTVA: 0, montantTTC: 6, articleStockType: 'recolte', articleStockId: String(lot.id) }],
    }
    const reste = async () => (await prisma.recolte.findUniqueOrThrow({ where: { id: lot.id } })).stockDisponibleCommercial
    const cle = randomUUID()
    const premiere = await envoyer(creerPiece, '/api/comptabilite/factures', facture, cle)
    expect(premiere.status, JSON.stringify(await premiere.clone().json())).toBe(201)
    expect(rejouee(await envoyer(creerPiece, '/api/comptabilite/factures', facture, cle))).toEqual([201, true])
    expect([await prisma.facture.count({ where: { userId } }), await reste()]).toEqual([1, 7])
    const seconde = await envoyer(creerPiece, '/api/comptabilite/factures', facture, randomUUID())
    expect(rejouee(seconde)).toEqual([201, false])
    expect((await seconde.json()).data.numero).not.toBe((await premiere.json()).data.numero)
    expect([await prisma.facture.count({ where: { userId } }), await reste()]).toEqual([2, 4])
  })

  it('perte d’un lot livré : Récoltes sert la portée des sorties, la même que Stocks > Consommations', async () => {
    await creerFerme('franchise-293b')
    const recoltes = await (await lire(lireRecoltes, '/api/recoltes?statut=en_stock&pageSize=50')).json()
    const consommations = await (await lire(lireConsommations, '/api/consommations')).json()
    expect(recoltes.porteeSortie).toMatch(/^[0-9a-f]{64}$/)
    expect(recoltes.porteeSortie).toBe(consommations.porteeSortie)
  })

  // Recette du 2027-01-01 (QA-69, QA-72, QA-91) : une saisie validée avant l'arrivée de la liste demande sa
  // portée à part. Une portée différente de celle de la liste rangerait la clé sous un nom et la chercherait
  // sous un autre.
  it('la portée demandée à l’envoi est celle que chaque liste sert, et change avec la ferme', async () => {
    await creerFerme('franchise-293b')
    const servies = async () => Object.fromEntries((await lirePortees()).headers.get(ENTETE_PORTEES_CREATION)!.split(';').map((p) => p.split('='))) as Record<string, string>
    const portees = await servies()
    expect(Object.keys(portees).sort()).toEqual(Object.keys(GESTES_PAR_ADRESSE).sort())
    expect(new Set(Object.values(portees)).size).toBe(Object.keys(portees).length)
    for (const [route, chemin, champ, adresse] of [
      [lireRecoltes, '/api/recoltes?statut=en_stock&pageSize=50', 'porteeSortie', '/api/consommations'],
      [lireConsommations, '/api/consommations', 'porteeSortie', '/api/consommations'],
      [lireInterventions, '/api/interventions?annee=all', 'porteeSaisie', '/api/interventions'],
      [lireVentesElevage, '/api/elevage/ventes', 'porteeVente', '/api/elevage/ventes'],
      [lireAnimaux, '/api/elevage/animaux', 'porteeVente', '/api/elevage/ventes'],
      [lireAffinage, '/api/elevage/affinage', 'porteeVente', '/api/elevage/ventes'],
      [lireStockOeufs, '/api/elevage/stock-oeufs', 'porteeSortie', '/api/elevage/stock-oeufs'],
      [lireRuche, '/api/elevage/production-ruche', 'porteeSortie', '/api/elevage/stock-ruche'],
    ] as const) {
      expect((await (await lire(route, chemin)).json())[champ], chemin).toBe(portees[adresse])
    }
    for (const [route, chemin] of [[lirePlanches, '/api/planches?pageSize=50'], [lireEspeces, '/api/especes?pageSize=50'], [lireDepenses, '/api/comptabilite/depenses?year=2026&limit=50'], [lireFactures, '/api/comptabilite/factures?year=2026']] as const) {
      for (const paire of (await lire(route, chemin)).headers.get(ENTETE_PORTEES_CREATION)!.split(';')) {
        const [adresse, portee] = paire.split('=')
        expect(portee, `${chemin} → ${adresse}`).toBe(portees[adresse])
      }
    }
    await creerFerme('franchise-293b')
    expect((await servies())['/api/interventions']).not.toBe(portees['/api/interventions'])
  })
})
