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
 *  - au réel simplifié agricole, la TVA collectée se déclare à l'encaissement
 *    (`tva-encaissement.ts`, revue du 2026-12-27) ; `facturee` garde la TVA des
 *    ventes de la période, dont le Bilan a besoin pour son résultat hors taxes ;
 *  - une opération sans contexte fiscal figé suit le régime de TVA en vigueur
 *    À SA DATE (`regime-tva-historique`), pas celui de la fiche aujourd'hui.
 */

import prisma from '@/lib/prisma'
import { montantVenteFruit, periodeVenteVerger } from '@/lib/verger/montant-vente'
import { TAUX_TVA_BOIS_PAR_DEFAUT } from '@/lib/verger/tva-bois'
import { collecteTvaFrancaise, REGIMES_TVA_TOUS } from '@/lib/territoires'
import { cleFacture, cleMiroirReglement, cleSourceReglement, venteAnnuleePar } from '@/lib/comptabilite/cle-reglement'
import { chargerSuiviDesSources, cleSource } from '@/lib/comptabilite/suivi-ecriture'
import { REGIME_A_L_ENCAISSEMENT, tvaALEncaissement, tvaExigible, type LigneTaxe, type PieceATaxer } from '@/lib/comptabilite/tva-encaissement'
import { lireHistoriqueOption, optionDebitsAu } from '@/lib/comptabilite/option-debits'
import { chargerHistoriqueRegimeTva, collecteTvaAu, jourParisIso, periodesEntre, regimeTvaAu } from '@/lib/comptabilite/regime-tva-historique'
import { chargerTauxEcritsFruits, chargerVentesExonerees, tauxFruitsVerger } from '@/lib/comptabilite/tva-vente'
import { chargerVentesRendues } from '@/lib/comptabilite/ventes-rendues'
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
  /** TVA des ventes de la période, payées ou non. */
  facturee: number
  /** Réel simplifié agricole : ventes que les clients n'ont pas encore payées, dont la TVA reste à déclarer. */
  enAttente: { base: number; tva: number; nombre: number } | null
  /** La période a des jours où la TVA des ventes se déclare quand le client paie. */
  aLEncaissement: boolean
  /** TVA comprise ici sur des ventes d'avant la période, que l'ancienne aide comptait à leur date. */
  dejaDeclarables: { tva: number; ventes: Array<{ libelle: string; date: string; tva: number }> } | null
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

const LIBELLES_SOURCES: Partial<Record<keyof InferencesBreakdown, string>> = {
  ventesElevage: 'Vente d’élevage', recoltesPotager: 'Vente de légumes', recoltesArbres: 'Vente de fruits', venteBois: 'Vente de bois', venteAbattage: 'Vente d’abattage',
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
    select: { regimeTva: true, optionTvaDebits: true, optionTvaDebitsHistorique: true },
  })
  const regimeCourant = exploitation?.regimeTva ?? null
  const historiqueTva = await chargerHistoriqueRegimeTva(prisma, userId)
  // Régime de la fin de période : c'est lui qui explique une période hors champ.
  const regimeTva = regimeTvaAu(historiqueTva, endDate, regimeCourant)
  // L'option pour les débits se lit elle aussi à la date de chaque vente.
  const historiqueOption = lireHistoriqueOption(exploitation?.optionTvaDebitsHistorique)
  const optionAu = (date: Date) => optionDebitsAu(historiqueOption, date, exploitation?.optionTvaDebits)
  const collecteAu = (date: Date) => collecteTvaAu(historiqueTva, date, regimeCourant)
  const regimesPeriode = new Set(periodesEntre(historiqueTva, startDate, endDate, regimeCourant).map((p) => p.regimeTva))
  // Hors champ CA3 : franchise 293 B, non-assujetti (DROM) et TGC (NC/Polynésie).
  // Seuls les régimes réels collectent une TVA française déclarable. La période
  // est hors champ quand AUCUN de ses jours n'est au réel.
  const franchise = ![...regimesPeriode].some((r) => collecteTvaFrancaise(r))

  // Au réel simplifié agricole, un paiement de la période peut porter sur une vente d'une
  // autre, et un avoir corriger une vente faite sous un autre régime : tout est lu, puis rangé à sa date.
  const parEncaissement = periodesEntre(historiqueTva, '1900-01-01', endDate, regimeCourant).some((p) => p.regimeTva === REGIME_A_L_ENCAISSEMENT)
  const du = parEncaissement ? new Date(0) : startDate
  const au = parEncaissement ? new Date('9999-12-31T23:59:59Z') : endDate
  const aLEncaissementSurLaPeriode = regimesPeriode.has(REGIME_A_L_ENCAISSEMENT) && !(optionAu(startDate) && optionAu(endDate))
  const dansLaPeriode = (date: Date) => date >= startDate && date <= endDate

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
        date: { gte: du, lte: au },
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
      where: { userId, date: { gte: du, lte: au }, statut: { notIn: ['annulee', 'brouillon'] } },
    }),
    prisma.venteProduit.findMany({
      where: { userId, date: { gte: du, lte: au }, factureId: null, annule: false },
      select: { id: true, prixTotal: true, tauxTVA: true, date: true, paye: true },
    }),
    prisma.recolte.findMany({
      where: { userId, statut: 'vendu', dateVente: { gte: du, lte: au }, OR: [{ prixTotal: { not: null } }, { prixKg: { not: null } }], factureId: null },
      select: { id: true, prixTotal: true, prixKg: true, quantite: true, date: true, dateVente: true },
    }),
    prisma.recolteArbre.findMany({
      where: { userId, statut: 'vendu', ...periodeVenteVerger(du, au), factureId: null },
      select: { id: true, quantite: true, prixKg: true, prixTotal: true, date: true, dateVente: true },
    }),
    prisma.productionBois.findMany({
      where: { userId, statut: 'vendu', ...periodeVenteVerger(du, au), prixVente: { not: null }, factureId: null },
      select: { id: true, prixVente: true, date: true, dateVente: true },
    }),
    prisma.abattage.findMany({
      where: { userId, date: { gte: du, lte: au }, prixVente: { not: null }, factureId: null, annule: false, destination: 'vente' },
      select: { id: true, prixVente: true, date: true },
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

  const addC = ({ taux, ht, tva }: LigneTaxe) => {
    if (!tvaCollectee[taux]) tvaCollectee[taux] = { base: 0, tva: 0 }
    tvaCollectee[taux].base += ht / 100
    tvaCollectee[taux].tva += tva / 100
  }
  const addD = (taux: string, ht: number, tva: number, date: Date) => {
    if (!collecteAu(date)) return
    if (!tvaDeductible[taux]) tvaDeductible[taux] = { base: 0, tva: 0 }
    tvaDeductible[taux].base += ht
    tvaDeductible[taux].tva += tva
  }
  // Chaque vente suit le régime en vigueur à sa date ; l'avoir ou l'annulation, celui de la vente qu'il corrige.
  const aLEncaissement: PieceATaxer[] = []
  const fiscalites = new Map<string, { regime: string | null; debits: boolean }>()
  let factureeCentimes = 0
  const collecter = (piece: PieceATaxer, figee: { regime?: string; debits?: boolean } = {}) => {
    const fiscalite = (piece.corrige ? fiscalites.get(piece.cle) : undefined) ?? {
      regime: figee.regime ?? regimeTvaAu(historiqueTva, piece.date, regimeCourant),
      debits: figee.debits ?? optionAu(piece.date),
    }
    if (!piece.corrige) fiscalites.set(piece.cle, fiscalite)
    const { regime, debits } = fiscalite
    if (!collecteTvaFrancaise(regime)) return
    if (dansLaPeriode(piece.date)) factureeCentimes += piece.lignes.reduce((n, l) => n + l.tva, 0)
    if (tvaALEncaissement(regime, debits)) aLEncaissement.push(piece)
    else if (dansLaPeriode(piece.date)) piece.lignes.forEach(addC)
  }
  const inferer = (source: keyof InferencesBreakdown, date: Date) => {
    if (!dansLaPeriode(date)) return
    nbInfereesCollectees++
    inferencesBreakdown[source]++
  }

  // Ventes manuelles : valeurs saisies
  const annule = (v: (typeof ventesManuelles)[number]) => v.auto && venteAnnuleePar(v) !== null
  for (const v of [...ventesManuelles.filter((v) => !annule(v)), ...ventesManuelles.filter(annule)]) {
    const taux = String(v.tauxTVA ?? 5.5)
    const ht = v.montantHT ?? (v.montant / (1 + (v.tauxTVA ?? 5.5) / 100))
    const tva = v.montantTVA ?? (v.montant - ht)
    const ecrit = ventilationEcritureFec({ montant: v.montant, ht, tva }, 'vente')
    collecter({
      cle: cleMiroirReglement('vente', v), date: v.date, corrige: annule(v), payeLe: v.paye ? v.date : null, libelle: v.description,
      lignes: [{ taux, ht: ecrit.htCentimes, tva: ecrit.tvaCentimes }],
    })
    if (v.tvaInferee) inferer('ventesManuelles', v.date)
  }

  // Factures : totaux par taux si présent, sinon fallback 5,5 %
  const parId = new Map(factures.map((f) => [f.id, f]))
  for (const f of [...factures].sort((a, b) => Number(a.type === 'avoir') - Number(b.type === 'avoir'))) {
    const sign = f.type === 'avoir' ? -1 : 1
    const totaux = f.totauxParTauxTva as Record<string, { ht: number; tva: number; ttc?: number }> | null
    const ventilee = totaux !== null && Object.keys(totaux).length > 0
    const lignes = (ventilee ? Object.entries(totaux) : [['5.5', { ht: f.totalHT, tva: f.totalTVA, ttc: f.totalTTC }] as const]).map(([taux, t]): LigneTaxe => {
      // Lue comme au FEC : sur une ancienne facture d'atelier, arrondie HT et TVA
      // chacun de son côté, le centime en trop revient à la TVA (FB-E1G6DS).
      const [ht, tva] = [t.ht || 0, t.tva || 0]
      const ecrit = ventilationEcritureFec({ montant: t.ttc ?? ht + tva, ht, tva }, 'vente')
      return { taux, ht: sign * ecrit.htCentimes, tva: sign * ecrit.tvaCentimes }
    })
    const origine = f.type === 'avoir' && f.factureOrigineId != null ? parId.get(f.factureOrigineId) : undefined
    // Ce que la facture a figé passe avant l'historique : elle a pu suivre le régime de sa livraison. Un
    // instantané d'avant le 2026-10-13 ne dit rien de l'option : celle de sa date vaut.
    const figee = ((origine ?? f).emetteurSnapshot ?? {}) as { regimeTva?: unknown; optionTvaDebits?: unknown }
    const regimeFige = (REGIMES_TVA_TOUS as readonly unknown[]).includes(figee.regimeTva) ? String(figee.regimeTva) : undefined
    collecter({
      cle: cleFacture((origine ?? f).id), date: f.date, corrige: !!origine, lignes, libelle: `Facture ${f.numero}`,
      // Un avoir sans facture connue se déclare à sa date.
      payeLe: f.type === 'avoir' ? f.date : f.statut === 'payee' ? f.datePaiement ?? f.date : null,
    }, {
      // TVA facturée : elle est due, même si un changement de régime a été noté après coup.
      regime: f.totalTVA !== 0 || !collecteTvaFrancaise(regimeFige) ? regimeFige : undefined,
      debits: typeof figee.optionTvaDebits === 'boolean' ? figee.optionTvaDebits : undefined,
    })
    if (!ventilee) inferer('facturesAnciennes', f.date)
  }

  // Sources brutes — TVA inférée, ventilée et arrondie comme l'écriture du FEC.
  // Leur pointage vit sur leur écriture ; sans elle, la vente est présumée payée, comme au FEC.
  const suivi = parEncaissement ? await chargerSuiviDesSources(userId, { sources: [
    ...recoltesPotager.map((r) => ({ sourceType: 'recolte', sourceId: r.id })),
    ...recoltesArbres.map((r) => ({ sourceType: 'recolte_arbre', sourceId: r.id })),
    ...venteBois.map((b) => ({ sourceType: 'production_bois', sourceId: b.id })),
    ...venteAbattage.map((a) => ({ sourceType: 'abattage', sourceId: a.id })),
  ] }) : null
  const addBrute = (source: keyof InferencesBreakdown, sourceType: string, id: number, taux: number, ttc: number, date: Date, paye = suivi?.parSource.get(cleSource(sourceType, id))?.paye ?? true) => {
    const ecrit = ventilationEcritureFec({ montant: ttc, ...ventilationSourceBruteFec(ttc, taux) }, 'vente')
    collecter({
      cle: cleSourceReglement('vente', sourceType, id), date, payeLe: paye ? date : null, libelle: LIBELLES_SOURCES[source] ?? 'Vente',
      lignes: [{ taux: String(taux), ht: ecrit.htCentimes, tva: ecrit.tvaCentimes }],
    })
    inferer(source, date)
  }
  for (const v of ventesElevage) {
    // Comme le FEC : une vente à 0 € ou négative n'est pas une écriture.
    if (!(v.prixTotal > 0)) continue
    addBrute('ventesElevage', 'vente_produit', v.id, v.tauxTVA ?? 5.5, v.prixTotal, v.date, v.paye)
  }
  // Rendue après paiement : sa TVA, déjà déclarée, se reprend le jour de l'annulation (FB-0GSK8S).
  if (parEncaissement) aLEncaissement.push(...await chargerVentesRendues(prisma, userId, LIBELLES_SOURCES.ventesElevage ?? 'Vente',
    (date) => tvaALEncaissement(regimeTvaAu(historiqueTva, date, regimeCourant), optionAu(date))))
  for (const r of recoltesPotager) {
    const ttc = r.prixTotal || r.quantite * (r.prixKg || 0)
    if (ttc > 0) addBrute('recoltesPotager', 'recolte', r.id, exonerees.has(cleSource('recolte', r.id)) ? 0 : 5.5, ttc, r.dateVente ?? r.date)
  }
  // Taux de l'écriture de la vente ; à défaut, le taux réduit du territoire (2,1 % en Guadeloupe, en Martinique et à La Réunion).
  const tauxFruits = await tauxFruitsVerger(prisma, userId)
  const tauxEcritsFruits = await chargerTauxEcritsFruits(prisma, userId, recoltesArbres.map((r) => r.id))
  for (const r of recoltesArbres) {
    const ttc = montantVenteFruit(r)
    if (ttc > 0) addBrute('recoltesArbres', 'recolte_arbre', r.id, exonerees.has(cleSource('recolte_arbre', r.id)) ? 0 : tauxEcritsFruits.get(r.id) ?? tauxFruits, ttc, r.dateVente ?? r.date)
  }
  for (const b of venteBois) {
    const ttc = b.prixVente || 0
    if (ttc > 0) addBrute('venteBois', 'production_bois', b.id, exonerees.has(cleSource('production_bois', b.id)) ? 0 : TAUX_TVA_BOIS_PAR_DEFAUT, ttc, b.dateVente ?? b.date)
  }
  for (const a of venteAbattage) {
    const ttc = a.prixVente || 0
    if (ttc > 0) addBrute('venteAbattage', 'abattage', a.id, 5.5, ttc, a.date)
  }
  const encaissement = aLEncaissement.length ? await tvaExigible(prisma, userId, aLEncaissement, startDate, endDate) : null
  encaissement?.lignes.forEach(addC)
  // Une vente du temps du réel simplifié, payée depuis, se déclare même si la ferme a changé de régime.
  const encaisseAuReel = !!encaissement?.lignes.some((l) => l.ht || l.tva)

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

  const horsChamp = franchise && !encaisseAuReel
  const nbDans = <V>(ventes: readonly V[], jour: (v: V) => Date) => ventes.filter((v) => dansLaPeriode(jour(v))).length
  const details = {
    nbVentes: nbDans(ventesManuelles, (v) => v.date),
    nbFactures: nbDans(factures, (f) => f.date),
    nbVentesElevage: nbDans(ventesElevage, (v) => v.date),
    nbRecoltesPotager: nbDans(recoltesPotager, (r) => r.dateVente ?? r.date),
    nbRecoltesArbres: nbDans(recoltesArbres, (r) => r.dateVente ?? r.date),
    nbVenteBois: nbDans(venteBois, (b) => b.dateVente ?? b.date),
    nbAbattages: nbDans(venteAbattage, (a) => a.date),
    nbDepenses: depensesManuelles.length,
    // Lot 5 : ces sources passent désormais par les écritures auto
    // (comptées dans nbDepenses) — plus d'inférence directe.
    nbConsommationsAliments: 0,
    nbFertilisations: 0,
    nbInfereesCollectees: horsChamp ? 0 : nbInfereesCollectees,
    nbInfereesDeductibles: horsChamp ? 0 : nbInfereesDeductibles,
    tvaInfereeDeductible: horsChamp ? 0 : Math.round(tvaInfereeDeductible * 100) / 100,
    inferencesBreakdown,
  }
  // Une vente que le client doit encore reste à déclarer, quel que soit le régime d'aujourd'hui.
  const enAttente = encaissement
    ? { base: encaissement.enAttente.ht / 100, tva: encaissement.enAttente.tva / 100, nombre: encaissement.enAttente.nombre }
    : null

  const dejaDeclarables = encaissement?.dejaDeclarables.length
    ? { tva: encaissement.dejaDeclarables.reduce((n, v) => n + v.tva, 0) / 100, ventes: encaissement.dejaDeclarables.map((v) => ({ libelle: v.libelle, date: jourParisIso(v.date), tva: v.tva / 100 })) }
    : null

  // Franchise 293 B : tout est à zéro (rien à collecter ni déduire) — on
  // garde les compteurs de détails pour que l'UI puisse expliquer pourquoi.
  if (horsChamp) {
    const zeros = Object.fromEntries(TAUX_KEYS.map(k => [k, { base: 0, tva: 0 }]))
    return {
      franchise: true,
      regimeTva,
      collectee: { parTaux: { ...zeros }, total: 0, baseTotal: 0 },
      deductible: { parTaux: { ...zeros }, total: 0, baseTotal: 0, immobilisations: 0 },
      solde: { tvaAPayer: 0, creditTVA: 0 },
      facturee: 0,
      enAttente,
      aLEncaissement: aLEncaissementSurLaPeriode,
      dejaDeclarables,
      details,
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
    facturee: factureeCentimes / 100,
    enAttente,
    aLEncaissement: aLEncaissementSurLaPeriode,
    dejaDeclarables,
    details,
  }
}
