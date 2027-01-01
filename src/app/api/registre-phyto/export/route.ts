/**
 * GET /api/registre-phyto/export?from=&to=&format=pdf|csv&parcelleId=&especeId=
 *
 * PROMPT 11 LOT C — Export du registre phyto pour contrôle DRAAF / Agence Bio.
 *
 * - PDF A4 paysage avec mentions légales en pied de page.
 * - CSV UTF-8 avec BOM, séparateur `;` (compatible Excel FR).
 */

import { NextRequest, NextResponse } from "next/server"
import { dispositionDocument, dispositionTelechargement } from "@/lib/http/disposition-fichier"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import PDFDocument from "pdfkit"
import { identifiantLegalAffichage } from "@/lib/territoires"
import { applicateurPhyto } from "@/lib/tracabilite/projection-phyto"
import { jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"
import { classifierProduit } from "@/lib/tracabilite/registre-phyto"
import { celluleCsv } from "@/lib/csv-cellule"
import { contientTexte } from "@/lib/recherche/texte"
import { METHODES_OBSERVATION_REGISTRE } from "@/lib/tracabilite/conformite-observation-phyto"
import { lireContexteRegistre, type ContexteRegistre, type LigneAvecContexte, type ReferencesLieu } from "@/lib/tracabilite/contexte-registre"
import { LIBELLES_SOURCE, type SourceRegistre } from "@/lib/tracabilite/historique-phyto"
import {
  FILTRE_INTERVENTIONS_REGISTRE,
  UTILISATION_SEMIS_TRAITE,
  mentionsSemences,
  typeUtilisation,
} from "@/lib/tracabilite/utilisation-semences"
import { formatNombrePdf } from "@/lib/format-utils"
import { cibleDe, SELECT_LOT_CIBLE } from "@/lib/verger/cible"
import { labelMethode } from "@/lib/phyto/methodes"
import { traitementParMethode, traitementSurEspece, traitementSurParcelle } from "@/lib/tracabilite/filtres-registre"

type Format = "pdf" | "csv"

// Revue de conformité du 2026-11-12 : l'ancien pied citait l'arrêté du 4 mai
// 2017 (délais et conditions d'emploi), pas le texte du registre, et
// affirmait une conformité que l'export ne vérifie pas seul.
const MENTION_LEGALE =
  "Registre d'utilisation des produits phytopharmaceutiques (arrêté du 24 décembre 2025, annexe I). " +
  "Les mentions marquées manquantes dans Gleba restent à compléter par l'exploitant."

export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  const sp = request.nextUrl.searchParams
  const format = (sp.get("format") || "pdf").toLowerCase() as Format
  const fromStr = sp.get("from")
  const toStr = sp.get("to")
  const parcelleId = sp.get("parcelleId")
  const especeId = sp.get("especeId")

  // Bornes en jours civils de l'exploitation, comme l'écran du registre
  // (`genererRegistrePhyto`) : « 2026-12-31 » lu par `new Date()` valait minuit
  // UTC, et un traitement marqué fait le 31/12 à 10 h sortait de l'export
  // annuel (revue du 2026-11-04).
  const from = fromStr ? debutJourCivil(fromStr) : new Date(new Date().getFullYear(), 0, 1)
  const to = toStr ? finJourCivil(toStr) : new Date(new Date().getFullYear(), 11, 31, 23, 59, 59, 999)
  // Une borne envoyée vide (« from= ») n'est pas une période : l'export prenait l'année en cours sans le dire.
  if (fromStr === "" || toStr === "" || Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    return NextResponse.json({ error: "Paramètres from/to invalides" }, { status: 400 })
  }
  if (format !== "pdf" && format !== "csv") {
    return NextResponse.json({ error: "Format invalide (pdf|csv)" }, { status: 400 })
  }

  const userId = session!.user.id
  // DEV3 #2 — filtres supplémentaires (méthode + recherche produit)
  const methodeFilter = sp.get("methode")
  const produitFilter = sp.get("produit")

  const [user, exploitation, interventions, observations, operationsArbres, parcelles] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, email: true, certiphytoNum: true, certiphytoValidite: true },
    }),
    // DEV3 #2 — En-tête PDF avec raison sociale + SIRET + agrément Ecocert
    prisma.exploitation.findUnique({
      where: { userId },
      select: {
        raisonSociale: true,
        territoire: true,
        siret: true,
        identifiantLegal: true,
        adresseSiege: true,
        codePostal: true,
        ville: true,
        certifBioOrganisme: true,
      },
    }),
    prisma.intervention.findMany({
      where: {
        userId,
        // Un traitement planifié n'a pas été appliqué (même règle que l'écran).
        fait: true,
        date: { gte: from, lte: to },
        // Traitements (tableaux A et C) et semis de semences traitées
        // (tableau D) : même filtre que l'écran du registre. Le lieu demandé se
        // juge après lecture, sur la localisation du jour du traitement.
        AND: [FILTRE_INTERVENTIONS_REGISTRE],
      },
      include: {
        produitPhytoRef: true,
        operateur: { select: { name: true, email: true } },
        user: { select: { name: true, email: true } },
        parcelle: { select: { id: true, nom: true } },
      },
      orderBy: { date: "asc" },
    }),
    // DEV3 #2 — Inclure les observations Santé & Phyto du Verger qui
    // contiennent désormais les mêmes champs réglementaires (cf migration
    // 20260514260100). Filtre : observations avec produit/méthode chimique.
    prisma.observationSante.findMany({
      where: {
        userId,
        date: { gte: from, lte: to },
        OR: [
          { methodeTraitement: { in: [...METHODES_OBSERVATION_REGISTRE] } },
          { produit: { not: null } },
          { numAMM: { not: null } },
        ],
      },
      include: {
        arbre: { select: { id: true, nom: true, espece: true, variete: true, parcelleGeoId: true } },
        lotArbres: { select: { ...SELECT_LOT_CIBLE, parcelleGeoId: true } },
        operateur: { select: { name: true, email: true } },
        user: { select: { name: true, email: true } },
        parcelle: { select: { id: true, nom: true } },
      },
      orderBy: { date: "asc" },
    }),
    // 3ᵉ source de l'écran (QA cmsoghh2b) : les traitements saisis dans
    // Verger > Opérations. L'export les omettait : la « Bouillie bordelaise
    // 3 kg » d'un pommier figurait à l'écran mais pas dans le PDF remis au
    // contrôleur (revue du 2026-11-04).
    prisma.operationArbre.findMany({
      where: {
        userId,
        type: "traitement",
        fait: true,
        date: { gte: from, lte: to },
        OR: [{ produit: { not: null } }, { description: { not: null } }],
      },
      include: {
        arbre: { select: { id: true, nom: true, espece: true, variete: true, parcelleGeoId: true, parcelleGeo: { select: { nom: true } } } },
        lotArbres: { select: { ...SELECT_LOT_CIBLE, parcelleGeoId: true } },
        user: { select: { name: true, email: true } },
        operateur: { select: { name: true, email: true } },
      },
      orderBy: { date: "asc" },
    }),
    // Relue en entier : un nom figé peut désigner plusieurs parcelles.
    parcelleId ? prisma.parcelleGeo.findMany({ where: { userId }, select: { id: true, nom: true } }) : Promise.resolve([]),
  ])

  // Lookups séparés pour culture/planche/arbre (le modèle Intervention n'a
  // pas de relations Prisma directes vers ces entités — cf route GET existante).
  const cultureIds = [...new Set(interventions.map((i) => i.cultureId).filter((x): x is number => x != null))]
  const plancheIds = [...new Set(interventions.map((i) => i.plancheId).filter((x): x is string => !!x))]
  const arbreIds = [...new Set(interventions.map((i) => i.arbreId).filter((x): x is number => x != null))]

  const [cultures, planches, arbres] = await Promise.all([
    cultureIds.length > 0
      ? prisma.culture.findMany({
          // Colonnes sans clé étrangère : chaque lecture reste bornée au compte.
          where: { id: { in: cultureIds }, userId },
          include: { espece: { select: { id: true, nom: true } }, variete: { select: { id: true, nom: true } }, planche: { select: { nom: true, parcelleGeoId: true } } },
        })
      : Promise.resolve([]),
    plancheIds.length > 0
      ? prisma.planche.findMany({ where: { userId, OR: [{ id: { in: plancheIds } }, { nom: { in: plancheIds } }] }, select: { id: true, nom: true, parcelleGeoId: true } })
      : Promise.resolve([]),
    arbreIds.length > 0
      ? prisma.arbre.findMany({ where: { id: { in: arbreIds }, userId }, select: { id: true, nom: true, espece: true, variete: true, parcelleGeoId: true } })
      : Promise.resolve([]),
  ])

  const cultureById = new Map(cultures.map((c) => [c.id, c]))
  // Avant le 2026-09-28, une intervention citait sa planche par son nom : sans lui, l'export donnait la planche actuelle de la culture.
  const plancheById = new Map([...planches.map((p) => [p.nom, p] as const), ...planches.map((p) => [p.id, p] as const)])
  const arbreById = new Map(arbres.map((a) => [a.id, a]))

  // Modèle ligne d'export normalisé + filtrage post-fetch par especeId/methode/produit.
  // Contexte réglementaire d'une ligne (culture, localisation, conduite
  // biologique) : celui figé à l'enregistrement, sinon relu des fiches
  // actuelles pour les lignes antérieures (revue de conformité, C4).
  const contexteDe = async (
    ligne: LigneAvecContexte,
    refs: ReferencesLieu,
  ): Promise<ContexteRegistre & { contexteFige: boolean }> =>
    lireContexteRegistre(prisma, userId, ligne, refs)
  const contextesIntervention = await Promise.all(
    interventions.map((i) =>
      contexteDe(i, { cultureId: i.cultureId, plancheId: i.plancheId, arbreId: i.arbreId, parcelleId: i.parcelleId }),
    ),
  )
  const contextesObservation = await Promise.all(
    observations.map((o) => contexteDe(o, { arbreId: o.arbreId, lotArbresId: o.lotArbresId, effectifConcerne: o.effectifConcerne, parcelleId: o.parcelleId })),
  )
  const contextesOperation = await Promise.all(
    operationsArbres.map((op) => contexteDe(op, { arbreId: op.arbreId, lotArbresId: op.lotArbresId, effectifConcerne: op.effectifConcerne })),
  )

  const lignesIntervention = interventions.map((i, index) => {
    const ref = i.produitPhytoRef
    const contexte = contextesIntervention[index]
    const culture = i.cultureId ? cultureById.get(i.cultureId) : null
    // Le lieu enregistré prime : la culture a pu changer de planche depuis le traitement.
    const planche = (i.plancheId ? plancheById.get(i.plancheId) : null) ?? culture?.planche
    const arbre = i.arbreId ? arbreById.get(i.arbreId) : null
    const espece = culture?.espece.nom ?? culture?.espece.id ?? arbre?.espece ?? null
    const variete = culture?.variete?.nom ?? culture?.variete?.id ?? arbre?.variete ?? null
    // surfaceTraitee est saisie en m² : conversion en ha (audit #37, facteur 10 000).
    const surfaceHa = i.surfaceTraiteeHa ?? (i.surfaceTraitee != null ? i.surfaceTraitee / 10000 : null)
    const semis = typeUtilisation(i) === UTILISATION_SEMIS_TRAITE
    // Nature déclarée seulement : l'export ne publie pas une classification devinée du nom.
    const natureDeclaree = classifierProduit({ natureProduit: i.natureProduit, nom: null }).classification
    return {
      source: "intervention",
      // Jour civil, comme l'écran du registre (cmvnulry1) : `slice(0, 10)` de
      // l'ISO donnait la veille d'un traitement saisi entre minuit et 2 h à Paris.
      date: jourCivilStocke(i.date) ?? "",
      parcelleId: i.parcelleId ?? null,
      parcelleActuelleId: planche?.parcelleGeoId ?? arbre?.parcelleGeoId ?? null,
      plancheId: i.plancheId ?? null,
      parcelle: i.parcelle?.nom ?? planche?.nom ?? null,
      espece,
      variete,
      // Une surface semée (tableau D) n'est pas une surface traitée.
      surfaceHa: semis ? null : surfaceHa,
      surfaceSemeeHa: semis ? surfaceHa : null,
      cible: i.cibleTraitement ?? null,
      methode: ref?.classification ?? natureDeclaree,
      // Ce qui a été enregistré sur le traitement prime sur le référentiel
      // actuel (revue de conformité du 2026-11-12, C4).
      produit: i.produitPhyto ?? ref?.nomCommercial ?? null,
      amm: i.numAMM ?? ref?.amm ?? null,
      // Substances enregistrées sur la ligne (semences) avant le référentiel actuel.
      substance: i.substancesActives ?? ref?.substanceActive ?? null,
      classification: ref?.classification ?? natureDeclaree,
      autoriseAB: ref?.autoriseAB ?? null,
      dose: i.doseAppliquee != null ? `${formatNombrePdf(i.doseAppliquee, 6)} ${i.uniteDose ?? ""}`.trim() : null,
      doseValeur: i.doseAppliquee ?? null,
      doseUnite: i.uniteDose ?? null,
      volumeBouillie: i.volumeBouillieLHa ?? null,
      volumeBouillieTotal: i.volumeBouillieLTotal ?? null,
      dar: i.dar ?? null,
      // Délai recopié du catalogue sur une ligne ancienne : indicatif.
      darIndicatif: i.darIndicatif === true && i.dar != null,
      temperatureC: i.temperatureC ?? null,
      ventKmh: i.ventKmh ?? null,
      hygrometriePct: i.hygrometriePct ?? null,
      pluie24h: i.pluie24h,
      pluie24hMm: i.pluie24hMm ?? null,
      epiPortes: i.epiPortes,
      zntRespectee: i.zntRespectee,
      zntDistanceM: i.zntDistanceM ?? null,
      // QA cmvgeltj1 — opérateur saisi en texte libre (notes) avant le titulaire du compte.
      operateur: applicateurPhyto(i),
      certiphytoNum: i.certiphytoNum ?? null,
      certiphytoValidite: i.certiphytoValidite?.toISOString().slice(0, 10) ?? null,
      justification: i.justification ?? null,
      ...mentionsAnnexeI(contexte, {
        stadeBBCH: i.stadeBBCH,
        heureDebut: i.heureDebut,
        heureFin: i.heureFin,
        rentreeAnticipee: i.rentreeAnticipee,
        siretBeneficiaire: i.siretBeneficiaire,
        numLot: i.intrantNumLot,
      }),
      ...mentionsSemences({ ...i, localisationRegistre: contexte.localisationRegistre }),
    }
  })

  const lignesObservation = observations.map((o, index) => ({
    source: "observation_sante",
    date: jourCivilStocke(o.date) ?? "",
    parcelleId: o.parcelleId ?? null,
    parcelleActuelleId: (o.lotArbres ?? o.arbre)?.parcelleGeoId ?? null,
    plancheId: null as string | null,
    parcelle: o.parcelle?.nom ?? o.lotArbres?.parcelleGeo?.nom ?? null,
    espece: (o.lotArbres ?? o.arbre)?.espece ?? null,
    variete: (o.lotArbres ?? o.arbre)?.variete ?? null,
    surfaceHa: o.surfaceTraiteeHa ?? null,
    surfaceSemeeHa: null as number | null,
    cible: o.diagnostic ?? o.symptome ?? null,
    methode: o.methodeTraitement ?? null,
    produit: o.produit ?? null,
    amm: o.numAMM ?? null,
    substance: null as string | null,
    classification: o.methodeTraitement ?? null,
    autoriseAB: null as boolean | null,
    dose: o.doseAppliquee != null ? `${formatNombrePdf(o.doseAppliquee, 6)} ${o.uniteDose ?? ""}`.trim() : null,
    doseValeur: o.doseAppliquee ?? null,
    doseUnite: o.uniteDose ?? null,
    volumeBouillie: o.volumeBouillieLHa ?? null,
    volumeBouillieTotal: o.volumeBouillieLTotal ?? null,
    dar: o.dar ?? null,
    temperatureC: o.temperatureC ?? null,
    ventKmh: o.ventKmh ?? null,
    hygrometriePct: o.hygrometriePct ?? null,
    pluie24h: o.pluie24h,
    pluie24hMm: o.pluie24hMm ?? null,
    epiPortes: o.epiPortes,
    zntRespectee: o.zntRespectee,
    zntDistanceM: o.zntDistanceM ?? null,
    operateur: applicateurPhyto(o),
    certiphytoNum: o.certiphytoNum ?? null,
    certiphytoValidite: null as string | null,
    justification: o.traitement ?? null,
    ...mentionsAnnexeI(contextesObservation[index], { stadeBBCH: o.stadeBBCH }),
    ...mentionsSemences({}),
  }))

  const lignesOperation = operationsArbres.map((op, index) => {
    const { classification } = classifierProduit({ natureProduit: op.natureProduit, nom: op.produit ?? null })
    const cible = cibleDe(op)
    return {
      source: "operation_arbre",
      date: jourCivilStocke(op.date) ?? "",
      parcelleId: null as string | null,
      parcelleActuelleId: (op.lotArbres ?? op.arbre)?.parcelleGeoId ?? null,
      plancheId: null as string | null,
      parcelle: cible.parcelle,
      espece: cible.espece,
      variete: cible.variete,
      // Quantité absolue (kg, L) : pas de surface saisie sur une opération.
      surfaceHa: null as number | null,
      surfaceSemeeHa: null as number | null,
      cible: null as string | null,
      methode: classification,
      produit: op.produit ?? null,
      amm: null as string | null,
      substance: null as string | null,
      classification,
      autoriseAB: null as boolean | null,
      dose: op.quantite != null ? `${formatNombrePdf(op.quantite, 6)} ${op.unite ?? ""}`.trim() : null,
      doseValeur: op.quantite ?? null,
      doseUnite: op.unite ?? null,
      volumeBouillie: null as number | null,
      volumeBouillieTotal: null as number | null,
      // Contre-revue B11 : DAR de l'étiquette saisi sur l'opération (migration 20261113210000).
      dar: op.dar ?? null,
      temperatureC: op.temperatureC ?? null,
      ventKmh: op.ventKmh ?? null,
      hygrometriePct: op.hygrometriePct ?? null,
      pluie24h: null as boolean | null,
      pluie24hMm: null as number | null,
      epiPortes: [] as string[],
      zntRespectee: null as boolean | null,
      zntDistanceM: null as number | null,
      operateur: applicateurPhyto(op),
      certiphytoNum: null as string | null,
      certiphytoValidite: null as string | null,
      justification: op.description ?? null,
      ...mentionsAnnexeI(contextesOperation[index], {}),
      ...mentionsSemences({}),
    }
  })

  const lignes = [...lignesIntervention, ...lignesObservation, ...lignesOperation]
    .filter((l) => !parcelleId || l.plancheId === parcelleId || traitementSurParcelle(l, parcelleId, parcelles))
    .filter((l) => !especeId || traitementSurEspece({ espece: l.espece, cultureFigee: l.contexteFige ? l.cultureRegistre : null }, especeId))
    .filter((l) => !methodeFilter || traitementParMethode(l.methode, methodeFilter))
    .filter((l) => !produitFilter || contientTexte(l.produit, produitFilter))
    .sort((a, b) => a.date.localeCompare(b.date))

  // Rectifications et suppressions (arrêté du 24 décembre 2025, art. 3 :
  // l'original reste retrouvable). Revue Codex CR-PHY-02 : une rectification
  // figure dans l'export de la période où elle a été faite ET dans celui de
  // la date d'utilisation du traitement d'origine. Un traitement 2025 supprimé
  // en 2026 disparaissait sinon de l'export 2025. Volume faible par compte :
  // filtrage sur la date d'origine (stockée en JSON) côté serveur.
  const historique = await prisma.registrePhytoHistorique.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    select: { createdAt: true, source: true, sourceId: true, action: true, avant: true, motif: true, auteurId: true },
  })
  const dansPeriode = (d: Date | null) => d != null && d >= from && d <= to
  const rectificationsBrutes = historique.filter(
    (r) => dansPeriode(r.createdAt) || dansPeriode(dateUtilisationOriginale(r.avant)),
  )
  const auteurIds = [...new Set(rectificationsBrutes.map((r) => r.auteurId).filter((x): x is string => !!x))]
  const auteurs = auteurIds.length
    ? await prisma.user.findMany({ where: { id: { in: auteurIds } }, select: { id: true, name: true, email: true } })
    : []
  const nomAuteur = new Map(auteurs.map((a) => [a.id, a.name || a.email]))
  const rectifications: Rectification[] = rectificationsBrutes.map((r) => ({
    ...r,
    auteur: r.auteurId ? nomAuteur.get(r.auteurId) ?? "compte supprimé" : null,
  }))

  // Un registre filtré le dit : remis tel quel, il passerait pour complet.
  const filtres = [
    parcelleId ? `parcelle ${parcelles.find((p) => p.id === parcelleId)?.nom ?? plancheById.get(parcelleId)?.nom ?? parcelleId}` : null,
    especeId?.trim() ? `espèce ${especeId.trim()}` : null,
    methodeFilter ? `méthode ${labelMethode(methodeFilter)}` : null,
    produitFilter?.trim() ? `produit « ${produitFilter.trim()} »` : null,
  ].filter(Boolean).join(", ") || null

  if (format === "csv") {
    return buildCsv(lignes, user, exploitation, from, to, rectifications, filtres)
  }
  return buildPdf(lignes, user, exploitation, from, to, request, rectifications, filtres)
}

type Rectification = {
  createdAt: Date
  source: string
  sourceId: number
  action: string
  avant: unknown
  motif: string | null
  auteur: string | null
}

/** Date d'utilisation du traitement d'origine, lue dans l'état conservé. */
function dateUtilisationOriginale(avant: unknown): Date | null {
  const brut = (avant as { date?: unknown } | null)?.date
  if (typeof brut !== "string") return null
  const d = new Date(brut)
  return Number.isNaN(d.getTime()) ? null : d
}

const NON_CONSERVE = "non conservé"

/**
 * État d'origine COMPLET d'une rectification, pour les trois sources
 * (revue Codex CR-PHY-02 : le résumé ne rendait que date, produit, AMM et
 * dose ; culture, localisation, conduite biologique, surface, stade et
 * horaires existaient dans l'état conservé sans être exportables). Une valeur
 * jamais enregistrée à l'époque est dite « non conservé », pas inventée.
 */
function etatOriginal(r: Pick<Rectification, "avant">) {
  const a = (r.avant ?? {}) as Record<string, unknown>
  const texte = (v: unknown) => (v == null || v === "" ? null : String(v))
  const nombre = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null)
  const date = dateUtilisationOriginale(a)
  const surfaceHa =
    typeof a.surfaceTraiteeHa === "number"
      ? a.surfaceTraiteeHa
      : typeof a.surfaceTraitee === "number"
        ? a.surfaceTraitee / 10000
        : null
  const bio = a.conduiteBio === true ? "Oui" : a.conduiteBio === false ? "Non" : NON_CONSERVE
  // Tableaux C et D : mêmes mentions que la ligne active, lues dans l'état
  // conservé par le helper partagé (revues QA108 et ADV109 : après une
  // suppression, type d'utilisation, substances, lot, quantité traitée,
  // densité et localisation ne sortaient plus nulle part).
  const semences = mentionsSemences({
    utilisationPhyto: texte(a.utilisationPhyto),
    substancesActives: texte(a.substancesActives),
    quantiteSemences: nombre(a.quantiteSemences),
    uniteQuantiteSemences: texte(a.uniteQuantiteSemences),
    densiteSemis: nombre(a.densiteSemis),
    uniteDensiteSemis: texte(a.uniteDensiteSemis),
    gpsLat: nombre(a.gpsLat),
    gpsLng: nombre(a.gpsLng),
    rpgIlot: texte(a.rpgIlot),
    rpgParcelle: texte(a.rpgParcelle),
    rpgCommuneInsee: texte(a.rpgCommuneInsee),
    localisationRegistre: texte(a.localisationRegistre),
  })
  const semis = semences.typeUtilisation === UTILISATION_SEMIS_TRAITE
  return {
    dateUtilisation: date ? dateFr(jourCivilStocke(date) ?? "") : NON_CONSERVE,
    horaires: [texte(a.heureDebut), texte(a.heureFin)].filter(Boolean).join("-") || null,
    produit: texte(a.produitPhyto ?? a.produit ?? a.description),
    amm: texte(a.numAMM),
    dose: typeof a.doseAppliquee === "number" ? a.doseAppliquee : typeof a.quantite === "number" ? a.quantite : null,
    unite: texte(a.uniteDose ?? a.unite),
    // Une surface semée (tableau D) n'est pas une surface traitée.
    surfaceHa: semis ? null : surfaceHa,
    surfaceSemeeHa: semis ? surfaceHa : null,
    culture: texte(a.cultureRegistre) ?? NON_CONSERVE,
    localisation: texte(a.localisationRegistre) ?? NON_CONSERVE,
    conduiteBio: bio,
    stadeBBCH: texte(a.stadeBBCH),
    // Annexe I, « le cas échéant » : SIRET du bénéficiaire d'une prestation,
    // conservé dans l'état d'avant (contre-revue ADV251).
    siretBeneficiaire: texte(a.siretBeneficiaire),
    // L'état conservé ne porte que les sources d'intervention ; « Traitement
    // de surface » pour toute ligne sans type d'utilisation semences.
    typeUtilisation: semences.typeUtilisation,
    typeUtilisationLibelle: semences.typeUtilisationLibelle,
    substancesActives: semences.substancesActives,
    numLot: texte(a.intrantNumLot),
    quantiteSemences: semences.quantiteSemences,
    uniteQuantiteSemences: semences.uniteQuantiteSemences,
    quantiteSemencesTexte: semences.quantiteSemencesTexte,
    localisationInstallation: semences.localisationInstallation,
    densiteSemis: semences.densiteSemis,
    uniteDensiteSemis: semences.uniteDensiteSemis,
    densiteSemisTexte: semences.densiteSemisTexte,
    rpgIlot: semences.rpgIlot,
    rpgParcelle: semences.rpgParcelle,
    rpgCommuneInsee: semences.rpgCommuneInsee,
    localisationRpg: semences.localisationRpg,
    localisationGpsSemis: semences.localisationGpsSemis,
  }
}

/** Ligne lisible de l'état d'origine (PDF). */
function texteEtatOriginal(r: Rectification): string {
  const e = etatOriginal(r)
  const semences = e.typeUtilisation !== "surface"
  return [
    semences ? e.typeUtilisationLibelle : null,
    `utilisé le ${e.dateUtilisation}${e.horaires ? ` (${e.horaires})` : ""}`,
    `${e.produit ?? "—"}${e.amm ? ` (AMM ${e.amm})` : ""}`,
    semences && e.substancesActives ? `substance(s) : ${e.substancesActives}` : null,
    e.dose != null ? `${formatNombrePdf(e.dose, 6)} ${e.unite ?? ""}`.trim() : null,
    e.surfaceHa != null ? `${formatNombrePdf(e.surfaceHa, 4)} ha` : null,
    e.surfaceSemeeHa != null ? `surface semée : ${formatNombrePdf(e.surfaceSemeeHa, 4)} ha` : null,
    e.quantiteSemencesTexte ? `quantité traitée : ${e.quantiteSemencesTexte}` : null,
    e.densiteSemisTexte ? `densité : ${e.densiteSemisTexte}` : null,
    semences && e.numLot ? `lot ${e.numLot}` : null,
    `culture : ${e.culture}`,
    `lieu : ${e.localisation}`,
    e.localisationInstallation ? `installation : GPS ${e.localisationInstallation}` : null,
    e.localisationRpg ? `RPG ${e.localisationRpg}` : null,
    e.localisationGpsSemis ? `surface semée : GPS ${e.localisationGpsSemis}` : null,
    `bio : ${e.conduiteBio}`,
    e.stadeBBCH ? `BBCH ${e.stadeBBCH}` : null,
    e.siretBeneficiaire ? `prestation pour SIRET ${e.siretBeneficiaire}` : null,
  ].filter(Boolean).join(" · ")
}

/** Mentions de l'annexe I de l'arrêté du 24 décembre 2025, communes aux trois sources. */
function mentionsAnnexeI(
  contexte: ContexteRegistre & { contexteFige?: boolean },
  m: {
    stadeBBCH?: string | null
    heureDebut?: string | null
    heureFin?: string | null
    rentreeAnticipee?: string | null
    siretBeneficiaire?: string | null
    numLot?: string | null
  },
) {
  return {
    cultureRegistre: contexte.cultureRegistre,
    contexteFige: contexte.contexteFige ?? false,
    localisation: contexte.localisationRegistre,
    conduiteBio: contexte.conduiteBio,
    stadeBBCH: m.stadeBBCH ?? null,
    heureDebut: m.heureDebut ?? null,
    heureFin: m.heureFin ?? null,
    rentreeAnticipee: m.rentreeAnticipee ?? null,
    siretBeneficiaire: m.siretBeneficiaire ?? null,
    numLot: m.numLot ?? null,
  }
}

/** « AAAA-MM-JJ » → « JJ/MM/AAAA » (annexe II de l'arrêté du 24 décembre 2025). */
function dateFr(jour: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(jour)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : jour
}

function ouiNon(v: unknown): string | null {
  return v === null || v === undefined ? null : v ? "Oui" : "Non"
}

type Exploitation = {
  raisonSociale: string
  territoire?: string | null
  siret: string | null
  identifiantLegal?: string | null
  adresseSiege: string
  codePostal: string
  ville: string
  certifBioOrganisme: string | null
} | null

// ─────────────────────────────────────────────────────────────────────────────
// CSV — UTF-8 avec BOM, séparateur `;` (Excel FR)
// ─────────────────────────────────────────────────────────────────────────────

type Ligne = Record<string, string | number | boolean | null>

// Cellules par `celluleCsv` : guillemets ET neutralisation des préfixes de
// formule (=, +, -, @) ; l'ancien échappement laissait « =HYPERLINK(…) »
// s'exécuter à l'ouverture du fichier dans un tableur.
// Virgule décimale : un tableur français lit « 1.5 » comme une date (1er mai).
const cellule = (v: unknown) => (typeof v === "number" ? celluleCsv(v).replace(".", ",") : celluleCsv(v))

function buildCsv(
  lignes: Array<Record<string, unknown>>,
  user: { name: string | null; email: string; certiphytoNum: string | null; certiphytoValidite: Date | null } | null,
  exploitation: Exploitation,
  from: Date,
  to: Date,
  rectifications: Rectification[],
  filtres: string | null,
): NextResponse {
  const siretDetenteur = exploitation?.siret ?? null
  const headers = [
    "Date",
    // Annexe II : tableau A (surface), C (semences ou plants) ou D (semis de semences traitées).
    "Type d'utilisation",
    "SIRET détenteur",
    "SIRET bénéficiaire (prestation)",
    "Horaire début",
    "Horaire fin",
    "Culture",
    "Localisation (GPS WGS84)",
    "Conduite biologique",
    "Stade BBCH",
    "N° lot",
    "Rentrée anticipée",
    // Colonnes de repérage relues des fiches ACTUELLES (elles servent aux
    // filtres) : la mention réglementaire du jour du traitement est dans
    // « Culture » et « Localisation », figées (CR-PHY-03).
    "Parcelle (fiche actuelle)",
    "Espèce (fiche actuelle)",
    "Variété (fiche actuelle)",
    "Surface traitée (ha)",
    "Cible",
    "Produit",
    "N° AMM",
    "Substance active",
    // Revue de conformité du 2026-11-12 (C7) : ni la classification ni le
    // statut AB ne valent autorisation ; à vérifier sur l'AMM du produit.
    "Classification (indicative)",
    "AB selon le référentiel (à vérifier sur l'AMM)",
    "Dose appliquée",
    "Dose (valeur)",
    "Unité de dose",
    "Volume bouillie (L/ha)",
    "Volume bouillie (L total)",
    "DAR (j)",
    "DAR indicatif (catalogue, à vérifier sur l'étiquette)",
    "Température (°C)",
    "Vent (km/h)",
    "Hygrométrie (%)",
    "Pluie ±24h",
    "Pluie (mm)",
    "EPI portés",
    "ZNT respectée",
    "ZNT distance (m)",
    "Opérateur",
    "N° Certiphyto",
    "Validité Certiphyto",
    "Justification / Action",
    // Tableau C : traitement de semences ou de plants.
    "Quantité de semences ou plants traitée (valeur)",
    "Quantité de semences ou plants traitée (unité)",
    "Localisation de l'installation de traitement (GPS WGS84)",
    // Tableau D : semis de semences traitées.
    "Surface semée (ha)",
    "Densité de semis (valeur)",
    "Densité de semis (unité)",
    "RPG : numéro d'îlot",
    "RPG : numéro de parcelle",
    "RPG : code commune Insee",
    "Localisation de la surface semée (GPS WGS84)",
  ]

  const rows: string[] = []
  rows.push(headers.join(";"))
  for (const l of lignes) {
    rows.push(
      [
        dateFr(String(l.date ?? "")),
        l.typeUtilisationLibelle,
        siretDetenteur,
        l.siretBeneficiaire,
        l.heureDebut,
        l.heureFin,
        l.cultureRegistre,
        l.localisation,
        ouiNon(l.conduiteBio),
        l.stadeBBCH,
        l.numLot,
        l.rentreeAnticipee,
        l.parcelle,
        l.espece,
        l.variete,
        l.surfaceHa,
        l.cible,
        l.produit,
        l.amm,
        l.substance,
        l.classification == null ? null : labelMethode(String(l.classification)),
        l.autoriseAB === null ? null : l.autoriseAB ? "Oui" : "Non",
        l.dose,
        l.doseValeur,
        l.doseUnite,
        l.volumeBouillie,
        l.volumeBouillieTotal,
        l.dar,
        l.dar == null ? null : ouiNon(l.darIndicatif === true),
        l.temperatureC,
        l.ventKmh,
        l.hygrometriePct,
        l.pluie24h === null || l.pluie24h === undefined ? null : l.pluie24h ? "Oui" : "Non",
        l.pluie24hMm,
        Array.isArray(l.epiPortes) ? (l.epiPortes as string[]).join("|") : null,
        l.zntRespectee === null || l.zntRespectee === undefined ? null : l.zntRespectee ? "Oui" : "Non",
        l.zntDistanceM,
        l.operateur,
        l.certiphytoNum,
        l.certiphytoValidite,
        l.justification,
        l.quantiteSemences,
        l.uniteQuantiteSemences,
        l.localisationInstallation,
        l.surfaceSemeeHa,
        l.densiteSemis,
        l.uniteDensiteSemis,
        l.rpgIlot,
        l.rpgParcelle,
        l.rpgCommuneInsee,
        l.localisationGpsSemis,
      ]
        .map(cellule)
        .join(";")
    )
  }
  if (rectifications.length > 0) {
    rows.push("")
    rows.push(
      [
        "Rectifications et suppressions (état d'origine conservé ; ces lignes ne sont pas des traitements en vigueur)",
      ].map(celluleCsv).join(";"),
    )
    rows.push(
      [
        "Rectifié le", "Action", "Auteur", "Motif", "Source",
        "Date d'utilisation d'origine", "Horaires", "Produit", "N° AMM", "Dose (valeur)", "Unité de dose",
        "Surface traitée (ha)", "Culture", "Localisation", "Conduite biologique", "Stade BBCH",
        // Tableaux C et D : mêmes mentions que les lignes en vigueur.
        "Type d'utilisation", "Substance active", "N° lot",
        "Quantité de semences ou plants traitée (valeur)", "Quantité de semences ou plants traitée (unité)",
        "Localisation de l'installation de traitement (GPS WGS84)",
        "Surface semée (ha)", "Densité de semis (valeur)", "Densité de semis (unité)",
        "RPG : numéro d'îlot", "RPG : numéro de parcelle", "RPG : code commune Insee",
        "Localisation de la surface semée (GPS WGS84)",
        "SIRET bénéficiaire (prestation)",
      ].map(celluleCsv).join(";"),
    )
    for (const r of rectifications) {
      const e = etatOriginal(r)
      rows.push(
        [
          dateFr(jourLocalISO(r.createdAt)),
          r.action,
          r.auteur,
          r.motif,
          `${LIBELLES_SOURCE[r.source as SourceRegistre] ?? r.source} n° ${r.sourceId}`,
          e.dateUtilisation, e.horaires, e.produit, e.amm, e.dose, e.unite,
          e.surfaceHa, e.culture, e.localisation, e.conduiteBio, e.stadeBBCH,
          e.typeUtilisationLibelle, e.substancesActives, e.numLot,
          e.quantiteSemences, e.uniteQuantiteSemences, e.localisationInstallation,
          e.surfaceSemeeHa, e.densiteSemis, e.uniteDensiteSemis,
          e.rpgIlot, e.rpgParcelle, e.rpgCommuneInsee, e.localisationGpsSemis,
          e.siretBeneficiaire,
        ]
          .map(cellule)
          .join(";"),
      )
    }
  }

  // En-tête en haut du CSV : exploitation + SIRET + agrément + période
  const emetteur = exploitation?.raisonSociale || user?.name || user?.email || ""
  const ident = exploitation ? identifiantLegalAffichage(exploitation) : null
  const siret = ident ? ` (${ident.label} ${ident.valeur})` : ""
  const agrement = exploitation?.certifBioOrganisme ? ` — Certification : ${exploitation.certifBioOrganisme}` : ""
  const periode = `${jourLocalISO(from)} → ${jourLocalISO(to)}`
  const header = [
    `Registre phytosanitaire — ${emetteur}${siret}${agrement}`,
    `Période : ${periode}`,
    ...(filtres ? [`Filtres : ${filtres}`] : []),
    ...(lignes.length === 0 ? [filtres ? "Aucun traitement ne correspond à ces filtres sur la période." : "Aucun traitement sur la période."] : []),
    MENTION_LEGALE,
    "",
  ].map(celluleCsv).join("\r\n")

  const bom = "﻿"
  const body = bom + header + "\r\n" + rows.join("\r\n") + "\r\n"
  const filename = `registre-phyto-${jourLocalISO(from)}_${jourLocalISO(to)}.csv`
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": dispositionTelechargement(filename),
      "X-Registre-Lignes": String(lignes.length),
    },
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// PDF — A4 paysage, tableau dense, mentions légales en pied de page
// ─────────────────────────────────────────────────────────────────────────────

async function buildPdf(
  lignes: Array<Record<string, unknown>>,
  user: { name: string | null; email: string; certiphytoNum: string | null; certiphytoValidite: Date | null } | null,
  exploitation: Exploitation,
  from: Date,
  to: Date,
  // L'URL appelante décide de l'affichage ou du téléchargement (2026-08-19).
  requete: NextRequest,
  rectifications: Rectification[],
  filtres: string | null,
): Promise<NextResponse> {
  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      layout: "landscape",
      margin: 30,
      // bufferPages permet d'utiliser switchToPage() après tout le rendu
      // pour redessiner les footers avec la pagination "Page X / Y".
      bufferPages: true,
      info: {
        Title: `Registre phyto ${jourLocalISO(from)}_${jourLocalISO(to)}`,
        Author: exploitation?.raisonSociale || user?.name || user?.email || "Gleba",
        Subject: "Registre d'utilisation des produits phytopharmaceutiques - Arrêté du 24 décembre 2025",
        Keywords: "registre,phytosanitaire,bio,traçabilité",
      },
    })
    const chunks: Buffer[] = []
    doc.on("data", (c) => chunks.push(c))
    doc.on("end", () => resolve(Buffer.concat(chunks)))
    doc.on("error", reject)

    // DEV3 #2 — Numérotation de pages : on incrémente à chaque addPage et
    // on dessine le footer en fin pour tracer "Page X / Y". pdfkit ne supporte
    // pas la pagination dynamique en un seul pass : on garde une stratégie
    // par accumulation puis post-traitement via switchToPage.
    let totalPages = 1

    const drawFooter = (pageNum: number) => {
      const pageBottom = doc.page.height - 38
      // Le pied s'écrit dans la marge basse. Avec la marge en place, PDFKit jugeait
      // chaque ligne hors page et ouvrait une page neuve : un registre d'une page
      // sortait en trois, le pied seul sur les deux dernières.
      const margeBasse = doc.page.margins.bottom
      doc.page.margins.bottom = 0
      doc
        .fontSize(7)
        .fillColor("#64748b")
        .font("Helvetica")
        .text(MENTION_LEGALE, 30, pageBottom, {
          width: doc.page.width - 60,
          align: "center",
        })
      doc.text(
        `Exporté le ${new Date().toLocaleDateString("fr-FR")} via Gleba — gleba.fr  ·  Page ${pageNum} / ${totalPages}`,
        30,
        pageBottom + 10,
        { width: doc.page.width - 60, align: "center" }
      )
      doc.page.margins.bottom = margeBasse
    }

    // ── EN-TÊTE ──
    // Bloc émetteur enrichi : raison sociale, SIRET, agrément Ecocert/BV
    const expName = exploitation?.raisonSociale || user?.name || user?.email || "Émetteur"
    doc.fontSize(15).fillColor("#0f172a").font("Helvetica-Bold")
      .text("Registre phytosanitaire", 30, 30)
    doc.fontSize(10).fillColor("#0f172a").font("Helvetica-Bold")
      .text(expName, 30, 52)
    doc.fontSize(8.5).fillColor("#334155").font("Helvetica")
    if (exploitation) {
      doc.text(
        `${exploitation.adresseSiege} — ${exploitation.codePostal} ${exploitation.ville}`,
        30,
        67
      )
      {
        const ident = identifiantLegalAffichage(exploitation)
        if (ident) doc.text(`${ident.label} ${ident.valeur}`, 30, 79)
      }
      if (exploitation.certifBioOrganisme) {
        doc.fillColor("#047857").font("Helvetica-Bold")
        doc.text(`Agrément AB : ${exploitation.certifBioOrganisme}`, 30, 91)
        doc.fillColor("#334155").font("Helvetica")
      }
    } else {
      doc.text(user?.email || "", 30, 67)
    }

    if (user?.certiphytoNum) {
      doc.text(
        `Certiphyto opérateur : ${user.certiphytoNum}${
          user.certiphytoValidite
            ? ` (valide jusqu'au ${user.certiphytoValidite.toLocaleDateString("fr-FR")})`
            : ""
        }`,
        30,
        exploitation?.certifBioOrganisme ? 104 : 91
      )
    }
    doc.text(
      // « → » n'existe pas dans la police standard du PDF (WinAnsi).
      `Période : du ${from.toLocaleDateString("fr-FR")} au ${to.toLocaleDateString("fr-FR")}`,
      doc.page.width - 250,
      52,
      { width: 220, align: "right" }
    )
    doc.text(`Lignes : ${lignes.length}`, doc.page.width - 250, 65, { width: 220, align: "right" })
    if (filtres) doc.text(`Filtres : ${filtres}`, doc.page.width - 250, 78, { width: 220, height: 30, ellipsis: true, align: "right" })

    // ── TABLEAU ──
    const tableTop = exploitation ? 130 : 110
    // Annexe I de l'arrêté du 24 décembre 2025 : culture, localisation,
    // conduite biologique et stade ajoutés ; total 782 pt (A4 paysage, marges 30).
    const cols: Array<{ key: string; label: string; w: number }> = [
      { key: "date", label: "Date (horaire)", w: 50 },
      { key: "culture", label: "Culture (stade)", w: 70 },
      { key: "localisation", label: "Localisation", w: 90 },
      { key: "bio", label: "Bio", w: 22 },
      { key: "surfaceHa", label: "Surf.(ha)", w: 35 },
      { key: "cible", label: "Cible", w: 50 },
      { key: "produit", label: "Produit (AMM)", w: 94 },
      { key: "classification", label: "Classif. (indic.)", w: 55 },
      { key: "dose", label: "Dose", w: 45 },
      { key: "volumeBouillie", label: "Bouillie (total)", w: 49 },
      { key: "dar", label: "DAR", w: 22 },
      { key: "meteo", label: "Météo (T°/V/H)", w: 60 },
      { key: "operateur", label: "Opérateur (Certiphyto)", w: 72 },
      { key: "justification", label: "Justification / rentrée", w: 68 },
    ]

    const drawHeader = (y: number): number => {
      doc.rect(30, y, doc.page.width - 60, 18).fillColor("#e2e8f0").fill()
      doc.fillColor("#1e293b").fontSize(7.5).font("Helvetica-Bold")
      let x = 30
      for (const c of cols) {
        doc.text(c.label, x + 2, y + 5, { width: c.w - 4 })
        x += c.w
      }
      return y + 18
    }

    let y = drawHeader(tableTop)
    doc.fontSize(7).font("Helvetica").fillColor("#1e293b")

    const formatRow = (l: Record<string, unknown>) => {
      const meteo = [l.temperatureC, l.ventKmh, l.hygrometriePct]
        .map((v, idx) => (v == null ? "—" : `${formatNombrePdf(Number(v), 1)}${idx === 0 ? "°C" : idx === 1 ? "km/h" : "%"}`))
        .join(" / ")
      // Annexe I, « le cas échéant » : SIRET du bénéficiaire d'une
      // prestation, à côté de l'opérateur qui l'a réalisée (il ne sortait
      // qu'au CSV : contre-revue ADV251).
      const operateurCol = [
        `${l.operateur ?? ""}${l.certiphytoNum ? ` (${l.certiphytoNum})` : ""}`,
        l.siretBeneficiaire ? `Prestation pour SIRET ${l.siretBeneficiaire}` : null,
      ].filter(Boolean).join(" · ")
      const especeVar = [l.espece, l.variete].filter(Boolean).join(" — ") || "—"
      const produitAmm = `${l.produit ?? "—"}${l.amm ? ` (AMM ${l.amm})` : ""}`
      const horaire = [l.heureDebut, l.heureFin].filter(Boolean).join("-")
      // Contexte figé : sa dénomination prime, y compris effacée (« à
      // compléter »), comme à l'écran et au CSV ; le nom relu des fiches
      // actuelles ne vaut que pour les lignes anciennes (contre-revue ADV34-2).
      const culture = l.contexteFige
        ? String(l.cultureRegistre ?? "—")
        : String(l.cultureRegistre ?? especeVar)
      // Semences et plants traités (tableaux C et D) : type d'utilisation,
      // quantité traitée ou densité de semis, lot et localisation propres.
      const semences = l.typeUtilisation !== "surface"
      const justification = [
        semences ? l.typeUtilisationLibelle : null,
        l.quantiteSemencesTexte ? `Quantité traitée : ${l.quantiteSemencesTexte}` : null,
        l.densiteSemisTexte ? `Densité : ${l.densiteSemisTexte}` : null,
        semences && l.substance ? `Substance(s) : ${l.substance}` : null,
        semences && l.numLot ? `Lot ${l.numLot}` : null,
        l.justification,
        l.rentreeAnticipee ? `Rentrée anticipée : ${l.rentreeAnticipee}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
      const localisation = [
        l.localisationInstallation ? `Installation : ${l.localisationInstallation}` : null,
        l.localisationRpg ? `RPG ${l.localisationRpg}` : null,
        // Tableau D : point représentatif retenu par le helper commun (GPS
        // saisi, sinon celui figé avec la planche). Sans cette cellule, un
        // semis localisé par ses seules coordonnées sortait « — » (revues
        // QA108 et ADV109).
        l.localisationGpsSemis ? `Surface semée : GPS ${l.localisationGpsSemis}` : null,
        // Le point retenu est déjà écrit : celui de la planche, figé dans le
        // texte du contexte, n'est pas répété (ni opposé à un point saisi).
        l.localisationGpsSemis && typeof l.localisation === "string"
          ? l.localisation.replace(/(?:\s*·\s*)?GPS -?\d+(?:\.\d+)?, -?\d+(?:\.\d+)? \(WGS84\)/, "").trim() || null
          : l.localisation ?? l.parcelle ?? null,
      ].filter(Boolean).join(" · ")
      return {
        date: `${dateFr(String(l.date ?? ""))}${horaire ? ` (${horaire})` : ""}`,
        culture: `${culture}${l.stadeBBCH ? ` (BBCH ${l.stadeBBCH})` : ""}`,
        localisation: localisation || "—",
        bio: ouiNon(l.conduiteBio) ?? "—",
        surfaceHa: l.surfaceHa != null ? formatNombrePdf(Number(l.surfaceHa), 4) : l.surfaceSemeeHa != null ? `${formatNombrePdf(Number(l.surfaceSemeeHa), 4)} (semée)` : "—",
        cible: String(l.cible ?? "—"),
        produit: produitAmm,
        substance: String(l.substance ?? "—"),
        classification: labelMethode(l.classification as string | null),
        dose: String(l.dose ?? "—"),
        // « 400 » seul ne disait ni l'unité ni s'il s'agissait du total.
        volumeBouillie: [
          l.volumeBouillie != null ? `${formatNombrePdf(Number(l.volumeBouillie), 3)} L/ha` : null,
          l.volumeBouillieTotal != null ? `(${formatNombrePdf(Number(l.volumeBouillieTotal), 3)} L)` : null,
        ].filter(Boolean).join(" ") || "—",
        dar: l.dar != null ? `${l.dar}${"darIndicatif" in l && l.darIndicatif ? " (indicatif)" : ""}` : "—",
        meteo,
        operateur: operateurCol,
        justification: justification || "—",
      }
    }

    for (const ligne of lignes) {
      const row = formatRow(ligne)
      // Hauteur dynamique : max sur les colonnes texte longues
      let rowHeight = 14
      for (const c of cols) {
        const txt = (row as Record<string, string>)[c.key] ?? ""
        const h = doc.heightOfString(txt, { width: c.w - 4 }) + 4
        if (h > rowHeight) rowHeight = h
      }
      // Page break (laisse de l'espace pour la zone signature en dernière page)
      if (y + rowHeight > doc.page.height - 55) {
        totalPages++
        doc.addPage({ size: "A4", layout: "landscape", margin: 30 })
        y = drawHeader(30)
        doc.fontSize(7).font("Helvetica").fillColor("#1e293b")
      }

      let x = 30
      for (const c of cols) {
        const txt = (row as Record<string, string>)[c.key] ?? ""
        doc.text(txt, x + 2, y + 2, { width: c.w - 4 })
        x += c.w
      }
      // Séparateur
      doc.moveTo(30, y + rowHeight).lineTo(doc.page.width - 30, y + rowHeight).strokeColor("#e2e8f0").lineWidth(0.3).stroke()
      y += rowHeight
    }

    if (lignes.length === 0) {
      doc.fontSize(10).fillColor("#64748b")
        .text(filtres ? "Aucun traitement ne correspond à ces filtres sur la période." : "Aucun traitement sur la période.", 30, y + 12)
    }

    // Rectifications et suppressions de la période : l'état d'avant reste
    // retrouvable (arrêté du 24 décembre 2025, art. 3).
    if (rectifications.length > 0) {
      if (y + 40 > doc.page.height - 55) {
        totalPages++
        doc.addPage({ size: "A4", layout: "landscape", margin: 30 })
        y = 30
      } else {
        y += 16
      }
      doc.fontSize(9).fillColor("#0f172a").font("Helvetica-Bold")
        .text("Rectifications et suppressions : état d'origine conservé (ne sont pas des traitements en vigueur)", 30, y)
      y += 14
      doc.fontSize(7).font("Helvetica").fillColor("#1e293b")
      for (const r of rectifications) {
        const texte =
          `${dateFr(jourLocalISO(r.createdAt))} · ${r.action}${r.auteur ? ` par ${r.auteur}` : ""} · ` +
          `${LIBELLES_SOURCE[r.source as SourceRegistre] ?? r.source} n° ${r.sourceId} · ` +
          `origine : ${texteEtatOriginal(r)}${r.motif ? ` · motif : ${r.motif}` : ""}`
        const h = doc.heightOfString(texte, { width: doc.page.width - 60 }) + 3
        if (y + h > doc.page.height - 55) {
          totalPages++
          doc.addPage({ size: "A4", layout: "landscape", margin: 30 })
          y = 30
          doc.fontSize(7).font("Helvetica").fillColor("#1e293b")
        }
        doc.text(texte, 30, y, { width: doc.page.width - 60 })
        y += h
      }
    }

    // DEV3 #2 — Zone signature en bas de la dernière page (pour signature
    // manuscrite après impression, lors d'un contrôle DRAAF / Agence Bio).
    let signatureY = Math.max(y + 20, doc.page.height - 110)
    if (signatureY + 60 >= doc.page.height - 30) {
      // Tableau fini trop bas : sans page de plus, le registre sortait sans place pour signer.
      totalPages++
      doc.addPage({ size: "A4", layout: "landscape", margin: 30 })
      signatureY = 30
    }
    doc.fontSize(8.5).fillColor("#1e293b").font("Helvetica-Bold")
      .text("Certification du registre", 30, signatureY)
    doc.fontSize(7.5).fillColor("#334155").font("Helvetica")
      .text(
        "Je soussigné(e), responsable de l'exploitation, certifie que les informations consignées ci-dessus sont exactes et conformes à la réglementation en vigueur.",
        30,
        signatureY + 14,
        { width: doc.page.width - 60 }
      )
    // Cadres signature
    doc.fontSize(7).fillColor("#64748b")
    doc.text("Fait à : ____________________________", 30, signatureY + 40)
    doc.text("Le : ____________________________", 30, signatureY + 52)
    doc.text("Signature et cachet :", doc.page.width - 250, signatureY + 40)
    doc.rect(doc.page.width - 250, signatureY + 50, 220, 40).strokeColor("#94a3b8").lineWidth(0.5).stroke()

    // DEV3 #2 — Pagination finale avec switchToPage : on (re-)dessine les
    // footers sur chaque page maintenant qu'on connaît `totalPages`.
    for (let p = 0; p < totalPages; p++) {
      doc.switchToPage(p)
      drawFooter(p + 1)
    }
    doc.end()
  })

  const filename = `registre-phyto-${jourLocalISO(from)}_${jourLocalISO(to)}.pdf`
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": dispositionDocument(requete, filename),
      "Cache-Control": "no-cache",
    },
  })
}


// Type util pour le tooling.
export type RegistrePhytoLigne = Ligne

/** Début du jour civil « AAAA-MM-JJ » (heure de l'exploitation) ; repli : date ISO lue telle quelle. */
function debutJourCivil(valeur: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(valeur)
}

/** Fin du jour civil « AAAA-MM-JJ » (23:59:59.999) ; repli : date ISO lue telle quelle. */
function finJourCivil(valeur: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999) : new Date(valeur)
}
