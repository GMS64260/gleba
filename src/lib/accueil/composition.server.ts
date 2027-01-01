import { filtreArbresVivants, filtreCiblesVivantes } from "@/lib/verger/arbres-vivants"
import { SELECT_LOT_CIBLE } from "@/lib/verger/cible"
import { controlesVerger } from "@/lib/verger/greffes.server"
import { jourCivilStocke } from "@/lib/jour-civil"
/**
 * Composition serveur de l'accueil v2 (« La ferme d'abord », bento) : la
 * liste Aujourd'hui classée par urgence, l'état du jour des planches pour la
 * vignette du plan, les repères et l'agenda élevage, en UNE réponse.
 *
 * Règles (plan d'implémentation du 2026-10-08) :
 * - on appelle les services existants (`getTachesPotager`,
 *   `computeConseilIrrigation`, `getKpiMaraichage`, `getKpiCompta`,
 *   `chargerAgendaElevage`, `chargerDeclarationsReglementaires`), jamais un
 *   second calcul ;
 * - lecture seule : rien n'est écrit en base (l'arrosage du jour se calcule
 *   depuis le bilan hydrique, refonte du 2026-10-10) ;
 * - scopée par le TENANT (`getUserId`) pour les données métier, par
 *   l'ACTEUR (`getActeurId`) pour les préférences, comme les routes appelées ;
 * - une source en panne ne vide pas la page : elle est nommée dans
 *   `sourcesEnErreur` et l'écran le dit.
 */

import { besoinsAProduire } from "@/lib/boutique/stock-lie-disponible"
import prisma from "@/lib/prisma"
import { chargerAccesService } from "@/lib/abonnement/serveur"
import type { SessionExploitation } from "@/lib/auth-utils"
import { moduleOuvert } from "@/lib/exploitation/modules-chemins"
import { placerPlanches } from "@/lib/jardin/grille-planches"
import { getActeurId, getUserId } from "@/lib/exploitation/garde-session"
import { getTachesPotager } from "@/lib/taches-potager"
import { getKpiCompta, getKpiMaraichage } from "@/lib/kpi"
import { chargerAgendaElevage } from "@/lib/elevage/agenda.server"
import { chargerDeclarationsReglementaires } from "@/lib/elevage/declarations-reglementaires.server"
import type { ModuleId } from "@/lib/modules"
import { lireModulesActifs } from "@/lib/modules-actifs.server"
import { formatMontantDevise } from "@/lib/format-utils"
import { lignesAuCentime } from "@/lib/comptabilite/arrondi"
import { chargerEncoursCompta } from "@/lib/comptabilite/encours"
import { chargerFacturesRevenus, whereVentesRevenus } from "@/lib/kpi/compta"
import { ventilerRevenusParDevise } from "@/lib/comptabilite/ventilation-revenus"
import { chargerCheptelEnStock } from "@/lib/elevage/stock-cheptel"
import { deviseCouranteExploitation, monnaieFacture } from "@/lib/comptabilite/devise-reglement"
import { monnaieVente, SELECT_CONTEXTE_FISCAL_VENTE } from "@/lib/comptabilite/devise-vente"
import { avecDeviseVersee, SELECT_IDENTITE_DEPENSE } from "@/lib/comptabilite/devise-ecritures"
import { monnaieImpayee } from "@/lib/comptabilite/ventilation-impayees"
import { sommerParDevise, totalSiUneDevise, type TotalDevise } from "@/lib/comptabilite/totaux-devise"

import {
  bornesSemaineISO,
  classerParUrgence,
  etatPourRetard,
  jourLocalISO,
  libelleRetard,
  listerNoms,
} from "./classement"
import { echeanceDuJour, etatEcheance, hrefEcheance } from "./elevage"
import { recolteDominante } from "./reperes"
import { estCultureDuPlan, SELECT_CULTURE_DU_PLAN, whereCulturesDuPlan } from "@/lib/cultures/cultures-du-plan"
import { croissanceCulture } from "@/lib/plan-croissance"
import { mutationEtapeCulture } from "./mutations"
import { regrouperLotsVerger } from "./verger"
import { projeterParcelles } from "./carte"
import { TUILES_OPTIONNELLES, type IdTuile } from "./disposition"
import { libelleTypeIntervention } from "@/lib/interventions/types"
import { varieteAffichable } from "@/lib/cultures/label"
import type {
  AccueilAujourdhui,
  ElementAujourdhui,
  EtatPlanche,
  EtatRegistre,
  PlanVignetteDonnees,
  ReperesAccueil,
  TuilesOptionnelles,
} from "./types"

export interface OptionsComposition {
  /** Instant de référence (tests). */
  maintenant?: Date
  /**
   * Tuiles optionnelles affichées par la personne : leurs données ne sont
   * composées que sur demande (`?tuiles=verger,carte`), les autres jamais.
   */
  tuiles?: readonly IdTuile[]
}

/** Dernières lignes montrées par les tuiles de listes. */
const LIGNES_TUILE = 6

/** Largeur et longueur par défaut d'une planche sans dimensions, comme le plan 2D. */
const PLANCHE_LARGEUR_DEFAUT = 0.8
const PLANCHE_LONGUEUR_DEFAUT = 2

/** Horizon de l'agenda élevage affiché à l'accueil. */
const HORIZON_ELEVAGE_JOURS = 7

async function lireModulesAffichables(acteurId: string, restriction: ModuleId[] | null | undefined): Promise<ModuleId[]> {
  const modules = await lireModulesActifs(acteurId)
  // Les modules d'un membre organisent l'affichage ; la restriction de
  // l'exploitation (propriétaire) s'y ajoute. Aucun n'est une autorisation.
  return restriction ? modules.filter((m) => restriction.includes(m)) : modules
}

export async function composerAujourdhui(
  session: SessionExploitation,
  options: OptionsComposition = {},
): Promise<AccueilAujourdhui> {
  const maintenant = options.maintenant ?? new Date()
  const userId = getUserId(session)
  const acteurId = getActeurId(session)
  const annee = maintenant.getFullYear()
  const aujourdhui = jourLocalISO(maintenant)
  const debutJour = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate())
  const finJour = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate(), 23, 59, 59, 999)
  const semaine = bornesSemaineISO(maintenant)
  const sourcesEnErreur = new Set<string>()

  const lire = async <T>(source: string, fn: () => Promise<T>, repli: T): Promise<T> => {
    try {
      return await fn()
    } catch (e) {
      console.error(`[accueil] source « ${source} » en erreur :`, e)
      sourcesEnErreur.add(source)
      return repli
    }
  }

  const [modules, exploitation] = await Promise.all([
    lireModulesAffichables(acteurId, session.user.modulesExploitation ?? null),
    lire(
      "exploitation",
      () => prisma.exploitation.findUnique({ where: { userId }, select: { raisonSociale: true, territoire: true, devise: true } }),
      null,
    ),
  ])
  const accesService = await chargerAccesService(userId)
  const maraichageActif = modules.includes("maraichage") && accesService.ateliers.includes("maraichage")
  const elevageActif = modules.includes("elevage") && accesService.ateliers.includes("elevage")
  // Factures à finir ou impayées : formule gratuite ; repères financiers : gestion (Complet).
  const facturationActive = modules.includes("comptabilite") && accesService.facturation
  const comptaActif = modules.includes("comptabilite") && accesService.gestion
  // Devise courante : la devise déclarée, sinon celle du territoire (même
  // règle que la comptabilité ; lot devise-totaux-api).
  const devise = deviseCouranteExploitation(exploitation)
  /** Total historique arrondi à l'unité, `null` dès que deux devises coexistent. */
  const totalArrondi = (parDevise: readonly TotalDevise[]) => {
    const total = totalSiUneDevise(parDevise)
    return total === null ? null : Math.round(total)
  }

  const [taches, kpiMaraichage, agenda, animauxActifs, declarations, factures, kpiCompta, planches, arbres, objets, encours] =
    await Promise.all([
      maraichageActif
        ? lire(
            "tâches",
            () => getTachesPotager(userId, { start: semaine.debut, end: semaine.fin, annee }),
            null,
          )
        : null,
      maraichageActif ? lire("repères maraîchage", () => getKpiMaraichage(userId, annee, maintenant), null) : null,
      elevageActif
        ? lire("élevage", () => chargerAgendaElevage(userId, { horizonJours: HORIZON_ELEVAGE_JOURS, maintenant }), null)
        : null,
      // Têtes présentes, lots compris (même source que Stocks et Élevage) :
      // compter les seules fiches individuelles affichait « 0 animal » pour
      // un lot de 200 poules sans fiche nominative (revue du 2026-11-04).
      elevageActif
        ? lire(
            "élevage",
            async () => {
              const cheptel = await chargerCheptelEnStock(userId)
              return (
                cheptel.individuels.reduce((n, i) => n + i.tetes, 0) +
                cheptel.lots.reduce((n, l) => n + Math.max(0, l.tetes), 0)
              )
            },
            0,
          )
        : 0,
      elevageActif
        ? lire("déclarations", () => chargerDeclarationsReglementaires(userId, { year: annee, maintenant }), null)
        : null,
      facturationActive
        ? lire(
            "factures",
            () =>
              prisma.facture.findMany({
                where: {
                  userId,
                  type: { not: "avoir" },
                  OR: [{ statut: "brouillon" }, { statut: "emise", dateEcheance: { lt: debutJour } }],
                },
                select: { id: true, numero: true, statut: true, clientNom: true, totalTTC: true, dateEcheance: true, date: true, emetteurSnapshot: true },
                orderBy: { date: "desc" },
                take: 20,
              }),
            [],
          )
        : [],
      comptaActif ? lire("repères comptabilité", () => getKpiCompta(userId, annee, maintenant, { parDevise: true }), null) : null,
      // Mêmes droits que /api/jardin et /api/arbres sur une exploitation partagée.
      moduleOuvert(session.user.modulesExploitation, "maraichage") ? lire(
        "plan",
        () =>
          prisma.planche.findMany({
            where: { userId },
            orderBy: { nom: "asc" },
            select: {
              id: true,
              nom: true,
              posX: true,
              posY: true,
              largeur: true,
              longueur: true,
              rotation2D: true,
              // Mêmes cultures que le plan (GET /api/jardin).
              cultures: {
                where: whereCulturesDuPlan(userId, annee),
                select: SELECT_CULTURE_DU_PLAN,
              },
            },
          }),
        [],
      ) : [],
      moduleOuvert(session.user.modulesExploitation, "verger") ? lire(
        "plan",
        () => prisma.arbre.findMany({
          where: filtreArbresVivants(userId),
          select: { id: true, posX: true, posY: true, envergure: true, type: true, couleur: true },
        }),
        [],
      ) : [],
      lire(
        "plan",
        () =>
          prisma.objetJardin.findMany({
            where: { userId },
            select: { id: true, type: true, posX: true, posY: true, largeur: true, longueur: true, rotation2D: true, couleur: true },
          }),
        [],
      ),
      // Créances : même calcul que le Bilan et l'onglet Impayées (avoirs
      // imputés, règlements partiels déduits, ventes non facturées comprises).
      // L'accueil relisait `totalTTC` des factures émises : une facture soldée
      // par un avoir restait « à relancer » pour toujours, et 300 € reçus sur
      // 500 € affichaient encore 500 € (revue du 2026-11-04).
      comptaActif ? lire("factures", () => chargerEncoursCompta(userId, null, finJour, devise), null) : null,
    ])
  const controles = modules.includes("verger") && accesService.ateliers.includes("verger")
    ? await lire("verger", () => controlesVerger(userId, finJour, maintenant), [])
    : []
  const resteDuParFacture = new Map(
    (encours?.creances.items ?? []).filter((i) => i.source === "Facture").map((i) => [i.id, i.montant]),
  )
  const monnaieParFacture = new Map(
    (encours?.creances.items ?? []).filter((i) => i.source === "Facture").map((i) => [i.id, monnaieImpayee(i, devise)]),
  )
  /** Montant d'une pièce dans SA devise ; jamais réétiqueté dans la devise courante. */
  const montantPiece = (montant: number, monnaie: "EUR" | "XPF" | null) =>
    monnaie ? formatMontantDevise(montant, monnaie) : "montant indisponible : devise historique inconnue"

  const elements: ElementAujourdhui[] = []
  const planchesAArroser = new Set<string>()
  const planchesARecolter = new Set<string>()

  // ── Irrigation : planches à arroser aujourd'hui (bilan hydrique) ──────
  // Mêmes lignes que les tâches (`src/lib/irrigation/a-arroser.ts`) : plus de
  // passage planifié d'avance depuis la refonte du 2026-10-10.
  if (taches) {
    const pousser = (urgence: "critique" | "haute", etat: EtatRegistre) => {
      const groupe = taches.irrigation.filter((a) => a.urgence === urgence)
      if (groupe.length === 0) return
      const ids = groupe.map((a) => a.plancheRefId).filter((id): id is string => Boolean(id))
      const noms = groupe.map((a) => a.plancheNom).filter((n): n is string => Boolean(n))
      ids.forEach((id) => planchesAArroser.add(id))
      const liste = listerNoms(noms)
      const nbCultures = groupe.reduce((n, a) => n + a.cultureIds.length, 0)
      elements.push({
        id: `irrigation:${urgence}`,
        source: "irrigation",
        module: "maraichage",
        etat,
        titre: liste ? `Arroser ${liste}` : `Arroser ${nbCultures} culture${nbCultures > 1 ? "s" : ""}`,
        meta: [
          `${nbCultures} culture${nbCultures > 1 ? "s" : ""}`,
          groupe[0].raison,
        ].filter((m): m is string => Boolean(m)),
        action: { libelle: "Noter", href: "/maraichage/cultures/irriguer" },
        retardJours: urgence === "critique" ? 1 : 0,
        plancheIds: ids,
      })
    }
    pousser("critique", "critique")
    pousser("haute", "attention")
  }

  // ── Tâches du calendrier : du jour, déjà passées ou en retard ─────────
  // Une tâche prévue plus tôt dans la semaine, ou une récolte dont la fenêtre
  // court encore, n'est pas « en retard » (`retardJours` à 0) mais reste à
  // faire : sans elle, la liste annonçait « Rien d'urgent » dès le lendemain.
  // En jours civils : l'échéance d'une facture née d'un bon de livraison est
  // stockée à midi, et un écart d'instants lui ôtait un jour (FB-AOQO4Y).
  const joursDepuis = (date: string) => {
    if (!date) return 0
    const d = new Date(date)
    return Math.round((debutJour.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000)
  }
  const estDuJourOuEnRetard = (t: { date: string; fait: boolean; retardJours: number }) =>
    !t.fait && (t.retardJours > 0 || (t.date !== "" && joursDepuis(t.date) >= 0))
  const quand = (t: { date: string; retardJours: number }, prevu: string) => {
    const jours = joursDepuis(t.date)
    if (t.retardJours > 0 || jours <= 0) return libelleRetard(t.retardJours)
    return jours === 1 ? `${prevu} hier` : `${prevu} il y a ${jours} j`
  }

  if (taches) {
    for (const r of taches.recoltes.filter(estDuJourOuEnRetard)) {
      if (r.plancheRefId) planchesARecolter.add(r.plancheRefId)
      elements.push({
        id: `recolte:${r.id}`,
        source: "recolte",
        module: "maraichage",
        etat: etatPourRetard(r.retardJours, { critiqueApres: 21 }),
        titre: `Récolter ${r.especeNom}${r.plancheId ? ` ${r.plancheId}` : ""}`,
        meta: [joursDepuis(r.date) > 0 ? `prête depuis ${joursDepuis(r.date)} j` : "prête aujourd'hui", varieteAffichable(r.varieteNom)].filter(Boolean),
        action: {
          libelle: "Récolter",
          href: "/maraichage/recoltes",
          saisieRecolte: { cultureId: r.id, especeId: r.especeId, especeNom: r.especeNom, plancheNom: r.plancheId ?? null, unite: r.unite },
        },
        retardJours: r.retardJours,
        plancheIds: r.plancheRefId ? [r.plancheRefId] : [],
      })
    }
    for (const s of taches.semis.filter(estDuJourOuEnRetard)) {
      elements.push({
        id: `semis:${s.id}`,
        source: "semis",
        module: "maraichage",
        etat: etatPourRetard(s.retardJours),
        titre: `Semer ${s.especeNom}${s.plancheId ? ` ${s.plancheId}` : ""}`,
        // Hors de la fenêtre de l'ITP : dit sur la ligne, sans toucher au retard.
        meta: [quand(s, "prévu"), s.horsSaison ? "hors saison ITP" : "", varieteAffichable(s.varieteNom)].filter(Boolean),
        action: {
          libelle: "Fait",
          href: "/taches",
          mutation: mutationEtapeCulture(s.id, "semis", [s.especeNom, s.plancheId].filter(Boolean).join(" · "), s.version),
        },
        retardJours: s.retardJours,
        plancheIds: s.plancheRefId ? [s.plancheRefId] : [],
      })
    }
    for (const p of taches.plantations.filter(estDuJourOuEnRetard)) {
      elements.push({
        id: `plantation:${p.id}`,
        source: "plantation",
        module: "maraichage",
        etat: etatPourRetard(p.retardJours),
        titre: `Planter ${p.especeNom}${p.plancheId ? ` ${p.plancheId}` : ""}`,
        meta: [quand(p, "prévue"), p.horsSaison ? "hors saison ITP" : "", varieteAffichable(p.varieteNom)].filter(Boolean),
        action: {
          libelle: "Fait",
          href: "/taches",
          mutation: mutationEtapeCulture(p.id, "plantation", [p.especeNom, p.plancheId].filter(Boolean).join(" · "), p.version),
        },
        retardJours: p.retardJours,
        plancheIds: p.plancheRefId ? [p.plancheRefId] : [],
      })
    }
  }

  // ── Élevage : échéances du jour ou urgentes ───────────────────────────
  if (agenda) {
    for (const e of agenda.echeances.filter(echeanceDuJour)) {
      elements.push({
        id: `elevage:${e.id}`,
        source: "elevage",
        module: "elevage",
        etat: etatEcheance(e),
        urgent: e.gravite === "urgent",
        titre: e.titre,
        meta: [e.detail ?? ""].filter(Boolean),
        action: { libelle: "Ouvrir", href: hrefEcheance(e) },
        retardJours: -(e.joursRestants ?? 0),
        plancheIds: [],
      })
    }
  }

  // ── Boutique : commandes « à produire » attendues de l'élevage ───────
  if (elevageActif) {
    const besoins = await lire("besoins de la boutique", () => besoinsAProduire(prisma, userId, maintenant), [])
    for (const b of besoins) {
      if ((b.type !== "oeufs" && b.type !== "ruche") || b.manque <= 0) continue
      const retard = b.retraitLePlusProche ? Math.floor((maintenant.getTime() - new Date(b.retraitLePlusProche).getTime()) / 86_400_000) : 0
      elements.push({
        id: `boutique-a-produire:${b.type}:${b.ref}`,
        source: "elevage",
        module: "elevage",
        etat: etatPourRetard(retard, { critiqueApres: 0 }),
        titre: `À produire pour la boutique : ${b.nom} (${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 }).format(b.manque)} ${b.unite})`,
        meta: [`${b.commandes} commande${b.commandes > 1 ? "s" : ""} à produire`, b.retraitLePlusProche ? `retrait le ${new Date(b.retraitLePlusProche).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}` : ""].filter(Boolean),
        action: { libelle: "Ouvrir", href: b.type === "oeufs" ? "/elevage?tab=production&sub=oeufs" : "/elevage?tab=production&sub=ruche" },
        retardJours: retard,
        plancheIds: [],
      })
    }
  }

  // ── Verger : greffes et lots en pépinière à contrôler ─────────────────
  for (const c of controles) {
    const retard = joursDepuis(jourCivilStocke(c.date) ?? "")
    elements.push({
      id: `controle-${c.genre}:${c.id}`,
      source: "verger",
      module: "verger",
      etat: etatPourRetard(retard, { critiqueApres: 30 }),
      titre: c.titre,
      meta: [c.detail ?? "", retard > 0 ? `attendu depuis ${retard} j` : ""].filter(Boolean),
      action: { libelle: "Ouvrir", href: c.href },
      retardJours: retard,
      plancheIds: [],
    })
  }

  // ── Déclarations réglementaires sous délai ────────────────────────────
  if (declarations) {
    for (const d of declarations.declarations) {
      const aFaire = d.statut === "A_DECLARER" || d.statut === "HORS_DELAI" || d.statut === "A_COMPLETER"
      if (!aFaire || d.joursRestants > 7) continue
      const retard = -d.joursRestants
      elements.push({
        id: `declaration:${d.key}`,
        source: "declaration",
        module: "elevage",
        etat: d.statut === "HORS_DELAI" ? "critique" : etatPourRetard(retard, { critiqueApres: 0 }),
        titre: `Déclarer ${d.libelle}`,
        meta: [d.organisme, retard > 0 ? `hors délai depuis ${retard} j` : d.joursRestants === 0 ? "dernier jour" : `sous ${d.joursRestants} j`],
        action: { libelle: "Ouvrir", href: `/elevage?tab=alimentation&sub=registre&annee=${annee}` },
        retardJours: retard,
        plancheIds: [],
      })
    }
  }

  // ── Comptabilité : brouillons prêts et créances échues ────────────────
  for (const f of factures) {
    // Un brouillon n'a pas encore de devise figée : devise courante.
    const montant = montantPiece(f.totalTTC, monnaieFacture(f.emetteurSnapshot, f.date) ?? (f.statut === "brouillon" ? devise : null))
    if (f.statut === "brouillon") {
      elements.push({
        id: `facture:${f.id}`,
        source: "facture",
        module: "comptabilite",
        etat: "ok",
        titre: `Facture ${f.clientNom}`,
        meta: ["brouillon prêt", montant],
        // La facture elle-même, quel que soit son exercice : la page s'ouvrait sur les impayées de l'année en cours.
        action: { libelle: "Ouvrir", href: `/comptabilite/factures?id=${f.id}` },
        retardJours: 0,
        plancheIds: [],
      })
      continue
    }
    // Rien à relancer pour une facture soldée (avoir, règlements) ou si la
    // lecture des encours a échoué (source nommée en erreur plus bas).
    const resteDu = resteDuParFacture.get(f.id)
    if (resteDu === undefined) continue
    const retard = Math.max(0, joursDepuis(jourCivilStocke(f.dateEcheance) ?? ""))
    elements.push({
      id: `creance:${f.id}`,
      source: "creance",
      module: "comptabilite",
      etat: etatPourRetard(retard, { critiqueApres: 30 }),
      titre: `Relancer ${f.clientNom}`,
      meta: [f.numero, `échue depuis ${retard} j`, montantPiece(resteDu, monnaieParFacture.get(f.id) ?? null)],
      action: { libelle: "Ouvrir", href: `/comptabilite/factures?id=${f.id}` },
      retardJours: retard,
      plancheIds: [],
    })
  }

  // ── Vignette du plan : état du jour peint sur les planches ────────────
  const positionnement = placerPlanches(planches)
  const plan: PlanVignetteDonnees = {
    placementsAutomatiques: positionnement.placements.length,
    planches: positionnement.planches.map((p) => {
      // En place aujourd'hui, comme le plan la dessine : une culture seulement
      // prévue pour le printemps n'occupe pas encore sa planche.
      let etat: EtatPlanche = p.cultures.some((c) => estCultureDuPlan(c, annee) && croissanceCulture(c, maintenant) !== null) ? "en-place" : "libre"
      if (planchesAArroser.has(p.id)) etat = "arroser"
      else if (planchesARecolter.has(p.id)) etat = "recolter"
      return {
        id: p.id,
        nom: p.nom,
        posX: p.posX,
        posY: p.posY,
        largeur: p.largeur ?? PLANCHE_LARGEUR_DEFAUT,
        longueur: p.longueur ?? PLANCHE_LONGUEUR_DEFAUT,
        rotation2D: p.rotation2D ?? 0,
        etat,
      }
    }),
    arbres,
    objets,
  }
  const sansElements = !planches.length && !arbres.length && !objets.length && !sourcesEnErreur.has("plan")

  // ── Repères ───────────────────────────────────────────────────────────
  const tachesSemaine = taches
    ? [
        ...[...taches.semis, ...taches.plantations, ...taches.recoltes].filter((t) => !t.fait),
        ...taches.irrigation,
      ]
    : null
  const reperes: ReperesAccueil = {
    maraichage: kpiMaraichage
      ? {
          culturesActives: kpiMaraichage.culturesActives,
          culturesPlanifiees: kpiMaraichage.culturesPlanifiees,
          culturesReportees: kpiMaraichage.culturesReportees,
          culturesTerminees: kpiMaraichage.culturesTerminees,
          surfaceCultiveeM2: Math.round(kpiMaraichage.surfaceCultiveeM2),
          planchesCount: kpiMaraichage.planchesCount,
          recoltes: recolteDominante(kpiMaraichage),
        }
      : null,
    comptabilite: kpiCompta
      ? {
          beneficeYtd: totalArrondi(kpiCompta.beneficeYtdParDevise),
          beneficeYtdParDevise: kpiCompta.beneficeYtdParDevise,
          margePercentYtd: kpiCompta.margePercentYtd === null ? null : Math.round(kpiCompta.margePercentYtd),
          // Toutes années, comme l'onglet Impayées : une créance de décembre reste due en janvier.
          nbRevenusNonPayes: encours?.creances.items.length ?? kpiCompta.nbRevenusNonPayes,
          devise,
        }
      : null,
    // Tâches illisibles (source en erreur) : ni « 0 tâche » ni « rien en retard ».
    semaine: taches && tachesSemaine
      ? { aFaire: tachesSemaine.length, enRetard: taches.stats.enRetard }
      : maraichageActif ? null : { aFaire: 0, enRetard: 0 },
  }

  // ── Tuiles optionnelles (catalogue) : composées seulement si demandées ──
  const demandees = new Set((options.tuiles ?? []).filter((t) => TUILES_OPTIONNELLES.includes(t)))
  const optionnelles: TuilesOptionnelles = {}
  const debutMois = new Date(maintenant.getFullYear(), maintenant.getMonth(), 1)

  if (demandees.has("recoltes-semaine") && taches) {
    optionnelles.recoltesSemaine = taches.recoltes
      .filter((r) => !r.fait && !estDuJourOuEnRetard(r))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((r) => ({
        cultureId: r.id,
        especeId: r.especeId,
        especeNom: r.especeNom,
        varieteNom: varieteAffichable(r.varieteNom) || null,
        plancheNom: r.plancheId ?? null,
        date: r.date,
        unite: r.unite,
      }))
  }

  const [tresorerie, verger, stocks, ventes, journal, carte, fond] = await Promise.all([
    demandees.has("tresorerie") && comptaActif
      ? lire(
          "trésorerie",
          async () => {
            if (!encours) throw new Error("encours indisponibles")
            const ids = [...resteDuParFacture.keys()]
            const emises = ids.length
              ? await prisma.facture.findMany({
                  where: { userId, id: { in: ids } },
                  select: { id: true, numero: true, clientNom: true, dateEcheance: true },
                  orderBy: [{ dateEcheance: "asc" }, { date: "asc" }],
                  take: LIGNES_TUILE,
                })
              : []
            // Repères comptables en erreur : créances seules, totaux à zéro (comme avant).
            const k = kpiCompta
            const totalCreancesParDevise = sommerParDevise(
              encours.creances.items, (i) => monnaieImpayee(i, devise), (i) => i.montant, devise)
            return {
              devise,
              revenusYtd: totalArrondi(k?.revenusYtdParDevise ?? []),
              revenusYtdParDevise: (k?.revenusYtdParDevise ?? []).map(({ monnaie, total, count }) => ({ monnaie, total, count })),
              depensesYtd: totalArrondi(k?.depensesYtdParDevise ?? []),
              depensesYtdParDevise: k?.depensesYtdParDevise ?? [],
              beneficeYtd: totalArrondi(k?.beneficeYtdParDevise ?? []),
              beneficeYtdParDevise: k?.beneficeYtdParDevise ?? [],
              margePercentYtd: k?.margePercentYtd == null ? null : Math.round(k.margePercentYtd),
              creances: emises.map((f) => {
                const echeance = f.dateEcheance ? new Date(f.dateEcheance) : null
                return {
                  id: f.id,
                  numero: f.numero,
                  client: f.clientNom,
                  montant: resteDuParFacture.get(f.id) ?? 0,
                  monnaie: monnaieParFacture.get(f.id) ?? null,
                  echeance: echeance ? echeance.toISOString() : null,
                  retardJours: Math.max(0, joursDepuis(jourCivilStocke(f.dateEcheance) ?? "")),
                }
              }),
              // Toutes les créances (factures, ventes d'atelier et ventes à
              // crédit non facturées), comme le Bilan.
              totalCreances: totalArrondi(totalCreancesParDevise),
              totalCreancesParDevise,
              nbDepensesNonPayees: k?.nbDepensesNonPayees ?? 0,
              depensesNonPayees: totalArrondi(k?.depensesNonPayeesYtdParDevise ?? []),
              depensesNonPayeesParDevise: k?.depensesNonPayeesYtdParDevise ?? [],
            }
          },
          null,
        )
      : undefined,
    demandees.has("verger") && modules.includes("verger") && accesService.ateliers.includes("verger")
      ? lire(
          "verger",
          async () =>
            regrouperLotsVerger(
              await prisma.operationArbre.findMany({
                where: { userId, AND: [filtreCiblesVivantes(userId)], fait: false, abandonneeLe: null, aConfirmer: false },
                select: {
                  id: true,
                  type: true,
                  description: true,
                  datePrevue: true,
                  fenetreDebut: true,
                  dateLimite: true,
                  abandonneeLe: true,
                  fait: true,
                  effectifConcerne: true,
                  arbre: { select: { id: true, nom: true } },
                  lotArbres: { select: SELECT_LOT_CIBLE },
                },
                orderBy: { datePrevue: "asc" },
                take: 500,
              }),
              maintenant,
            ),
          null,
        )
      : undefined,
    demandees.has("stocks") && elevageActif
      ? lire(
          "stocks",
          async () => {
            const stocks = await prisma.userStockAliment.findMany({
              where: { userId, stock: { not: null }, stockMin: { not: null } },
              select: { alimentId: true, stock: true, stockMin: true, aliment: { select: { nom: true } } },
            })
            return {
              aliments: stocks
                .filter((s) => (s.stock ?? 0) <= (s.stockMin ?? 0))
                .sort((a, b) => (a.stock ?? 0) / Math.max(a.stockMin ?? 1, 1) - (b.stock ?? 0) / Math.max(b.stockMin ?? 1, 1))
                .slice(0, LIGNES_TUILE)
                .map((s) => ({ id: s.alimentId, nom: s.aliment.nom, stock: s.stock ?? 0, stockMin: s.stockMin ?? 0 })),
              peremptions: (agenda?.echeances ?? [])
                .filter((e) => e.kind === "medicament_peremption")
                .slice(0, LIGNES_TUILE)
                .map((e) => ({ id: e.id, titre: e.titre, detail: e.detail ?? null, joursRestants: e.joursRestants })),
            }
          },
          null,
        )
      : undefined,
    demandees.has("ventes") && comptaActif
      ? lire(
          "ventes",
          async () => {
            // Total du mois : même périmètre que Transactions et les KPI
            // (ventes, factures signées, avoirs déduits). Les ventes facturées
            // manquaient au total, qui ne lisait que les ventes manuelles
            // (revue du 2026-11-04).
            const [dernieres, dernieresFactures, ventesMois, facturesMois] = await Promise.all([
              prisma.venteManuelle.findMany({
                where: { userId },
                select: { ...SELECT_IDENTITE_DEPENSE, date: true, description: true, montant: true, clientNom: true, paye: true, client: { select: { nom: true } }, ...SELECT_CONTEXTE_FISCAL_VENTE },
                orderBy: { date: "desc" },
                take: LIGNES_TUILE,
              }),
              prisma.facture.findMany({
                where: { userId, statut: { in: ["emise", "payee"] } },
                select: { id: true, date: true, numero: true, type: true, objet: true, totalTTC: true, clientNom: true, statut: true, emetteurSnapshot: true },
                orderBy: { date: "desc" },
                take: LIGNES_TUILE,
              }),
              prisma.venteManuelle.findMany({ where: whereVentesRevenus(userId, debutMois, finJour) }),
              chargerFacturesRevenus(userId, debutMois, finJour),
            ])
            const lignes = [
              ...lignesAuCentime(await avecDeviseVersee(userId, dernieres, devise), "montant").map((v) => ({
                id: `vente-${v.id}`,
                date: v.date,
                description: v.description,
                montant: v.montant,
                client: v.client?.nom ?? v.clientNom ?? null,
                paye: v.paye,
                monnaie: monnaieVente(v, devise),
              })),
              ...lignesAuCentime(dernieresFactures, "totalTTC").map((f) => ({
                id: `facture-${f.id}`,
                date: f.date,
                description: `${f.type === "avoir" ? "Avoir" : "Facture"} ${f.numero}${f.objet ? ` · ${f.objet}` : ""}`,
                montant: (f.type === "avoir" ? -1 : 1) * f.totalTTC,
                client: f.clientNom,
                paye: f.type === "avoir" || f.statut === "payee",
                monnaie: monnaieFacture(f.emetteurSnapshot, f.date),
              })),
            ]
              .sort((a, b) => b.date.getTime() - a.date.getTime())
              .slice(0, LIGNES_TUILE)
            // Total du mois devise par devise (pièce : devise figée ; vente sans
            // contexte figé : devise courante), jamais additionnées.
            const totalMoisParDevise = ventilerRevenusParDevise(
              lignesAuCentime(await avecDeviseVersee(userId, ventesMois, devise), "montant"), facturesMois,
              (v) => monnaieVente(v, devise),
              (f) => monnaieFacture(f.emetteurSnapshot, f.date),
              devise,
            ).map(({ monnaie, total, count }) => ({ monnaie, total, count }))
            return {
              devise,
              totalMois: totalArrondi(totalMoisParDevise),
              totalMoisParDevise,
              nbMois: ventesMois.length + facturesMois.length,
              dernieres: lignes.map((l) => ({ ...l, date: l.date.toISOString() })),
            }
          },
          null,
        )
      : undefined,
    demandees.has("journal") && maraichageActif
      ? lire(
          "journal",
          async () => {
            const interventions = await prisma.intervention.findMany({
              where: { userId, fait: true },
              select: { id: true, date: true, type: true, description: true },
              orderBy: { date: "desc" },
              take: LIGNES_TUILE,
            })
            return {
              entrees: interventions.map((i) => ({
                id: `intervention:${i.id}`,
                date: i.date.toISOString(),
                titre: libelleTypeIntervention(i.type),
                detail: i.description ?? null,
                href: "/interventions",
              })),
            }
          },
          null,
        )
      : undefined,
    demandees.has("carte") || sansElements
      ? lire(
          "carte",
          async () => {
            const limite = 60
            const parcelles = await prisma.parcelleGeo.findMany({
              where: { userId },
              select: { id: true, nom: true, geometry: true, couleur: true, surface: true, usage: true },
              orderBy: { id: "asc" },
              take: limite,
            })
            // Limiter la complexité du dessin, jamais le total annoncé.
            const total = parcelles.length === limite
              ? await prisma.parcelleGeo.aggregate({ where: { userId }, _count: true, _sum: { surface: true } })
              : null
            const surface = total ? (total._sum.surface ?? 0) : parcelles.reduce((s, p) => s + (p.surface ?? 0), 0)
            return {
              nbParcelles: total?._count ?? parcelles.length,
              surfaceHa: Math.round(surface * 100) / 100,
              vignette: projeterParcelles(
                parcelles.map((p) => ({ id: p.id, nom: p.nom, geometry: p.geometry, couleur: p.couleur, surfaceHa: p.surface, usage: p.usage })),
              ),
            }
          },
          null,
        )
      : undefined,
    sansElements
      ? lire("plan", () => prisma.fondPlan.findUnique({
          where: { userId_parcelleKey: { userId, parcelleKey: "global" } },
          select: { id: true },
        }), null)
      : null,
  ])
  if (tresorerie !== undefined) optionnelles.tresorerie = tresorerie
  if (verger !== undefined) optionnelles.verger = verger
  if (stocks !== undefined) optionnelles.stocks = stocks
  if (ventes !== undefined) optionnelles.ventes = ventes
  if (journal !== undefined) optionnelles.journal = journal
  if (demandees.has("carte")) optionnelles.carte = carte
  if (sansElements) {
    if (fond) plan.fondGlobal = true
    else if (carte?.nbParcelles) plan.carte = carte
    else if (!carte) sourcesEnErreur.add("plan")
  }

  return {
    date: aujourdhui,
    annee,
    exploitation: { nom: exploitation?.raisonSociale ?? null },
    modules,
    elements: classerParUrgence(elements),
    plan,
    reperes,
    elevage: agenda
      ? {
          animauxActifs,
          // Pas de doublon avec la liste du jour (retour de Guillaume du
          // 2026-10-10) : la tuile ne montre que ce qui vient ensuite, et dit
          // combien d'échéances sont déjà dans la liste au-dessus.
          echeances: agenda.echeances.filter((e) => !echeanceDuJour(e)).slice(0, 6),
          counts: { total: agenda.counts.total, urgent: agenda.counts.urgent , dansListeDuJour: agenda.echeances.filter(echeanceDuJour).length },
        }
      : null,
    optionnelles,
    sourcesEnErreur: Array.from(sourcesEnErreur),
  }
}
