/**
 * DEV3 #7 - Audit Marc 2026-05-14
 * GET /api/phyto/cuivre
 *
 * Retourne le compteur cuivre indicatif par parcelle pour l'utilisateur :
 *   - cumul kg Cu métal de l'année courante (repère 4 kg/ha/an, plafond
 *     seulement quand l'AMM le fixe)
 *   - cumul kg Cu métal sur 7 années glissantes (repère 28 kg/ha/7 ans)
 *   - statut ok / estime / warn / alert / indetermine / inconnu, cumul
 *     partiel et hypothèses de calcul : `src/lib/phyto/cuivre.ts`
 */

import { contexteEstFige } from "@/lib/tracabilite/contexte-registre"
import { parcelleDuTraitement } from "@/lib/tracabilite/filtres-registre"
import { NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { cumuleParParcelle, isProduitCuivre, type TraitementCuivreInput } from "@/lib/phyto/cuivre"

export async function GET() {
  const { error, session } = await requireAuthApi()
  if (error) return error

  const userId = session!.user.id
  const asOf = new Date()
  const dateMin7ans = new Date(asOf)
  dateMin7ans.setFullYear(dateMin7ans.getFullYear() - 7)

  const [parcelles, interventions, observations, operationsArbres] = await Promise.all([
    prisma.parcelleGeo.findMany({
      where: { userId },
      select: { id: true, nom: true, surface: true },
    }),
    // QA Hélène 2026-05-15 — Bug #2 : on retire le filtre
    // `parcelleId: not null`. Une intervention "Bouillie bordelaise"
    // saisie sans rattachement parcellaire était silencieusement
    // ignorée → compteur cuivre annonçait "Conformité maximale" alors
    // qu'un traitement cuivré existait en base. On capte désormais
    // toute intervention de type traitement_phyto et on dérive la
    // parcelle via l'arbre (arbre_id → parcelle_geo_id) en fallback.
    prisma.intervention.findMany({
      where: {
        userId,
        type: "traitement_phyto",
        // Un traitement planifié n'a pas été appliqué (revue du 2026-11-04).
        fait: true,
        date: { gte: dateMin7ans },
      },
      include: { produitPhytoRef: true },
    }),
    // Observations Santé & Phyto qui contiennent les champs réglementaires.
    // Feedback Marc 2026-05-16 — V2 Bug 4 : on retire le filtre
    // `parcelleId: not null`. Quand un traitement Bouillie bordelaise
    // est saisi sur un arbre seul (sans parcelle explicite), il était
    // exclu du compteur cuivre Bio → l'agricultrice voyait "Aucun
    // traitement cuivré, conformité maximale" alors que la ligne
    // existait dans le registre.
    prisma.observationSante.findMany({
      where: {
        userId,
        date: { gte: dateMin7ans },
      },
      include: { lotArbres: { select: { parcelleGeoId: true } } },
    }),
    // QA cmsogea5w — les traitements saisis via Verger > Opérations
    // (operations_arbres) figuraient au registre phyto mais restaient
    // invisibles du compteur cuivre : la « Bouillie bordelaise 3 kg » d'un
    // arbre, seul traitement cuivré réellement dosé, n'était pas comptée.
    prisma.operationArbre.findMany({
      where: {
        userId,
        type: "traitement",
        fait: true,
        date: { gte: dateMin7ans },
      },
      select: {
        id: true,
        date: true,
        arbreId: true,
        // Un lot d'arbres porte lui-même sa parcelle.
        lotArbres: { select: { parcelleGeoId: true } },
        cultureRegistre: true,
        localisationRegistre: true,
        conduiteBio: true,
        produit: true,
        description: true,
        quantite: true,
        unite: true,
      },
    }),
  ])

  // Pré-charger arbres pour dériver parcelle d'une observation rattachée
  // à un arbre seul (idem que pour les interventions).
  const obsArbreIds = observations
    .map((o) => o.arbreId)
    .filter((id): id is number => id != null)
  const obsArbresMap = new Map<number, string | null>()
  if (obsArbreIds.length > 0) {
    const rows = await prisma.arbre.findMany({
      where: { id: { in: obsArbreIds }, userId },
      select: { id: true, parcelleGeoId: true },
    })
    for (const a of rows) obsArbresMap.set(a.id, a.parcelleGeoId)
  }

  const parcelleSurfaces = new Map<string, number>()
  const parcelleNoms = new Map<string, string>()
  for (const p of parcelles) {
    if (p.surface != null) parcelleSurfaces.set(p.id, p.surface)
    parcelleNoms.set(p.id, p.nom)
  }

  // QA Hélène 2026-05-15 — Bug #2 : pré-charger la table arbres pour
  // dériver parcelle_geo_id quand l'intervention est rattachée à un
  // arbre mais pas directement à une parcelle.
  // QA cmsogea5w — même dérivation pour les opérations d'arbres.
  const arbreIds = [
    ...interventions.map((i) => i.arbreId),
    ...operationsArbres.map((op) => op.arbreId),
  ].filter((id): id is number => id != null)
  const arbresMap = new Map<number, string | null>()
  if (arbreIds.length > 0) {
    const arbres = await prisma.arbre.findMany({
      where: { id: { in: arbreIds }, userId },
      select: { id: true, parcelleGeoId: true },
    })
    for (const a of arbres) arbresMap.set(a.id, a.parcelleGeoId)
  }

  // Revue du 2026-11-04 — un traitement saisi sur une planche ou une culture
  // n'écrit pas `parcelleId` : il tombait « sans rattachement », surface
  // nulle, donc 0 kg/ha et « OK ». La parcelle se lit sur la planche (par id,
  // ou par l'ancien nom que portent des saisies historiques).
  const cultureIds = [...new Set(interventions.map((i) => i.cultureId).filter((id): id is number => id != null))]
  const [planchesCompte, culturesTraitees] = await Promise.all([
    prisma.planche.findMany({ where: { userId }, select: { id: true, nom: true, parcelleGeoId: true } }),
    cultureIds.length > 0
      ? prisma.culture.findMany({ where: { id: { in: cultureIds }, userId }, select: { id: true, plancheId: true } })
      : Promise.resolve([] as { id: number; plancheId: string | null }[]),
  ])
  const parcelleParPlanche = new Map<string, string | null>()
  for (const p of planchesCompte) {
    parcelleParPlanche.set(p.id, p.parcelleGeoId)
    if (!parcelleParPlanche.has(p.nom)) parcelleParPlanche.set(p.nom, p.parcelleGeoId)
  }
  const plancheParCulture = new Map(culturesTraitees.map((c) => [c.id, c.plancheId]))
  const parcelleViaPlanche = (i: { cultureId: number | null; plancheId: string | null }): string | null => {
    const planche = i.plancheId ?? (i.cultureId != null ? plancheParCulture.get(i.cultureId) ?? null : null)
    return planche ? parcelleParPlanche.get(planche) ?? null : null
  }

  const traitements: TraitementCuivreInput[] = []
  // Le registre garde le lieu du jour du traitement : le cumul suit le sol, pas l'arbre déplacé.
  const lieuDuJour = (
    ligne: { cultureRegistre: string | null; localisationRegistre: string | null; conduiteBio: boolean | null },
    choisie: string | null | undefined,
    actuelle: string | null | undefined,
  ) => parcelleDuTraitement(
    { parcelleId: choisie, localisation: ligne.localisationRegistre, contexteFige: contexteEstFige(ligne), parcelleActuelleId: actuelle }, parcelles,
  ) ?? "__sans_parcelle__"

  for (const i of interventions) {
    const parcelleIdFromArbre = i.arbreId ? arbresMap.get(i.arbreId) ?? null : null
    const parcelleId = lieuDuJour(i, i.parcelleId, parcelleIdFromArbre ?? parcelleViaPlanche(i))
    traitements.push({
      date: i.date,
      parcelleId,
      // surfaceTraitee est saisie en m² (cf. libellé du formulaire) ; on la
      // convertit en hectares. Auparavant elle était prise telle quelle comme
      // des ha → cumul cuivre ×10 000 et fausse alerte "dépassement" (audit #38).
      surfaceHa:
        i.surfaceTraiteeHa ??
        (i.surfaceTraitee != null ? i.surfaceTraitee / 10000 : null),
      doseAppliquee: i.doseAppliquee,
      uniteDose: i.uniteDose,
      volumeBouillieLHa: i.volumeBouillieLHa,
      produit: i.produitPhytoRef
        ? {
            contientCuivre: i.produitPhytoRef.contientCuivre,
            classification: i.produitPhytoRef.classification,
            nomCommercial: i.produitPhytoRef.nomCommercial,
            substanceActive: i.produitPhytoRef.substanceActive,
            cuivreMetalPct: i.produitPhytoRef.cuivreMetalPct,
            cuivreMetalGParUnite: i.produitPhytoRef.cuivreMetalGParUnite,
          }
        : {
            nomCommercial: i.produitPhyto,
            substanceActive: null,
          },
    })
  }

  for (const o of observations) {
    // Bug #cmp8dlpii (2026-05-16) : fallback nomCommercial sur `traitement`
    // (texte libre) si `produit` est vide. Indispensable pour les saisies
    // historiques qui mettaient "Bouillie bordelaise…" en commentaire sans
    // renseigner le produit.
    // Feedback Marc 2026-05-16 — V2 Bug 4 : dérivation parcelle via arbre
    // pour ne plus exclure les saisies sur arbre seul (sans parcelle).
    const parcelleViaArbre = o.arbreId ? obsArbresMap.get(o.arbreId) ?? null : null
    traitements.push({
      date: o.date,
      parcelleId: lieuDuJour(o, o.parcelleId, o.lotArbres?.parcelleGeoId ?? parcelleViaArbre),
      surfaceHa: o.surfaceTraiteeHa,
      doseAppliquee: o.doseAppliquee,
      uniteDose: o.uniteDose,
      volumeBouillieLHa: o.volumeBouillieLHa,
      produit: {
        nomCommercial: o.produit ?? o.traitement,
        classification: o.methodeTraitement === "chimique_cuivre" ? "Chimique cuivré" : null,
      },
    })
  }

  // QA cmsogea5w — Opérations d'arbres de type traitement : on ne garde que
  // celles dont le produit matche la détection cuivre (isProduitCuivre). La
  // quantité y est ABSOLUE (« 3 kg » sur l'arbre, pas une dose/ha) : l'unité
  // kg/L/g est gérée telle quelle par quantiteProduitTotalKg, sans surface.
  for (const op of operationsArbres) {
    const produit = { nomCommercial: op.produit ?? op.description }
    if (!isProduitCuivre(produit)) continue
    traitements.push({
      date: op.date,
      parcelleId: lieuDuJour(op, null, op.lotArbres?.parcelleGeoId ?? (op.arbreId != null ? arbresMap.get(op.arbreId) : null)),
      surfaceHa: null,
      doseAppliquee: op.quantite,
      uniteDose: op.unite,
      volumeBouillieLHa: null,
      produit,
    })
  }
  // Bucket "Sans parcelle" : libellé explicite pour l'UI
  parcelleNoms.set("__sans_parcelle__", "Sans rattachement parcellaire")

  const cumuls = cumuleParParcelle(traitements, parcelleSurfaces, asOf)
  const enriched = cumuls.map((c) => ({
    ...c,
    parcelleNom: parcelleNoms.get(c.parcelleId) ?? c.parcelleId,
  }))

  return NextResponse.json({
    asOf: asOf.toISOString(),
    plafondAnnuel: 4,
    plafond7ans: 28,
    parcelles: enriched,
  })
}
