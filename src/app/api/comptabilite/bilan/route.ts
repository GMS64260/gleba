/**
 * GET /api/comptabilite/bilan?year=YYYY
 *
 * PROMPT DEV 1 #5 — Vrai bilan PCG, distinct du compte de résultat.
 *
 * Tous les postes s'arrêtent à la même date, rendue dans `arreteAu` : ce soir
 * pour l'année en cours, le 31 décembre pour une autre (FB-02YDYI).
 *
 * ACTIF (ressources) :
 *   - 21x   Biens durables suivis par une fiche, à leur valeur nette (E66), et
 *           achats de l'année en catégorie 'materiel' sans fiche, au prix payé
 *           hors taxe récupérable
 *   - 3xx   Stocks, au coût, du dernier inventaire validé à cette date (E64)
 *   - 411   Créances clients (factures émises non payées + ventesManuelles non payées)
 *   - 4456  Crédit de TVA, quand la TVA déductible dépasse la TVA collectée
 *   - 512   Disponibilités : banque et caisse, depuis le dernier solde relevé dans
 *           Trésorerie (E61) ; zéro tant qu'aucun solde n'est relevé
 *
 * PASSIF (emplois) :
 *   - 101   Capital — placeholder (à saisir par l'exploitant)
 *   - 12    Résultat de l'exercice, hors taxe, où un bien durable pèse par son
 *           usure et non par son prix : bénéfice TTC − (TVA collectée − TVA
 *           déductible) + achats immobilisés − amortissements de l'année − valeur
 *           nette des biens sortis + variation des stocks entre deux inventaires
 *   - 164   Emprunts : capital restant dû
 *   - 519   Découvert, quand la banque et la caisse tombent sous zéro
 *   - 401   Dettes fournisseurs (depenses non payées)
 *   - 411   Sommes à rembourser aux clients (vente annulée ou corrigée après paiement)
 *   - 4457  TVA collectée à reverser − 4456 TVA déductible
 *
 * L'écart résiduel apparaît en "écart non affecté" (compte 47x, compte
 * d'attente). Il vaut créances − dettes − sommes à rembourser − bénéfice TTC
 * (− capital) : l'argent reçu ou payé, que Gleba ne suit pas. Il est nul quand
 * tout reste à régler.
 */

import { NextRequest, NextResponse } from "next/server"
import { requireAuthApi } from "@/lib/auth-utils"
import { avecCloture } from '@/lib/comptabilite/avec-cloture'
import prisma from "@/lib/prisma"
import { getKpiCompta } from "@/lib/kpi"
import { bornesExerciceKpi, chargerLignesDepensesDevise } from "@/lib/kpi/compta"
import { jourLocalISO } from "@/lib/jour-civil"
import { estMaterielImmobilise } from "@/lib/comptabilite/plan-comptable-agricole"
import { computeTvaPeriode } from "@/lib/kpi/tva"
import { chargerAvancesCompta, chargerEncoursCompta } from '@/lib/comptabilite/encours'
import { arrondiEuros } from '@/lib/comptabilite/arrondi'
import { ErreurDevisesIncompatibles } from '@/lib/comptabilite/totaux-devise'
import { capitalRestantAu } from '@/lib/comptabilite/emprunts.server'
import { chargerSoldeAu } from '@/lib/comptabilite/tresorerie.server'
import { achatsAvecFiche, situationBiens } from '@/lib/comptabilite/immobilisations.server'
import { stocksAuxComptes } from '@/lib/comptabilite/inventaire-stocks.server'

export const GET = avecCloture('bilan', lireBilan)
async function lireBilan(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  const year = parseInt(
    request.nextUrl.searchParams.get("year") || new Date().getFullYear().toString()
  )
  const userId = session.user.id
  const maintenant = new Date()
  const { debut, fin } = bornesExerciceKpi(year, maintenant)

  // ─── ACTIF ──────────────────────────────────────────────────────────
  // Créances clients : factures non payées (totalTTC) + ventes manuelles non payées
  // QA cmsjivhbv — un avoir (type='avoir') a `statut='emise'` comme une facture,
  // et sommer `totalTTC` sans signe faisait GONFLER la créance (411 = 1 111,24 +
  // 143,00 + 14,30 au lieu de − 14,30). Un avoir réduit la créance : on somme
  // donc les factures avec leur signe (avoir = −1), comme le fait déjà la SSOT
  // (cf. lib/kpi/compta.ts). Les statuts "envoyee"/"partielle" n'existent pas
  // dans la machine à états des factures : on s'aligne sur "emise".
  const kpi = await getKpiCompta(userId, year, maintenant)
  const [encours, avances] = await Promise.all([
    chargerEncoursCompta(userId, null, fin),
    chargerAvancesCompta(userId, fin),
  ])
  const creances = encours.creances.total

  // ─── PASSIF ─────────────────────────────────────────────────────────
  // Dettes fournisseurs : dépenses non payées
  const dettesFournisseurs = { _sum: { montant: encours.dettes.total } }

  // BUG #8 (audit compta 2026-05-15) — Avant : `Σ VenteManuelle.montantTVA
  // − Σ DepenseManuelle.montantTVA`. Bilan = 11,82 €, Rapports = 12,73 €,
  // écart 0,91 €. Cause : Rapports incluait les sources brutes (élevage,
  // récoltes, bois, abattages, aliments, fertilisations) avec TVA inférée,
  // pas le bilan.
  //
  // Désormais Bilan et Rapports utilisent le même helper
  // `computeTvaPeriode` → valeur identique sur les deux écrans.
  const { deductible, solde, facturee, enAttente } = await computeTvaPeriode(userId, debut, fin)

  // Matériel au prix payé, moins la TVA récupérable à la date de l'achat (FB-FPG4WB).
  const materiel = (await chargerLignesDepensesDevise(userId, debut, fin, kpi.deviseCourante))
    .filter((d) => estMaterielImmobilise(d.categorie))
    .reduce((somme, d) => somme + d.montant, 0)
  const jourArrete = jourLocalISO(fin)
  const [situation, prets, tresorerie, stocks] = await Promise.all([situationBiens(userId, year, jourArrete), capitalRestantAu(userId, fin), chargerSoldeAu(userId, jourArrete, kpi.deviseCourante), stocksAuxComptes(userId, `${year}-01-01`, jourArrete)])
  // Un bien, un prêt ou un inventaire noté dans une autre monnaie ne s'additionne pas.
  if ([...situation.biens.filter((b) => !b.cedeLe || b.cedeLe >= jourLocalISO(debut)).map((b) => b.devise), ...prets.filter((p) => p.restant !== 0).map((p) => p.devise), ...stocks.devises].some((d) => d !== kpi.deviseCourante)) {
    const refus = new ErreurDevisesIncompatibles()
    return NextResponse.json({ error: refus.message }, { status: refus.status })
  }
  // Banque et caisse se lisent à part : un découvert reste une dette, même avec des espèces en caisse.
  const positif = (n: number) => Math.max(0, n) / 100, disponible = positif(tresorerie.banque) + positif(tresorerie.caisse), decouvert = positif(-tresorerie.banque) + positif(-tresorerie.caisse)
  const avecFiche = await achatsAvecFiche(userId, debut, fin, situation.parAchat)
  // Sans fiche, un achat de matériel reste au bilan en entier, comme avant ; avec fiche, c'est elle qui parle.
  const achatsImmobilises = materiel - deductible.immobilisations - (avecFiche.retenu - avecFiche.fiches) / 100
  const immobilisations = materiel - deductible.immobilisations - avecFiche.retenu / 100 + (situation.brut - situation.amorti) / 100
  const amortissements = situation.dotations.reduce((s, d) => s + d.montant, 0) / 100
  const valeurDesSorties = situation.sorties.reduce((s, x) => s + x.net, 0) / 100
  const emprunts = prets.reduce((s, p) => s + p.restant, 0) / 100

  // Résultat du bilan : le bénéfice TTC des indicateurs, sans la TVA (déjà en
  // dette ou en crédit) ni le matériel (déjà à l'actif). Une commande dont le
  // taux reste à préciser y compte TTC : sa taxe n'est pas connue (FB-VY5BVE).
  // La TVA retirée est celle des ventes de l'année, même due plus tard (réel simplifié agricole).
  const resultatExercice = kpi.beneficeYtd - (facturee - deductible.total) + achatsImmobilises - amortissements - valeurDesSorties + stocks.variation / 100

  // Récupérer Exploitation pour le capital social.
  const exploitation = await prisma.exploitation.findUnique({
    where: { userId },
    select: { capitalSocial: true },
  })
  const capital = exploitation?.capitalSocial ? Number(exploitation.capitalSocial) : 0

  // ─── ASSEMBLAGE ─────────────────────────────────────────────────────
  const actif = {
    immobilisations: Math.round(immobilisations * 100) / 100,
    stocks: stocks.valeur / 100,
    creances: Math.round(creances * 100) / 100,
    creditTVA: Math.round(solde.creditTVA * 100) / 100,
    // Trop versé, ou versé avant la date de l'achat : comme le 401 débiteur du FEC.
    avancesFournisseurs: arrondiEuros(encours.aRecuperer.total + avances.fournisseurs.total),
    disponibilites: arrondiEuros(disponible),
  }
  const totalActif = Object.values(actif).reduce((s, v) => s + v, 0)

  const passifSansEcart = {
    capital,
    resultatExercice: Math.round(resultatExercice * 100) / 100,
    emprunts: arrondiEuros(emprunts),
    decouvert: arrondiEuros(decouvert),
    dettesFournisseurs: Math.round((dettesFournisseurs._sum.montant ?? 0) * 100) / 100,
    clientsARembourser: encours.aRendre.total,
    // Reçu avant la date de la vente : elle s'imputera dessus.
    avancesClients: avances.clients.total,
    tvaAPayer: Math.round(solde.tvaAPayer * 100) / 100,
    // Comprise dans les créances : elle se déclarera quand les clients paieront.
    tvaEnAttente: enAttente?.tva ?? 0,
  }
  const totalPassifSansEcart = Object.values(passifSansEcart).reduce((s, v) => s + v, 0)
  // Écart d'équilibrage (compte 47x — souvent reflète disponibilités banque
  // non saisies, ou capital non renseigné).
  const ecartEquilibrage = Math.round((totalActif - totalPassifSansEcart) * 100) / 100

  // BUG #10 (audit compta 2026-05-15) — Avant : le compte 47x servait
  // de variable d'ajustement silencieuse. Un éleveur ne saisissait pas
  // son capital → écart = −2 580,82 € absorbé sans alerte → faux bilan.
  //
  // Désormais on classifie l'écart pour que l'UI puisse afficher une
  // bannière différenciée :
  //  - OK            : |écart| < 1 € → tolérance d'arrondi
  //  - INFO          : 1 € ≤ |écart| < 100 €, capital saisi → arrondi
  //  - WARNING       : capital non saisi (1ère cause connue)
  //  - WARNING       : disponibilités à 0 (placeholder MVP)
  //  - ERROR         : |écart| ≥ 100 € malgré capital + dispos renseignées
  const seuilTolerance = 1
  const seuilError = 100
  const capitalSaisi = capital > 0
  const dispoSaisies = tresorerie.total !== null
  let ecartSeverity: 'ok' | 'info' | 'warning' | 'error' = 'ok'
  const ecartReasons: string[] = []
  const ecartAbs = Math.abs(ecartEquilibrage)
  if (ecartAbs < seuilTolerance) {
    ecartSeverity = 'ok'
  } else if (!capitalSaisi || !dispoSaisies) {
    ecartSeverity = 'warning'
    if (!capitalSaisi) {
      ecartReasons.push('Capital social non renseigné — à saisir dans /parametres/exploitation.')
    }
    if (!dispoSaisies) {
      ecartReasons.push('Aucun solde de banque ou de caisse relevé à cette date : relevez-le dans Trésorerie.')
    }
  } else if (ecartAbs >= seuilError) {
    ecartSeverity = 'error'
    ecartReasons.push('Écart anormal : passif et actif divergent malgré une saisie complète. Vérifier les factures impayées et les dettes fournisseurs.')
  } else {
    ecartSeverity = 'info'
    ecartReasons.push('Écart d\'arrondi tolérable.')
  }
  // Repris d'une autre année, un bien ou un prêt entre au bilan sans l'argent qui l'a payé.
  const debutAnnee = `${year}-01-01`
  if (ecartSeverity !== 'ok' && dispoSaisies) for (const m of tresorerie.manques) if (['orphelins', 'avant-solde', 'a-rapprocher', 'chez-stripe'].includes(m.cle) || m.cle.startsWith('solde:')) ecartReasons.push(m.texte)
  if (ecartSeverity !== 'ok' && (situation.biens.some((b) => b.acquisLe < debutAnnee) || prets.some((p) => p.depuis < debutAnnee)))
    ecartReasons.push('Des biens ou des emprunts viennent d’avant cette année : leur contrepartie d’ouverture n’est pas encore au bilan.')
  for (const p of ecartSeverity === 'ok' ? [] : prets) if (p.aRecevoir > 0) ecartReasons.push(`Le versement du prêt « ${p.libelle} » n’est pas noté : sa dette est au bilan, pas l’argent reçu.`)
  if (ecartSeverity !== 'ok' && stocks.valeur > 0) ecartReasons.push('Le stock d’ouverture entre au bilan sans sa contrepartie.')

  return NextResponse.json({
    year,
    arreteAu: jourArrete,
    // Une taxe retirée du résultat se dit à l'écran, dans tous les territoires et pour un exercice d'avant la franchise.
    resultatHorsTaxes: facturee !== 0 || deductible.total !== 0,
    actif,
    /** Du bénéfice TTC des indicateurs au résultat du bilan : chaque terme, pour l'expliquer à l'écran. */
    passage: { benefice: arrondiEuros(kpi.beneficeYtd), taxe: arrondiEuros(-(facturee - deductible.total)), achats: arrondiEuros(achatsImmobilises), usure: arrondiEuros(-amortissements), sorties: arrondiEuros(-valeurDesSorties), stocks: arrondiEuros(stocks.variation / 100) },
    /** Ce que les biens durables font au résultat, pour l'expliquer à l'écran. */
    biens: { achats: arrondiEuros(achatsImmobilises), amortissements: arrondiEuros(amortissements), valeurDesSorties: arrondiEuros(valeurDesSorties), sansFiche: arrondiEuros(immobilisations - (situation.brut - situation.amorti) / 100), pretsEnRetard: prets.reduce((n, p) => n + p.enRetard, 0) },
    stocks: { date: stocks.date, variation: stocks.variation / 100, premier: stocks.premier },
    passif: {
      ...passifSansEcart,
      ecartEquilibrage,
    },
    totalActif: Math.round(totalActif * 100) / 100,
    totalPassif: Math.round((totalPassifSansEcart + ecartEquilibrage) * 100) / 100,
    // BUG #10 : diagnostic d'équilibrage exposé à l'UI
    diagnostic: {
      ecart: ecartEquilibrage,
      ecartAbs: Math.round(ecartAbs * 100) / 100,
      severity: ecartSeverity,
      reasons: ecartReasons,
      capitalSaisi,
      dispoSaisies,
    },
  })
}
