/**
 * Fiches du 2026-12-31 : un semis, un binage ou la perte d'un lot livré, dont la réponse se perd puis que
 * l'on ressaisit après rechargement, comptaient deux fois. Le serveur rend la première réponse sous la même
 * clé, recrée l'enregistrement s'il a été supprimé depuis, et sert la portée sous laquelle l'écran garde
 * cette clé. Base jetable uniquement.
 */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth-utils', async () => (await import('@/lib/comptabilite/__tests__/fixtures/ferme-comptable')).authFictive)

import prisma from '@/lib/prisma'
import { ENTETE_CLE_CREATION, ENTETE_DEJA_CREE, ENTETE_PORTEES_CREATION } from '@/lib/creation-cliente'
import { BASE_JETABLE, creerFerme } from '@/lib/comptabilite/__tests__/fixtures/ferme-comptable'
import { GET as lireDepenses } from '@/app/api/comptabilite/depenses/route'
import { GET as lireFactures, POST as creerPiece } from '@/app/api/comptabilite/factures/route'
import { POST as creerDepense } from '@/app/api/comptabilite/depenses-manuelles/route'
import { POST as creerVente } from '@/app/api/comptabilite/ventes-manuelles/route'
import { GET as lireConsommations } from '@/app/api/consommations/route'
import { POST as creerCulture } from '@/app/api/cultures/route'
import { GET as lireEspeces } from '@/app/api/especes/route'
import { GET as lireInterventions, POST as intervenir } from '@/app/api/interventions/route'
import { GET as lirePlanches } from '@/app/api/planches/route'
import { GET as lireRecoltes } from '@/app/api/recoltes/route'

type Route = (r: NextRequest) => Promise<Response>
const envoyer = (route: Route, chemin: string, corps: object, cle: string) =>
  route(new NextRequest(`http://localhost${chemin}`, { method: 'POST', headers: { 'content-type': 'application/json', [ENTETE_CLE_CREATION]: cle }, body: JSON.stringify(corps) }))
const lire = (route: Route, chemin: string) => route(new NextRequest(`http://localhost${chemin}`))
const rejouee = (r: Response) => [r.status, r.headers.has(ENTETE_DEJA_CREE)]

describe.skipIf(!BASE_JETABLE)('créations rejouées : une seule fois, et la portée part avec les lectures', () => {
  afterAll(async () => { await prisma.$disconnect() })

  it('semis : même clé, une seule culture, même ressaisi après un accord de rotation ; supprimée, elle se recrée', async () => {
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
    expect(rejouee(await envoyer(creerCulture, '/api/cultures', semis, cle))).toEqual([201, false])
    expect(await prisma.culture.count({ where: { userId } })).toBe(1)

    // Les lectures des écrans qui créent une culture portent sa portée, la même partout.
    const portees = await Promise.all([lire(lirePlanches, '/api/planches?pageSize=500'), lire(lireEspeces, '/api/especes?pageSize=500')])
    const valeurs = portees.map((r) => r.headers.get(ENTETE_PORTEES_CREATION))
    expect(valeurs[0]).toMatch(/^\/api\/cultures=[0-9a-f]{64}$/)
    expect(valeurs[1]).toBe(valeurs[0])
  })

  it('binage : même clé, une seule intervention ; supprimée, elle se recrée ; la lecture sert la portée', async () => {
    const userId = await creerFerme('franchise-293b')
    const binage = { type: 'binage', date: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10), fait: true, dureeMinutes: 15, nbPersonnes: 1, description: 'Binage fictif' }
    const cle = randomUUID()
    const premiere = await envoyer(intervenir, '/api/interventions', binage, cle)
    expect(premiere.status, JSON.stringify(await premiere.clone().json())).toBe(201)
    expect(rejouee(await envoyer(intervenir, '/api/interventions', binage, cle))).toEqual([201, true])
    expect(await prisma.intervention.count({ where: { userId } })).toBe(1)
    await prisma.intervention.deleteMany({ where: { userId } })
    expect(rejouee(await envoyer(intervenir, '/api/interventions', binage, cle))).toEqual([201, false])
    expect(await prisma.intervention.count({ where: { userId } })).toBe(1)
    expect((await (await lire(lireInterventions, '/api/interventions?annee=all')).json()).porteeSaisie).toMatch(/^[0-9a-f]{64}$/)
  })

  it('achat et vente saisis dans Transactions : même clé, une seule ligne ; supprimée, elle se recrée ; la lecture porte les deux portées', async () => {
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
      expect(rejouee(await envoyer(route, chemin, corps, cle)), chemin).toEqual([201, false])
      expect(await compter(), chemin).toBe(1)
    }
    const portees = (await lire(lireDepenses, '/api/comptabilite/depenses?year=2026&limit=50')).headers.get(ENTETE_PORTEES_CREATION)
    expect(portees).toMatch(/^\/api\/comptabilite\/depenses-manuelles=[0-9a-f]{64};\/api\/comptabilite\/ventes-manuelles=[0-9a-f]{64}$/)
  })

  it('avoir partiel : même clé, un seul avoir ; annulé depuis, il se réémet ; la liste sert la portée des avoirs', async () => {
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
    expect(rejouee(await envoyer(creerPiece, '/api/comptabilite/factures', avoir, cle))).toEqual([201, false])
    expect(await avoirs()).toBe(1)
    expect((await (await lire(lireFactures, `/api/comptabilite/factures?year=${aujourdhui.slice(0, 4)}`)).json()).porteeAvoirs).toMatch(/^[0-9a-f]{64}$/)
  })

  it('perte d’un lot livré : Récoltes sert la portée des sorties, la même que Stocks > Consommations', async () => {
    await creerFerme('franchise-293b')
    const recoltes = await (await lire(lireRecoltes, '/api/recoltes?statut=en_stock&pageSize=50')).json()
    const consommations = await (await lire(lireConsommations, '/api/consommations')).json()
    expect(recoltes.porteeSortie).toMatch(/^[0-9a-f]{64}$/)
    expect(recoltes.porteeSortie).toBe(consommations.porteeSortie)
  })
})
