/**
 * GET /api/comptabilite/bilan?year=YYYY
 *
 * PROMPT DEV 1 #5 — Vrai bilan PCG, distinct du compte de résultat.
 *
 * Tous les postes s'arrêtent à la même date, rendue dans `arreteAu` : ce soir
 * pour l'année en cours, le 31 décembre pour une autre (FB-02YDYI).
 *
 * ACTIF (ressources) :
 *   - 215x  Immobilisations corporelles brutes (achats catégorie 'materiel'),
 *           hors taxe quand la TVA de l'achat se récupère
 *           [MVP : pas d'amortissements, à enrichir avec une vraie fiche
 *            Immobilisation et amortissement linéaire]
 *   - 31x   Stocks de matières premières (semences, intrants…) — placeholder
 *   - 411   Créances clients (factures émises non payées + ventesManuelles non payées)
 *   - 4456  Crédit de TVA, quand la TVA déductible dépasse la TVA collectée
 *   - 512   Disponibilités banque — placeholder (besoin réconciliation manuelle)
 *
 * PASSIF (emplois) :
 *   - 101   Capital — placeholder (à saisir par l'exploitant)
 *   - 12    Résultat de l'exercice, hors taxe et sans le matériel immobilisé :
 *           bénéfice TTC − (TVA collectée − TVA déductible) + immobilisations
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
import prisma from "@/lib/prisma"
import { getKpiCompta } from "@/lib/kpi"
import { bornesExerciceKpi, chargerLignesDepensesDevise } from "@/lib/kpi/compta"
import { jourLocalISO } from "@/lib/jour-civil"
import { estMaterielImmobilise } from "@/lib/comptabilite/plan-comptable-agricole"
import { computeTvaPeriode } from "@/lib/kpi/tva"
import { chargerAvancesCompta, chargerEncoursCompta } from '@/lib/comptabilite/encours'
import { arrondiEuros } from '@/lib/comptabilite/arrondi'

export async function GET(request: NextRequest) {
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
  const immobilisations = materiel - deductible.immobilisations

  // Résultat du bilan : le bénéfice TTC des indicateurs, sans la TVA (déjà en
  // dette ou en crédit) ni le matériel (déjà à l'actif). Une commande dont le
  // taux reste à préciser y compte TTC : sa taxe n'est pas connue (FB-VY5BVE).
  // La TVA retirée est celle des ventes de l'année, même due plus tard (réel simplifié agricole).
  const resultatExercice = kpi.beneficeYtd - (facturee - deductible.total) + immobilisations

  // Récupérer Exploitation pour le capital social.
  const exploitation = await prisma.exploitation.findUnique({
    where: { userId },
    select: { capitalSocial: true },
  })
  const capital = exploitation?.capitalSocial ? Number(exploitation.capitalSocial) : 0

  // ─── ASSEMBLAGE ─────────────────────────────────────────────────────
  const actif = {
    immobilisations: Math.round(immobilisations * 100) / 100,
    stocks: 0, // placeholder MVP
    creances: Math.round(creances * 100) / 100,
    creditTVA: Math.round(solde.creditTVA * 100) / 100,
    // Trop versé, ou versé avant la date de l'achat : comme le 401 débiteur du FEC.
    avancesFournisseurs: arrondiEuros(encours.aRecuperer.total + avances.fournisseurs.total),
    disponibilites: 0, // placeholder MVP (nécessite réconciliation bancaire)
  }
  const totalActif = Object.values(actif).reduce((s, v) => s + v, 0)

  const passifSansEcart = {
    capital,
    resultatExercice: Math.round(resultatExercice * 100) / 100,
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
  const dispoSaisies = actif.disponibilites > 0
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
      ecartReasons.push('Disponibilités banque à 0 — réconciliation bancaire manuelle requise (MVP).')
    }
  } else if (ecartAbs >= seuilError) {
    ecartSeverity = 'error'
    ecartReasons.push('Écart anormal : passif et actif divergent malgré une saisie complète. Vérifier les factures impayées et les dettes fournisseurs.')
  } else {
    ecartSeverity = 'info'
    ecartReasons.push('Écart d\'arrondi tolérable.')
  }

  return NextResponse.json({
    year,
    arreteAu: jourLocalISO(fin),
    // Une taxe retirée du résultat se dit à l'écran, dans tous les territoires et pour un exercice d'avant la franchise.
    resultatHorsTaxes: facturee !== 0 || deductible.total !== 0,
    actif,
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
