/**
 * Parcours réel sur une base PostgreSQL jetable migrée, hors suite par défaut.
 * DATABASE_URL et GLEBA_COMMERCIAL_QA_DATABASE_URL doivent être identiques ;
 * le garde ci-dessous refuse tout nom de base qui ne porte pas le préfixe QA.
 * Lancer via scripts/qa/controle-borne.sh : vitest run --config scripts/qa/vitest-maraichage.config.mjs.
 */
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { User, Espece, Culture } from '@prisma/client'
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
const auth = vi.hoisted(() => ({ tenant: '' }))
vi.mock('@/lib/auth-utils', () => ({ requireAuthApi: vi.fn(async () => ({ error: null, session: { user: { id: auth.tenant } } })), getUserId: (s: { user: { id: string } }) => s.user.id }))
import db from '@/lib/prisma'
import { POST as CREER_PARCELLE } from '@/app/api/parcelles/route'
import { POST as CREER_PLANCHE } from '@/app/api/planches/route'
import { POST as CREER_CULTURE } from '@/app/api/cultures/route'
import { PUT as MODIFIER_CULTURE } from '@/app/api/cultures/[id]/route'
import { GET as LISTER_RECOLTES, POST as RECOLTER } from '@/app/api/recoltes/route'
import { calculerStocksNet } from '@/lib/stocks-helpers'
import { PATCH as VENDRE_RECOLTE } from '@/app/api/recoltes/[id]/route'
import { POST as INTERVENIR, GET as INTERVENTIONS, PATCH as MODIFIER_INTERVENTION, DELETE as SUPPRIMER_INTERVENTION } from '@/app/api/interventions/route'
import { GET as FEC } from '@/app/api/comptabilite/export/fec/route'
import { computeTvaPeriode } from '@/lib/kpi/tva'
import { getKpiCompta } from '@/lib/kpi/compta'
import { computeCoutsProduction } from '@/lib/comptabilite/couts-production'
import { getBesoinsSemences, getRecoltesPrevuesDetail } from '@/lib/planification'
import { creerDocument, agirSurDocument, facturerDocuments } from '@/lib/commercial/service'
import { contenuDocumentSchema } from '@/lib/commercial/regles'
let u: User, autre: User, e: Espece, c: Culture
// Même campagne pour le semis, la récolte et la vente, y compris au Nouvel An.
const maintenant = new Date('2026-06-15T10:00:00Z')
const polygone = JSON.stringify({ type: 'Polygon', coordinates: [[[2, 47], [2.001, 47], [2.001, 47.001], [2, 47]]] })
const hier = new Date(maintenant.getTime() - 86400000)
const jour = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(maintenant)
const annee = maintenant.getFullYear()
const req = (url: string, method: string, body?: Record<string, unknown>) => new NextRequest('http://localhost' + url, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) })
beforeAll(() => {
  const url = process.env.DATABASE_URL || ''
  if (!/^\/gleba_devis_qa_(?:review_20261027|maraichage)_[0-9a-f]{8}$/.test(new URL(url).pathname) || process.env.GLEBA_COMMERCIAL_QA_DATABASE_URL !== url) throw new Error('Base jetable dédiée obligatoire')
})
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: maintenant })
  const suffixe = randomUUID()
  u = await db.user.create({ data: { email: `revue-${suffixe}@example.invalid`, emailVerified: true } })
  autre = await db.user.create({ data: { email: `revue-autre-${suffixe}@example.invalid`, emailVerified: true } })
  auth.tenant = u.id
  await db.exploitation.create({ data: { userId: u.id, raisonSociale: 'Ferme temoin revue', formeJuridique: 'EI', regimeFiscal: 'micro-BA', emailContact: 'temoin@example.invalid', adresseSiege: '1 voie temoin', codePostal: '64000', ville: 'Essai', regimeTva: 'reel-normal' } })
  e = await db.espece.create({ data: { userId: u.id, nom: `Radis revue ${suffixe}`, rendement: 2, uniteRendement: 'kg_m2', modeSemis: 'graine_directe', doseSemis: 2, uniteDose: 'g_m2', tauxGermination: 100, margeSecuritePct: 0 } })
  c = await db.culture.create({ data: { userId: u.id, especeId: e.id, annee } })
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })
afterAll(async () => db.$disconnect())
it('PostgreSQL: refuse les liens inter-comptes et masque les anciennes références invalides', async () => {
  const p = await db.planche.create({ data: { userId: autre.id, nom: 'Planche privee temoin', notes: 'NOTE_PRIVEE_TEMOIN', largeur: 1, longueur: 10 } })
  const res = await MODIFIER_CULTURE(req(`/api/cultures/${c.id}`, 'PUT', { plancheId: p.id }), params(c.id))
  expect(res.status).toBe(400)
  const eAutre = await db.espece.create({ data: { userId: autre.id, nom: 'Espèce privée témoin' } })
  const remplace = await MODIFIER_CULTURE(req(`/api/cultures/${c.id}`, 'PUT', { especeId: eAutre.id }), params(c.id))
  expect(remplace.status).toBe(400)
  const cAutre = await db.culture.create({ data: { userId: autre.id, especeId: eAutre.id, plancheId: p.id, annee } })
  const poste = await INTERVENIR(req('/api/interventions', 'POST', { type: 'binage', date: hier.toISOString(), fait: true, cultureId: cAutre.id }))
  expect(poste.status).toBe(400)
  // Cas historique injecté uniquement dans la base jetable : la lecture ne doit pas le divulguer.
  await db.intervention.create({ data: { userId: u.id, type: 'binage', date: hier, fait: true, cultureId: cAutre.id } })
  const liste = await INTERVENTIONS(req(`/api/interventions?annee=${annee}`, 'GET'))
  const texte = JSON.stringify(await liste.json())
  expect(texte).not.toContain('Espèce privée témoin')
  expect(texte).not.toContain('Planche privee temoin')
  expect(texte).not.toContain('NOTE_PRIVEE_TEMOIN')
})
it('PostgreSQL: deux ventes parallèles sur 10 kg conservent 10 kg et une facture', async () => {
  const r = await db.recolte.create({ data: { userId: u.id, especeId: e.id, cultureId: c.id, quantite: 10, unite: 'kg', date: hier } })
  const body = { statut: 'vendu', dateVente: maintenant.toISOString(), prixKg: 2, prixTotal: 12, quantiteVendue: 6, clientNom: 'Marche temoin', creerFacture: true }
  const reponses = await Promise.all([VENDRE_RECOLTE(req(`/api/recoltes/${r.id}`, 'PATCH', body), params(r.id)), VENDRE_RECOLTE(req(`/api/recoltes/${r.id}`, 'PATCH', body), params(r.id))])
  expect(reponses.map(r => r.status).sort()).toEqual([200, 409])
  const quantite = await db.recolte.aggregate({ where: { userId: u.id }, _sum: { quantite: true } })
  const factures = await db.facture.count({ where: { userId: u.id } })
  expect(quantite._sum.quantite).toBe(10)
  expect(factures).toBe(1)
  console.log('PostgreSQL concurrence:', { status: reponses.map(r => r.status), quantite: quantite._sum.quantite, factures })
})
it('PostgreSQL: vente au seul PU : CA, TVA et FEC concordent', async () => {
  const r = await db.recolte.create({ data: { userId: u.id, especeId: e.id, cultureId: c.id, quantite: 10, unite: 'kg', date: hier } })
  const vente = await VENDRE_RECOLTE(req(`/api/recoltes/${r.id}`, 'PATCH', { statut: 'vendu', dateVente: maintenant.toISOString(), prixKg: 2, clientNom: 'Marche temoin' }), params(r.id))
  expect(vente.status).toBe(200)
  const kpi = await getKpiCompta(u.id, annee)
  const tva = await computeTvaPeriode(u.id, new Date(annee,0,1), new Date(annee+1,0,1))
  const fec = await FEC(req(`/api/comptabilite/export/fec?exercice=${annee}&check=1`, 'GET'))
  const json = await fec.json()
  expect(kpi.revenusYtd).toBe(20)
  expect(tva.collectee.total).toBeCloseTo(1.04, 2)
  expect(json.nbEcritures).toBe(1)
  console.log('PostgreSQL export:', { CA: kpi.revenusYtd, TVA: tva.collectee.total, ecrituresFec: json.nbEcritures })
})
it('PostgreSQL: un BL facturé affecte 12 euros au CA, à l’atelier et à la culture', async () => {
  const r = await db.recolte.create({ data: { userId: u.id, especeId: e.id, cultureId: c.id, quantite: 10, unite: 'kg', date: hier } })
  const client = await db.client.create({ data: { userId: u.id, nom: 'Client temoin' } })
  const contenu = contenuDocumentSchema.parse({ type: 'livraison', clientId: client.id, date: jour, dateValidite: null, dateLivraison: null, objet: 'BL temoin revue', lignes: [{ description: 'Radis temoin', quantite: 4, unite: 'kg', prixUnitaire: 3, tauxTVA: 0, articleStockType: 'recolte', articleStockId: String(r.id) }] })
  const bl = await creerDocument(u.id, randomUUID(), contenu)
  await agirSurDocument(u.id, bl.id, 'emettre')
  await agirSurDocument(u.id, bl.id, 'livrer', jour)
  await facturerDocuments(u.id, [bl.id], jour)
  const couts = await computeCoutsProduction(u.id, annee)
  expect(couts.totaux.revenus).toBe(12)
  expect(couts.parModule.potager.revenus).toBe(12)
  expect(couts.parCulture[0].revenus).toBe(12)
  console.log('PostgreSQL BL -> facture:', { CA: couts.totaux.revenus, CApotager: couts.parModule.potager.revenus, CAculture: couts.parCulture[0].revenus })
})
// Revue du 2026-12-19 : la facture d'un bon ne pose pas Recolte.factureId ; son
// libellé « BL-… : Radis temoin » sortait au 708000 (activité annexe).
it('PostgreSQL: un BL de radis facturé sort au 701100 du FEC, plus au 708000', async () => {
  const r = await db.recolte.create({ data: { userId: u.id, especeId: e.id, cultureId: c.id, quantite: 10, unite: 'kg', date: hier } })
  const client = await db.client.create({ data: { userId: u.id, nom: 'Client temoin FEC' } })
  const contenu = contenuDocumentSchema.parse({ type: 'livraison', clientId: client.id, date: jour, dateValidite: null, dateLivraison: null, objet: 'BL temoin FEC', lignes: [{ description: 'Radis temoin', quantite: 4, unite: 'kg', prixUnitaire: 3, tauxTVA: 0, articleStockType: 'recolte', articleStockId: String(r.id) }] })
  const bl = await creerDocument(u.id, randomUUID(), contenu)
  await agirSurDocument(u.id, bl.id, 'emettre')
  await agirSurDocument(u.id, bl.id, 'livrer', jour)
  const facture = await facturerDocuments(u.id, [bl.id], jour)
  await db.exploitation.update({ where: { userId: u.id }, data: { siren: '000000000' } })
  const fec = await lireFec()
  const produits = fec.filter((l) => l.PieceRef === facture.numero && l.CompteNum.startsWith('7')).map((l) => [l.CompteNum, l.Credit])
  expect(produits).toEqual([['701100', '12,00']])
})

it('PostgreSQL: un échec comptable annule aussi la vente partielle et son reliquat', async () => {
  const r = await db.recolte.create({ data: { userId: u.id, especeId: e.id, cultureId: c.id, quantite: 10, unite: 'kg', date: hier } })
  await db.$executeRawUnsafe("ALTER TABLE ventes_manuelles ADD CONSTRAINT revue_refus_miroir CHECK (source_type IS DISTINCT FROM 'recolte') NOT VALID")
  try {
    const vente = await VENDRE_RECOLTE(req(`/api/recoltes/${r.id}`, 'PATCH', { statut: 'vendu', dateVente: maintenant.toISOString(), prixKg: 2, prixTotal: 12, quantiteVendue: 6, clientNom: 'Marche temoin' }), params(r.id))
    expect(vente.status).toBe(500)
    expect((await db.recolte.findUniqueOrThrow({ where: { id: r.id } })).statut).toBe('en_stock')
    expect(await db.venteManuelle.count({ where: { userId: u.id } })).toBe(0)
    expect(await db.recolte.count({ where: { userId: u.id } })).toBe(1)
    expect((await db.recolte.findUniqueOrThrow({ where: { id: r.id } })).quantite).toBe(10)
  } finally { await db.$executeRawUnsafe('ALTER TABLE ventes_manuelles DROP CONSTRAINT revue_refus_miroir') }
})
it('PostgreSQL: corriger le total seul met aussi à jour le miroir et le prix unitaire', async () => {
  const r = await db.recolte.create({ data: { userId: u.id, especeId: e.id, cultureId: c.id, quantite: 10, unite: 'kg', date: hier } })
  const vente = await VENDRE_RECOLTE(req(`/api/recoltes/${r.id}`, 'PATCH', { statut: 'vendu', dateVente: maintenant.toISOString(), prixKg: 2, prixTotal: 20, clientNom: 'Marche temoin' }), params(r.id))
  expect(vente.status).toBe(200)
  const correction = await VENDRE_RECOLTE(req(`/api/recoltes/${r.id}`, 'PATCH', { prixTotal: 30 }), params(r.id))
  expect(correction.status).toBe(200)
  expect((await db.recolte.findUniqueOrThrow({ where: { id: r.id } })).prixTotal).toBe(30)
  expect((await db.venteManuelle.findFirstOrThrow({ where: { userId: u.id, sourceType: 'recolte', sourceId: r.id } })).montant).toBe(30)
  expect((await db.recolte.findUniqueOrThrow({ where: { id: r.id } })).prixKg).toBe(3)
})
it('PostgreSQL: deux doses sur 10 m² donnent exactement 40 g', async () => {
  await db.culture.delete({ where: { id: c.id } })
  for (let i=0; i<2; i++) {
    const p = await db.planche.create({ data: { userId: u.id, nom: `Dose ${i}`, largeur: 1, longueur: 10, surface: 10 } })
    const itp = await db.iTP.create({ data: { userId: u.id, especeId: e.id, nom: `Dose ${i}`, semaineSemis: 10+i, semaineRecolte: 20+i, doseSemis: i===0 ? 1 : 3 } })
    await db.culture.create({ data: { userId: u.id, especeId: e.id, plancheId: p.id, itpId: itp.id, longueur: 10, annee } })
  }
  const besoins = await getBesoinsSemences(u.id, annee)
  const b = besoins.find(b => b.especeId === e.id)!
  expect(b.surfaceTotale).toBe(20)
  expect(b.grainesNecessaires).toBe(40)
  console.log('PostgreSQL semences:', { attendu: 40, resultat: b.grainesNecessaires })
})
it('PostgreSQL: les prévisions de semaine 53 restent dans le total', async () => {
  const p = await db.planche.create({ data: { userId: u.id, nom: 'Fin 2026', largeur: 1, longueur: 10, surface: 10 } })
  await db.culture.update({ where: { id: c.id }, data: { plancheId: p.id, longueur: 10, annee: 2026, dateRecolte: new Date('2026-12-30T00:00:00Z') } })
  const r = await getRecoltesPrevuesDetail(u.id, 2026, 'semaine')
  expect(r.projectionCreeesKg).toBe(20)
  expect(r.periodes.reduce((s,p) => s+p.totalKg,0)).toBe(20)

})
it('PostgreSQL: la création refuse un ITP d’une autre espèce', async () => {
  const e2 = await db.espece.create({ data: { userId: u.id, nom: 'Tomate temoin' } })
  const itp = await db.iTP.create({ data: { userId: u.id, especeId: e2.id, nom: 'ITP tomate temoin', semaineSemis: 10, semaineRecolte: 20 } })
  const res = await CREER_CULTURE(req('/api/cultures', 'POST', { especeId: e.id, itpId: itp.id, semisFait: false, plantationFaite: false, recolteFaite: false }))
  const corps = await res.json()
  expect(res.status).toBe(400)
  expect(corps.champ).toBe('itpId')

})

it('PostgreSQL: une ancienne vente sans total reste exportée en TVA et FEC', async () => {
  await db.recolte.create({ data: { userId: u.id, especeId: e.id, cultureId: c.id, quantite: 10, unite: 'kg', date: hier,
    statut: 'vendu', dateVente: maintenant, prixKg: 2, prixTotal: null } })
  const tva = await computeTvaPeriode(u.id, new Date(annee,0,1), new Date(annee+1,0,1))
  const fec = await FEC(req(`/api/comptabilite/export/fec?exercice=${annee}&check=1`, 'GET'))
  expect(tva.collectee.total).toBeCloseTo(1.04,2)
  expect((await fec.json()).nbEcritures).toBe(1)
})

async function lireFec(exercice = annee) {
  const res = await FEC(req(`/api/comptabilite/export/fec?exercice=${exercice}`, 'GET'))
  expect(res.status).toBe(200)
  const [entete, ...lignes] = (await res.text()).trim().split('\n').map((l) => l.split('\t'))
  return lignes.map((l) => Object.fromEntries(entete.map((col, i) => [col, l[i]])))
}

it('PostgreSQL: de la parcelle au FEC, corriger ou annuler une vente préserve le stock et le coût du binage', async () => {
  await db.exploitation.update({ where: { userId: u.id }, data: { siren: '000000000' } })
  const champ = await CREER_PARCELLE(req('/api/parcelles', 'POST', {
    nom: 'Champ des radis', couches: ['MARAICHAGE'],
    geometry: polygone,
  }))
  expect(champ.status).toBe(201)
  const parcelle = await champ.json()
  const planche = await CREER_PLANCHE(req('/api/planches', 'POST', {
    nom: 'Radis', type: 'Plein champ', parcelleGeoId: parcelle.id, largeur: 1, longueur: 10,
  }))
  expect(planche.status).toBe(201)
  const p = await planche.json()
  expect(p).toMatchObject({ parcelleGeoId: parcelle.id, surface: 10 })
  const cultureRes = await CREER_CULTURE(req('/api/cultures', 'POST', { especeId: e.id, plancheId: p.id,
    annee, longueur: 10, nbRangs: 2, espacement: 20, dateSemis: '2026-05-07',
    semisFait: true, plantationFaite: false, recolteFaite: false }))
  expect(cultureRes.status).toBe(201)
  const culture = await cultureRes.json()
  expect(culture).toMatchObject({ quantite: 100, semisFait: true, plancheId: p.id })
  const besoin = (await getBesoinsSemences(u.id, annee)).find(b => b.varieteId === culture.varieteId)
  expect(besoin?.grainesNecessaires).toBe(20) // 10 m² × 2 g/m², sans marge
  const binage = await INTERVENIR(req('/api/interventions', 'POST', {
    type: 'binage', date: '2026-06-02', fait: true, cultureId: culture.id,
    dureeMinutes: 15, coutMainOeuvre: 4,
  }))
  expect(binage.status).toBe(201)
  const travail = await binage.json()
  const recolteRes = await RECOLTER(req('/api/recoltes', 'POST', {
    especeId: e.id, cultureId: culture.id, quantite: 10, date: hier.toISOString(),
  }))
  expect(recolteRes.status).toBe(201)
  const recolte = await recolteRes.json()
  const modifier = (corps: Record<string, unknown>) => VENDRE_RECOLTE(
    req(`/api/recoltes/${recolte.id}`, 'PATCH', corps), params(recolte.id),
  )
  const verifier = async (ttc: number, ht: number, tva: number) => {
    const vendus = ttc > 0 ? 6 : 0
    expect((await calculerStocksNet(u.id, e.id))[e.id].stockNet).toBe(10 - vendus)
    expect(await getKpiCompta(u.id, annee)).toMatchObject({ revenusYtd: ttc, depensesYtd: 4 })
    const couts = await computeCoutsProduction(u.id, annee)
    expect(couts.parCulture.find(c => c.cultureId === culture.id)).toMatchObject({
      production: 10, quantiteVendue: vendus, coutTotal: 4, revenus: ttc, margeBrute: ttc - 4,
    })
    expect(couts.parModule.potager.revenus).toBe(ttc)
    expect(await db.depenseManuelle.findMany({ where: { userId: u.id } })).toMatchObject([{
      sourceType: 'intervention_travail', sourceId: travail.id, categorie: 'main_oeuvre', montant: 4, montantTVA: 0,
    }])
    const ventes = await db.venteManuelle.findMany({ where: { userId: u.id } })
    expect(ventes).toMatchObject(ttc ? [{
      auto: true, sourceType: 'recolte', sourceId: recolte.id, quantite: 6,
      montant: ttc, montantHT: ht, montantTVA: tva,
    }] : [])
    const declaration = await computeTvaPeriode(u.id, new Date(annee, 0, 1), new Date(annee + 1, 0, 1))
    expect(declaration.collectee.total).toBe(tva)

    // Le binage reste comptabilisé même quand la vente disparaît.
    const controle = await FEC(req(`/api/comptabilite/export/fec?exercice=${annee}&check=1`, 'GET'))
    expect(controle.status).toBe(200)
    expect(await controle.json()).toMatchObject({
      nbEcritures: ttc ? 2 : 1,
      validation: { equilibre: true, totalDebit: ttc + 4, totalCredit: ttc + 4 },
    })
    const lignes = (await lireFec()).filter(l => l.PieceRef === `RECOLTE-${recolte.id}`)
    const euros = (n: number) => n.toFixed(2).replace('.', ',')
    expect(lignes.map(l => [l.CompteNum, l.Debit, l.Credit]).sort()).toEqual(ttc ? [
      ['411000', euros(ttc), '0,00'],
      ['445700', '0,00', euros(tva)],
      ['701100', '0,00', euros(ht)],
    ] : [])
  }

  await verifier(0, 0, 0)
  const vente = { statut: 'vendu', dateVente: maintenant.toISOString(), quantiteVendue: 6, prixKg: 2, clientNom: 'Marché fictif' }
  const reponse = await modifier(vente)
  expect(reponse.status).toBe(200)
  expect((await reponse.json()).prixTotal).toBe(12)
  await verifier(12, 11.37, 0.63)
  expect((await modifier({ prixKg: 3 })).status).toBe(200)
  await verifier(18, 17.06, 0.94)
  // Rejeu tardif de l'ancienne saisie : ni second reliquat ni retour à l'ancien prix.
  expect((await modifier(vente)).status).toBe(409)
  await verifier(18, 17.06, 0.94)
  expect(await db.recolte.findMany({ where: { userId: u.id }, orderBy: { id: 'asc' } })).toMatchObject([
    { id: recolte.id, cultureId: culture.id, quantite: 6, statut: 'vendu', prixTotal: 18 },
    { recolteOrigineId: recolte.id, cultureId: culture.id, quantite: 4, statut: 'en_stock' },
  ])
  const annulation = await modifier({ statut: 'en_stock', dateVente: null, prixKg: null, prixTotal: null, clientNom: null })
  expect(annulation.status).toBe(200)
  await verifier(0, 0, 0)
  expect((await db.recolte.aggregate({ where: { userId: u.id }, _sum: { quantite: true } }))._sum.quantite).toBe(10)
})
it('après une coupure au champ, rejouer la saisie garde un seul lot et refuse un changement de poids sous la même clé', async () => {
  vi.useRealTimers() // L’attente d’un envoi précédent et l’expiration de sa trace restent en temps réel.
  const cle = randomUUID()
  const saisir = (quantite: number) => {
    const requete = req('/api/recoltes', 'POST', { especeId: e.id, cultureId: c.id, date: jour, quantite })
    requete.headers.set('x-cle-creation', cle)
    return RECOLTER(requete)
  }
  const premiere = await saisir(2.5)
  expect(premiere.status).toBe(201)
  const lot = await premiere.json()
  const reprise = await saisir(2.5)
  expect(reprise.status).toBe(201)
  expect(reprise.headers.has('x-creation-deja-faite')).toBe(true)
  expect(await reprise.json()).toEqual(lot)
  const conflit = await saisir(3)
  expect(conflit.status).toBe(409)
  expect(await conflit.json()).toMatchObject({ code: 'DEJA_ENREGISTRE' })
  expect(await db.recolte.findMany({ where: { userId: u.id } })).toMatchObject([{ id: lot.id, quantite: 2.5 }])
  expect((await calculerStocksNet(u.id, e.id))[e.id].stockNet).toBe(2.5)
})

it('un traitement sur la parcelle bloque la vente du lot récolté trop tôt, même après le délai, sans bloquer celui du jour limite', async () => {
  const parcelle = await db.parcelleGeo.create({ data: {
    userId: u.id, nom: 'Champ traité', geometry: polygone, surface: 0.42, usage: 'culture',
  } })
  const planche = await db.planche.create({ data: {
    userId: u.id, nom: 'Radis', largeur: 1, longueur: 10, parcelleGeoId: parcelle.id,
  } })
  await db.culture.update({ where: { id: c.id }, data: { plancheId: planche.id } })
  await db.intervention.create({ data: {
    userId: u.id, type: 'traitement_phyto', fait: true, parcelleId: parcelle.id,
    produitPhyto: 'Produit fictif', dar: 3, date: new Date('2026-06-10T12:00:00Z'),
  } })
  const recolter = async (date: string) => {
    const res = await RECOLTER(req('/api/recoltes', 'POST', { especeId: e.id, cultureId: c.id, date, quantite: 5 }))
    expect(res.status).toBe(201)
    return res.json()
  }
  const vendre = (id: number) => VENDRE_RECOLTE(req(`/api/recoltes/${id}`, 'PATCH', {
    statut: 'vendu', prixKg: 2, quantiteVendue: 3, dateVente: jour, clientNom: 'Marché fictif', creerFacture: true,
  }), params(id))
  const precoce = await recolter('2026-06-12')
  expect(precoce.warnings).toContainEqual(expect.stringContaining('Produit fictif'))
  const refus = await vendre(precoce.id)
  expect(refus.status).toBe(409)
  expect(await refus.json()).toMatchObject({
    code: 'DAR_EN_COURS',
    traitements: [{ produit: 'Produit fictif', dateTraitement: '2026-06-10', finDelai: '2026-06-13' }],
  })
  const where = { userId: u.id }
  expect(await db.recolte.findMany({ where })).toMatchObject([{ id: precoce.id, quantite: 5, statut: 'en_stock' }])
  expect(await db.facture.count({ where })).toBe(0)
  expect(await db.venteManuelle.count({ where })).toBe(0)
  expect((await getKpiCompta(u.id, annee)).revenusYtd).toBe(0)
  const autorise = await recolter('2026-06-13')
  expect((await vendre(autorise.id)).status).toBe(200)
  expect(await db.facture.count({ where })).toBe(1)
  expect((await getKpiCompta(u.id, annee)).revenusYtd).toBe(6)
  expect(await db.recolte.findUniqueOrThrow({ where: { id: precoce.id } })).toMatchObject({ quantite: 5, statut: 'en_stock' })
})

it('une récolte du 31 décembre vendue le 1er janvier ne donne une recette que sur le nouvel exercice', async () => {
  await db.exploitation.update({ where: { userId: u.id }, data: { siren: '000000000' } })
  await db.culture.update({ where: { id: c.id }, data: { annee: 2025 } })
  const creation = await RECOLTER(req('/api/recoltes', 'POST', {
    especeId: e.id, cultureId: c.id, date: '2025-12-31', quantite: 2.5,
  }))
  expect(creation.status).toBe(201)
  const { id } = await creation.json()
  const vente = await VENDRE_RECOLTE(req(`/api/recoltes/${id}`, 'PATCH', {
    statut: 'vendu', prixKg: 4.27, dateVente: '2026-01-01', clientNom: 'Marché fictif',
  }), params(id))
  expect(vente.status).toBe(200)
  expect(await vente.json()).toMatchObject({ prixTotal: 10.68 })
  const lister = async (exercice: number, sortie: boolean) => {
    const r = await LISTER_RECOLTES(req(`/api/recoltes?statut=vendu&annee=${exercice}${sortie ? '&anneeSur=sortie' : ''}`, 'GET'))
    expect(r.status).toBe(200)
    return (await r.json()).data.map((lot: { id: number }) => lot.id)
  }
  expect(await lister(2025, false)).toEqual([id])
  expect(await lister(2025, true)).toEqual([])
  expect(await lister(2026, false)).toEqual([])
  expect(await lister(2026, true)).toEqual([id])
  expect((await getKpiCompta(u.id, 2025)).revenusYtd).toBe(0)
  expect((await getKpiCompta(u.id, 2026)).revenusYtd).toBe(10.68)
  expect(await lireFec(2025)).toEqual([])
  expect((await lireFec(2026)).filter(l => l.CompteNum === '411000')).toMatchObject([
    { PieceRef: `RECOLTE-${id}`, EcritureDate: '20260101', Debit: '10,68' },
  ])
})

it('PostgreSQL: facturer une vente conserve son suivi non encaissé et son mode', async () => {
  const r = await db.recolte.create({ data: { userId: u.id, especeId: e.id, cultureId: c.id,
    quantite: 10, unite: 'kg', date: hier } })
  expect((await VENDRE_RECOLTE(req(`/api/recoltes/${r.id}`, 'PATCH', { statut: 'vendu', prixKg: 2,
    dateVente: maintenant.toISOString(), clientNom: 'Client témoin' }), params(r.id))).status).toBe(200)
  await db.venteManuelle.updateMany({ where: { userId: u.id, sourceType: 'recolte', sourceId: r.id },
    data: { paye: false, modeReglement: 'Virement' } })
  const res = await VENDRE_RECOLTE(req(`/api/recoltes/${r.id}`, 'PATCH', { creerFacture: true }), params(r.id))
  expect(res.status).toBe(200)
  const source = await db.recolte.findUniqueOrThrow({ where: { id: r.id } })
  const f = await db.facture.findUniqueOrThrow({ where: { id: source.factureId! } })
  expect(f.statut).toBe('emise'); expect(f.datePaiement).toBeNull(); expect(f.modePaiement).toBe('virement')
  expect(await db.venteManuelle.count({ where: { userId: u.id, sourceType: 'recolte', sourceId: r.id } })).toBe(0)
})
it('PostgreSQL: la retouche d’une vente facturée protège son montant mais accepte une note', async () => {
  const r = await db.recolte.create({ data: { userId: u.id, especeId: e.id, cultureId: c.id, quantite: 10, unite: 'kg', date: hier } })
  expect((await VENDRE_RECOLTE(req(`/api/recoltes/${r.id}`, 'PATCH', { statut: 'vendu', prixKg: 2,
    dateVente: maintenant.toISOString(), clientNom: 'Client témoin', creerFacture: true }), params(r.id))).status).toBe(200)
  expect((await VENDRE_RECOLTE(req(`/api/recoltes/${r.id}`, 'PATCH', { prixTotal: 30 }), params(r.id))).status).toBe(409)
  expect((await VENDRE_RECOLTE(req(`/api/recoltes/${r.id}`, 'PATCH', { notes: 'Calibre contrôlé' }), params(r.id))).status).toBe(200)
  const source = await db.recolte.findUniqueOrThrow({ where: { id: r.id } })
  expect(source.prixTotal).toBe(20)
  expect((await db.facture.findUniqueOrThrow({ where: { id: source.factureId! } })).modePaiement).toBeNull()
})

it('PostgreSQL: un échec comptable refuse aussi la création de l’intervention', async () => {
  await db.$executeRawUnsafe("ALTER TABLE depenses_manuelles ADD CONSTRAINT revue_refus_depense CHECK (source_type IS DISTINCT FROM 'intervention') NOT VALID")
  try {
    const res = await INTERVENIR(req('/api/interventions', 'POST', { type: 'binage', date: hier.toISOString(),
      fait: true, dureeMinutes: 30, coutTotal: 20, intrantCout: 20, cultureId: c.id }))
    expect(res.status).toBe(500)
    expect(await db.intervention.count({ where: { userId: u.id } })).toBe(0)
    expect(await db.depenseManuelle.count({ where: { userId: u.id } })).toBe(0)
  } finally { await db.$executeRawUnsafe('ALTER TABLE depenses_manuelles DROP CONSTRAINT revue_refus_depense') }
})

it('PostgreSQL: correction et suppression d’une intervention sont annulées avec leur miroir en cas d’échec', async () => {
  const creation = await INTERVENIR(req('/api/interventions', 'POST', { type: 'binage', date: hier.toISOString(),
    fait: true, dureeMinutes: 30, coutTotal: 20, intrantCout: 20, cultureId: c.id }))
  expect(creation.status).toBe(201)
  const intervention = await creation.json()
  await db.$executeRawUnsafe("ALTER TABLE depenses_manuelles ADD CONSTRAINT revue_refus_depense CHECK (source_type IS DISTINCT FROM 'intervention') NOT VALID")
  try {
    const res = await MODIFIER_INTERVENTION(req('/api/interventions', 'PATCH', { id: intervention.id, intrantCout: 30 }))
    expect(res.status).toBe(500)
    expect((await db.intervention.findUniqueOrThrow({ where: { id: intervention.id } })).coutTotal).toBe(20)
    expect((await db.depenseManuelle.findFirstOrThrow({ where: { userId: u.id, sourceType: 'intervention' } })).montant).toBe(20)
  } finally { await db.$executeRawUnsafe('ALTER TABLE depenses_manuelles DROP CONSTRAINT revue_refus_depense') }
  // Échec forcé de la suppression de la source, uniquement dans cette base vide QA.
  await db.$executeRawUnsafe('CREATE TABLE revue_garde_intervention (intervention_id INTEGER REFERENCES interventions(id))')
  try {
    await db.$executeRaw`INSERT INTO revue_garde_intervention VALUES (${intervention.id})`
    const res = await SUPPRIMER_INTERVENTION(req(`/api/interventions?id=${intervention.id}`, 'DELETE'))
    expect(res.status).toBe(500)
    expect(await db.intervention.count({ where: { id: intervention.id } })).toBe(1)
    expect((await db.depenseManuelle.findFirstOrThrow({ where: { userId: u.id, sourceType: 'intervention' } })).montant).toBe(20)
  } finally { await db.$executeRawUnsafe('DROP TABLE revue_garde_intervention') }
})
it('PostgreSQL: planifier, réaliser, corriger et annuler une charge actualise aussi les KPI déjà en cache', async () => {
  const creation = await INTERVENIR(req('/api/interventions', 'POST', { type: 'binage', date: hier.toISOString(),
    fait: false, dureeMinutes: 30, coutTotal: 20, intrantCout: 20, cultureId: c.id }))
  expect(creation.status).toBe(201)
  const i = await creation.json()
  expect((await getKpiCompta(u.id, annee)).depensesYtd).toBe(0)
  expect((await MODIFIER_INTERVENTION(req('/api/interventions', 'PATCH', { id: i.id, fait: true }))).status).toBe(200)
  expect((await getKpiCompta(u.id, annee)).depensesYtd).toBe(20)
  const source = { userId: u.id, auto: true, sourceType: 'intervention', sourceId: i.id }
  await db.depenseManuelle.updateMany({ where: source, data: { paye: false, modeReglement: 'Virement', numeroPiece: 'PIECE-QA', refFacture: 'FOURN-QA', dateEcheance: hier } })
  expect((await MODIFIER_INTERVENTION(req('/api/interventions', 'PATCH', { id: i.id, intrantCout: 30 }))).status).toBe(200)
  expect((await getKpiCompta(u.id, annee)).depensesYtd).toBe(30)
  expect(await db.depenseManuelle.findFirstOrThrow({ where: source })).toMatchObject({ montant: 30, paye: false, modeReglement: 'Virement', numeroPiece: 'PIECE-QA', refFacture: 'FOURN-QA', dateEcheance: hier })
  expect((await MODIFIER_INTERVENTION(req('/api/interventions', 'PATCH', { id: i.id, fait: false }))).status).toBe(200)
  expect((await getKpiCompta(u.id, annee)).depensesYtd).toBe(0)
  expect((await SUPPRIMER_INTERVENTION(req(`/api/interventions?id=${i.id}`, 'DELETE'))).status).toBe(200)
  expect(await db.intervention.count({ where: { id: i.id } })).toBe(0)
})
