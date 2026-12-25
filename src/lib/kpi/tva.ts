/**
 * Calcul TVA — source unique de vérité partagée par :
 *   - /api/comptabilite/tva (déclaration CA3 + breakdown par taux)
 *   - /api/comptabilite/bilan (TVA à payer au passif)
 *
 * Audit comptable BUG #8 (2026-05-15) : avant ce helper, le Bilan
 * calculait `Σ VenteManuelle.montantTVA − Σ DepenseManuelle.montantTVA`
 * tandis que Rapports/TVA ajoutait en plus les sources brutes (ventes
 * élevage, récoltes, bois, abattages, aliments, fertilisations) avec
 * une TVA inférée. Écart constaté : 0,91 € sur la démo (arrondi par
 * ligne dans les inférences vs valeur stockée par auto-compta).
 *
 * Désormais les deux écrans appellent `computeTvaPeriode` → même
 * valeur affichée.
 *
 * Revue du 2026-12-19 :
 *  - arrondi PAR ÉCRITURE, comme le FEC (`ventilationEcritureFec`), puis
 *    somme. Trois ventes de 1,00 € TTC à 5,5 % donnent 0,15 € ici comme au
 *    compte 445700, et non plus 0,16 € ; Bilan et écran TVA restent égaux
 *    entre eux puisqu'ils appellent cette fonction ;
 *  - une opération sans contexte fiscal figé suit le régime de TVA en vigueur
 *    À SA DATE (`regime-tva-historique`), pas celui de la fiche aujourd'hui.
 */

import prisma from '@/lib/prisma'
import { montantVenteFruit, periodeVenteVerger } from '@/lib/verger/montant-vente'
import { TAUX_TVA_BOIS_PAR_DEFAUT } from '@/lib/verger/tva-bois'
import { collecteTvaFrancaise } from '@/lib/territoires'
import { chargerHistoriqueRegimeTva, collecteTvaAu, periodesEntre, regimeTvaAu } from '@/lib/comptabilite/regime-tva-historique'
import { chargerVentesExonerees } from '@/lib/comptabilite/tva-vente'
import { cleSource } from '@/lib/comptabilite/suivi-ecriture'
import { tauxDepensePresume } from '@/lib/comptabilite/ecriture-derivee'
import { estMaterielImmobilise } from '@/lib/comptabilite/plan-comptable-agricole'
import { ventilationEcritureFec, ventilationSourceBruteFec } from '@/lib/comptabilite/fec'

export interface TvaParTaux {
  base: number
  tva: number
}

export interface InferencesBreakdown {
  ventesManuelles: number
  facturesAnciennes: number
  ventesElevage: number
  recoltesPotager: number
  recoltesArbres: number
  venteBois: number
  venteAbattage: number
  depensesManuelles: number
  consommationsAliments: number
  fertilisations: number
}

export interface TvaPeriode {
  /** true si l'exploitation est hors champ de la CA3 (franchise 293 B,
   *  non-assujetti DROM, ou TGC) : aucune TVA collectée ni déductible. Le
   *  motif précis est porté par `regimeTva`. */
  franchise: boolean
  /** Régime de taxe de l'exploitation, pour adapter le message d'exonération. */
  regimeTva: string | null
  collectee: {
    parTaux: Record<string, TvaParTaux>
    total: number
    baseTotal: number
  }
  deductible: {
    parTaux: Record<string, TvaParTaux>
    total: number
    baseTotal: number
    /** TVA déductible sur immobilisations (catégorie 'materiel') — case 19
     *  de la CA3, le reste va en case 20. */
    immobilisations: number
  }
  solde: {
    tvaAPayer: number
    creditTVA: number
  }
  details: {
    nbVentes: number
    nbFactures: number
    nbVentesElevage: number
    nbRecoltesPotager: number
    nbRecoltesArbres: number
    nbVenteBois: number
    nbAbattages: number
    nbDepenses: number
    nbConsommationsAliments: number
    nbFertilisations: number
    nbInfereesCollectees: number
    nbInfereesDeductibles: number
    /** TVA de ces dépenses, comprise dans le total déductible. */
    tvaInfereeDeductible: number
    inferencesBreakdown: InferencesBreakdown
  }
}

export async function computeTvaPeriode(
  userId: string,
  startDate: Date,
  endDate: Date
): Promise<TvaPeriode> {
  // Audit compta 2026-06 : en franchise en base (293 B), l'exploitation ne
  // collecte ni ne déduit aucune TVA — tout l'écran TVA/CA3 est sans objet.
  const exploitation = await prisma.exploitation.findUnique({
    where: { userId },
    select: { regimeTva: true },
  })
  const regimeCourant = exploitation?.regimeTva ?? null
  const historiqueTva = await chargerHistoriqueRegimeTva(prisma, userId)
  // Régime de la fin de période : c'est lui qui explique une période hors champ.
  const regimeTva = regimeTvaAu(historiqueTva, endDate, regimeCourant)
  const collecteAu = (date: Date) => collecteTvaAu(historiqueTva, date, regimeCourant)
  const regimesPeriode = new Set(periodesEntre(historiqueTva, startDate, endDate, regimeCourant).map((p) => p.regimeTva))
  // Hors champ CA3 : franchise 293 B, non-assujetti (DROM) et TGC (NC/Polynésie).
  // Seuls les régimes réels collectent une TVA française déclarable. La période
  // est hors champ quand AUCUN de ses jours n'est au réel.
  const franchise = ![...regimesPeriode].some((r) => collecteTvaFrancaise(r))

  // ─── Sources collectées ─────────────────────────────────────────────
  const [
    ventesManuelles,
    factures,
    ventesElevage,
    recoltesPotager,
    recoltesArbres,
    venteBois,
    venteAbattage,
  ] = await Promise.all([
    // Ventes manuelles saisies (auto exclues car réinjectées via leurs sources
    // brutes ci-dessous) PLUS les ventes auto de la boutique en ligne :
    // celles-ci n'ont AUCUNE source brute réinjectée ici (la récolte liée reste
    // "en stock"), donc les exclure les faisait disparaître de la TVA/CA3/FEC
    // alors qu'elles étaient comptées dans le CA (audit 2026-07, critique #7).
    prisma.venteManuelle.findMany({
      where: {
        userId,
        date: { gte: startDate, lte: endDate },
        OR: [
          { auto: { not: true } },
          {
            auto: true,
            sourceType: { in: ['commande_boutique', 'paie_lait', 'reservation_elevage'] },
          },
        ],
      },
    }),
    // Audit compta 2026-06 : mêmes filtres anti-double-comptage que le FEC
    // (export/fec/route.ts) — une source facturée est comptée via sa Facture
    // (factureId: null), les brouillons et annulés sont exclus.
    prisma.facture.findMany({
      where: { userId, date: { gte: startDate, lte: endDate }, statut: { notIn: ['annulee', 'brouillon'] } },
    }),
    prisma.venteProduit.findMany({
      where: { userId, date: { gte: startDate, lte: endDate }, factureId: null, annule: false },
      select: { prixTotal: true, tauxTVA: true, date: true },
    }),
    prisma.recolte.findMany({
      where: { userId, statut: 'vendu', dateVente: { gte: startDate, lte: endDate }, OR: [{ prixTotal: { not: null } }, { prixKg: { not: null } }], factureId: null },
      select: { id: true, prixTotal: true, prixKg: true, quantite: true, date: true, dateVente: true },
    }),
    prisma.recolteArbre.findMany({
      where: { userId, statut: 'vendu', ...periodeVenteVerger(startDate, endDate), factureId: null },
      select: { id: true, quantite: true, prixKg: true, prixTotal: true, date: true, dateVente: true },
    }),
    prisma.productionBois.findMany({
      where: { userId, statut: 'vendu', ...periodeVenteVerger(startDate, endDate), prixVente: { not: null }, factureId: null },
      select: { id: true, prixVente: true, date: true, dateVente: true },
    }),
    prisma.abattage.findMany({
      where: { userId, date: { gte: startDate, lte: endDate }, prixVente: { not: null }, factureId: null, annule: false, destination: 'vente' },
      select: { prixVente: true, date: true },
    }),
  ])
  // Vente enregistrée pour un client exonéré : 0 %, comme au FEC et sur sa facture.
  const exonerees = await chargerVentesExonerees(prisma, userId, { recolte: recoltesPotager, recolte_arbre: recoltesArbres, production_bois: venteBois })

  // ─── Sources déductibles ───────────────────────────────────────────
  // Audit compta 2026-06 (lot 5) : SSOT dépenses = Σ DepenseManuelle, AUTO
  // INCLUSES. Les consommations d'aliments, fertilisations, soins, opérations
  // verger, etc. produisent désormais leur écriture auto (auto-compta.ts) —
  // les inférences directes sur les sources brutes sont supprimées (elles
  // doublonneraient les écritures auto).
  const depensesManuelles = await prisma.depenseManuelle.findMany({
    where: { userId, date: { gte: startDate, lte: endDate }, comptable: true },
  })

  // Buckets par taux (clés stables 0 / 2.1 / 5.5 / 10 / 20)
  const TAUX_KEYS = ['0', '2.1', '5.5', '10', '20'] as const
  const tvaCollectee: Record<string, TvaParTaux> = Object.fromEntries(TAUX_KEYS.map(k => [k, { base: 0, tva: 0 }]))
  const tvaDeductible: Record<string, TvaParTaux> = Object.fromEntries(TAUX_KEYS.map(k => [k, { base: 0, tva: 0 }]))

  let nbInfereesCollectees = 0
  let nbInfereesDeductibles = 0
  let tvaInfereeDeductible = 0
  const inferencesBreakdown: InferencesBreakdown = {
    ventesManuelles: 0,
    facturesAnciennes: 0,
    ventesElevage: 0,
    recoltesPotager: 0,
    recoltesArbres: 0,
    venteBois: 0,
    venteAbattage: 0,
    depensesManuelles: 0,
    consommationsAliments: 0,
    fertilisations: 0,
  }

  // Chaque opération suit le régime en vigueur à sa date.
  const addC = (taux: string, ht: number, tva: number, date: Date) => {
    if (!collecteAu(date)) return
    if (!tvaCollectee[taux]) tvaCollectee[taux] = { base: 0, tva: 0 }
    tvaCollectee[taux].base += ht
    tvaCollectee[taux].tva += tva
  }
  const addD = (taux: string, ht: number, tva: number, date: Date) => {
    if (!collecteAu(date)) return
    if (!tvaDeductible[taux]) tvaDeductible[taux] = { base: 0, tva: 0 }
    tvaDeductible[taux].base += ht
    tvaDeductible[taux].tva += tva
  }

  // Ventes manuelles : valeurs saisies
  for (const v of ventesManuelles) {
    const taux = String(v.tauxTVA ?? 5.5)
    const ht = v.montantHT ?? (v.montant / (1 + (v.tauxTVA ?? 5.5) / 100))
    const tva = v.montantTVA ?? (v.montant - ht)
    const ecrit = ventilationEcritureFec({ montant: v.montant, ht, tva }, 'vente')
    addC(taux, ecrit.htCentimes / 100, ecrit.tvaCentimes / 100, v.date)
    if (v.tvaInferee) {
      nbInfereesCollectees++
      inferencesBreakdown.ventesManuelles++
    }
  }

  // Factures : totaux par taux si présent, sinon fallback 5,5 %
  for (const f of factures) {
    const sign = f.type === 'avoir' ? -1 : 1
    const totaux = f.totauxParTauxTva as Record<string, { ht: number; tva: number; ttc?: number }> | null
    const ventilee = totaux !== null && Object.keys(totaux).length > 0
    for (const [taux, t] of ventilee ? Object.entries(totaux) : [['5.5', { ht: f.totalHT, tva: f.totalTVA, ttc: f.totalTTC }] as const]) {
      // Lue comme au FEC : sur une ancienne facture d'atelier, arrondie HT et TVA
      // chacun de son côté, le centime en trop revient à la TVA (FB-E1G6DS).
      const [ht, tva] = [t.ht || 0, t.tva || 0]
      const ecrit = ventilationEcritureFec({ montant: t.ttc ?? ht + tva, ht, tva }, 'vente')
      addC(taux, sign * ecrit.htCentimes / 100, sign * ecrit.tvaCentimes / 100, f.date)
    }
    if (!ventilee) {
      nbInfereesCollectees++
      inferencesBreakdown.facturesAnciennes++
    }
  }

  // Sources brutes — TVA inférée, ventilée et arrondie comme l'écriture du FEC.
  const addBrute = (taux: number, ttc: number, date: Date) => {
    const ecrit = ventilationEcritureFec({ montant: ttc, ...ventilationSourceBruteFec(ttc, taux) }, 'vente')
    addC(String(taux), ecrit.htCentimes / 100, ecrit.tvaCentimes / 100, date)
  }
  for (const v of ventesElevage) {
    // Comme le FEC : une vente à 0 € ou négative n'est pas une écriture.
    if (!(v.prixTotal > 0)) continue
    addBrute(v.tauxTVA ?? 5.5, v.prixTotal, v.date)
    nbInfereesCollectees++
    inferencesBreakdown.ventesElevage++
  }
  for (const r of recoltesPotager) {
    const ttc = r.prixTotal || r.quantite * (r.prixKg || 0)
    if (ttc > 0) {
      addBrute(exonerees.has(cleSource('recolte', r.id)) ? 0 : 5.5, ttc, r.dateVente ?? r.date)
      nbInfereesCollectees++
      inferencesBreakdown.recoltesPotager++
    }
  }
  for (const r of recoltesArbres) {
    const ttc = montantVenteFruit(r)
    if (ttc > 0) {
      addBrute(exonerees.has(cleSource('recolte_arbre', r.id)) ? 0 : 5.5, ttc, r.dateVente ?? r.date)
      nbInfereesCollectees++
      inferencesBreakdown.recoltesArbres++
    }
  }
  for (const b of venteBois) {
    const ttc = b.prixVente || 0
    if (ttc > 0) {
      addBrute(exonerees.has(cleSource('production_bois', b.id)) ? 0 : TAUX_TVA_BOIS_PAR_DEFAUT, ttc, b.dateVente ?? b.date)
      nbInfereesCollectees++
      inferencesBreakdown.venteBois++
    }
  }
  for (const a of venteAbattage) {
    const ttc = a.prixVente || 0
    if (ttc > 0) {
      addBrute(5.5, ttc, a.date)
      nbInfereesCollectees++
      inferencesBreakdown.venteAbattage++
    }
  }

  // Dépenses manuelles : valeurs saisies
  let deductibleImmobilisations = 0
  for (const d of depensesManuelles) {
    const taux = String(d.tauxTVA ?? 20)
    const ht = d.montantHT ?? (d.montant / (1 + (d.tauxTVA ?? 20) / 100))
    const tva = d.montantTVA ?? (d.montant - ht)
    const ecrit = ventilationEcritureFec({ montant: d.montant, ht, tva }, 'depense')
    addD(taux, ecrit.htCentimes / 100, ecrit.tvaCentimes / 100, d.date)
    // Case 19 CA3 : la TVA sur immobilisations (matériel) se déclare à part
    if (collecteAu(d.date) && estMaterielImmobilise(d.categorie)) deductibleImmobilisations += ecrit.tvaCentimes / 100
    // Rien à vérifier sur une ligne dont aucune TVA n'est déduite.
    if (tauxDepensePresume(d) && ecrit.tvaCentimes && collecteAu(d.date)) {
      nbInfereesDeductibles++
      tvaInfereeDeductible += ecrit.tvaCentimes / 100
      inferencesBreakdown.depensesManuelles++
    }
  }

  // Chaque écriture est déjà au centime (comme le FEC) : cet arrondi par taux
  // ne fait qu'effacer le bruit binaire des sommes.
  for (const k of TAUX_KEYS) {
    tvaCollectee[k] = {
      base: Math.round(tvaCollectee[k].base * 100) / 100,
      tva: Math.round(tvaCollectee[k].tva * 100) / 100,
    }
    tvaDeductible[k] = {
      base: Math.round(tvaDeductible[k].base * 100) / 100,
      tva: Math.round(tvaDeductible[k].tva * 100) / 100,
    }
  }

  const totalCollectee = Object.values(tvaCollectee).reduce((s, t) => s + t.tva, 0)
  const totalDeductible = Object.values(tvaDeductible).reduce((s, t) => s + t.tva, 0)
  const baseCollectee = Object.values(tvaCollectee).reduce((s, t) => s + t.base, 0)
  const baseDeductible = Object.values(tvaDeductible).reduce((s, t) => s + t.base, 0)
  const solde = Math.round((totalCollectee - totalDeductible) * 100) / 100

  // Franchise 293 B : tout est à zéro (rien à collecter ni déduire) — on
  // garde les compteurs de détails pour que l'UI puisse expliquer pourquoi.
  if (franchise) {
    const zeros = Object.fromEntries(TAUX_KEYS.map(k => [k, { base: 0, tva: 0 }]))
    return {
      franchise: true,
      regimeTva,
      collectee: { parTaux: { ...zeros }, total: 0, baseTotal: 0 },
      deductible: { parTaux: { ...zeros }, total: 0, baseTotal: 0, immobilisations: 0 },
      solde: { tvaAPayer: 0, creditTVA: 0 },
      details: {
        nbVentes: ventesManuelles.length,
        nbFactures: factures.length,
        nbVentesElevage: ventesElevage.length,
        nbRecoltesPotager: recoltesPotager.length,
        nbRecoltesArbres: recoltesArbres.length,
        nbVenteBois: venteBois.length,
        nbAbattages: venteAbattage.length,
        nbDepenses: depensesManuelles.length,
        nbConsommationsAliments: 0,
        nbFertilisations: 0,
        nbInfereesCollectees: 0,
        nbInfereesDeductibles: 0,
        tvaInfereeDeductible: 0,
        inferencesBreakdown,
      },
    }
  }

  return {
    franchise: false,
    regimeTva,
    collectee: {
      parTaux: tvaCollectee,
      total: Math.round(totalCollectee * 100) / 100,
      baseTotal: Math.round(baseCollectee * 100) / 100,
    },
    deductible: {
      parTaux: tvaDeductible,
      total: Math.round(totalDeductible * 100) / 100,
      baseTotal: Math.round(baseDeductible * 100) / 100,
      immobilisations: Math.round(deductibleImmobilisations * 100) / 100,
    },
    solde: {
      tvaAPayer: solde > 0 ? solde : 0,
      creditTVA: solde < 0 ? Math.abs(solde) : 0,
    },
    details: {
      nbVentes: ventesManuelles.length,
      nbFactures: factures.length,
      nbVentesElevage: ventesElevage.length,
      nbRecoltesPotager: recoltesPotager.length,
      nbRecoltesArbres: recoltesArbres.length,
      nbVenteBois: venteBois.length,
      nbAbattages: venteAbattage.length,
      nbDepenses: depensesManuelles.length,
      // Lot 5 : ces sources passent désormais par les écritures auto
      // (comptées dans nbDepenses) — plus d'inférence directe.
      nbConsommationsAliments: 0,
      nbFertilisations: 0,
      nbInfereesCollectees,
      nbInfereesDeductibles,
      tvaInfereeDeductible: Math.round(tvaInfereeDeductible * 100) / 100,
      inferencesBreakdown,
    },
  }
}
