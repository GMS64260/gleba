import { filtreArbresVivants } from "@/lib/verger/arbres-vivants"
import { verifierSuiviIndividuel } from '@/lib/verger/suivi-individuel'
import { ErreurVerger } from '@/lib/verger/erreur'
import { lireMesures, MESURES_ARBRE } from '@/lib/verger/mesures'
import { lireRepere } from '@/lib/verger/repere'
import { avertissementPlace, lotDuRemplace } from '@/lib/verger/repere.server'
import { lireObtention } from '@/lib/verger/porte-greffe-situation'
/**
 * API Routes pour les Arbres et arbustes
 * GET /api/arbres - Liste des arbres
 * POST /api/arbres - Creer un arbre
 */

import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import prisma from "@/lib/prisma"
import { createDepenseFromAchatArbre } from "@/lib/auto-compta"
import { verrouillerStockCommercial } from "@/lib/stocks/verrou-commercial"
import { ErreurReglement } from "@/lib/comptabilite/monnaie"
import { invalidateKpi } from "@/lib/kpi/cache"
import { requireAuthApi } from "@/lib/auth-utils"
import { productifParDefaut } from "@/lib/tree-care-calendar"
import { genererCalendrierEntretien } from "@/lib/verger/creation-arbre"
import { zoneEffectiveUser } from "@/lib/terroir"
import { adequationEspece } from "@/lib/adequation-zone"
import { visibiliteReferentiel } from "@/lib/referentiel-communaute"
import { trouverParcelleGpsProche } from "@/lib/parcelle-gps-utils"
import { messageErreurCoordonnees } from "@/lib/geolocation"
import { normaliserLibelle } from "@/lib/libelle-libre"
import { TYPES_ESPECE_ARBRE, choisirEspeceArbre, parcelleParDefautArbre, resoudreEspeceArbre } from "@/lib/verger/espece-arbre"
import { chargerPeriodesRecolteVarietes } from "@/lib/verger/saison-recolte-arbre"
import { porteGreffeAccessible } from "@/lib/verger/porte-greffe-accessible"
import { chargerPorteGreffesArbres } from "@/lib/verger/porte-greffe-lecture"
import { normaliserDateApi } from "@/lib/validations/date-api"
import { estTypeArbre, messageTypeArbreInvalide } from "@/lib/verger/types-arbre"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

// Types d'arbres disponibles : src/lib/verger/types-arbre.ts (liste unique,
// QA 2026-10-19). L'ancienne copie locale ignorait forestier et liane.

// GET /api/arbres?parcelle=ID|all|none
export async function GET(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    // Filtre par parcelle (optionnel)
    const parcelle = request.nextUrl.searchParams.get('parcelle')
    const where: Record<string, unknown> = { userId: session!.user.id }
    if (parcelle && parcelle !== 'all') {
      if (parcelle === 'none') {
        where.parcelleGeoId = null
      } else {
        where.parcelleGeoId = parcelle
      }
    }

    // Filtres enrichis
    const type = request.nextUrl.searchParams.get('type')
    const zone = request.nextUrl.searchParams.get('zone')
    const etat = request.nextUrl.searchParams.get('etat')
    const productif = request.nextUrl.searchParams.get('productif')
    if (type && type !== 'all') where.type = type
    if (zone && zone !== 'all') {
      if (zone === 'none') where.zoneId = null
      else {
        const zoneId = parseInt(zone)
        if (isNaN(zoneId)) {
          return NextResponse.json({ error: "Paramètre zone invalide" }, { status: 400 })
        }
        where.zoneId = zoneId
      }
    }
    // L'inventaire complet reste accessible explicitement pour l'historique.
    if (!etat || etat === 'vivant') where.AND = [filtreArbresVivants(session!.user.id)]
    else if (etat !== 'all') where.etat = etat
    if (productif === 'true') where.productif = true
    if (productif === 'false') where.productif = false

    const arbres = await chargerPorteGreffesArbres(prisma, session!.user.id, await prisma.arbre.findMany({
      where,
      include: {
        zone: { select: { id: true, nom: true } },
        // Retour utilisateur 2026-07-27 — sans la parcelle dans la liste,
        // impossible de repérer les arbres orphelins à rattacher.
        parcelleGeo: { select: { id: true, nom: true } },
        _count: {
          select: {
            recoltesArbres: true,
            operationsArbres: true,
            observationsSante: true,
          },
        },
      },
      orderBy: { nom: "asc" },
    }))

    // Étalement adulte de l'espèce (repli du cercle pointillé quand
    // envergureAdulte n'est pas saisie sur l'arbre). Un arbre sans lien au
    // catalogue (« prunier ») se résout comme à la création, sans tenir compte
    // de la casse ni des accents.
    const clesEspeces = [
      ...new Set(
        arbres.flatMap((a) => [a.especeId, a.espece].filter((v): v is string => Boolean(v)))
      ),
    ]
    const etalements = clesEspeces.length
      ? await prisma.espece.findMany({
          where: {
            AND: [
              { OR: [{ id: { in: clesEspeces } }, { type: { in: [...TYPES_ESPECE_ARBRE] } }] },
              visibiliteReferentiel(session!.user.id),
            ],
            etalement: { not: null },
          },
          select: { id: true, nom: true, userId: true, type: true, etalement: true },
        })
      : []
    const etalementParEspece = new Map(etalements.map((e) => [e.id, e.etalement]))
    for (const nom of new Set(arbres.map((a) => a.espece))) {
      if (!nom || etalementParEspece.has(nom)) continue
      const { especeId } = choisirEspeceArbre(nom, etalements, session!.user.id)
      if (especeId) etalementParEspece.set(nom, etalementParEspece.get(especeId) ?? null)
    }

    // QA cmvkoxe5o (2026-10-23) — période de récolte de la variété, pour que
    // l'encart « hors saison » du formulaire de récolte applique la même règle
    // que la route (`alerteSaisonRecolteArbre`) au lieu du seul calendrier de
    // l'espèce. Une requête pour toute la liste.
    const periodesRecolte = await chargerPeriodesRecolteVarietes(prisma, session!.user.id, arbres)

    return NextResponse.json(
      arbres.map((a) => ({
        ...a,
        especeEtalement:
          (a.especeId ? etalementParEspece.get(a.especeId) : undefined) ??
          (a.espece ? etalementParEspece.get(a.espece) : undefined) ??
          null,
        periodeRecolteVariete: periodesRecolte.get(a) ?? null,
      }))
    )
  } catch (err) {
    console.error("GET /api/arbres error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la récupération des arbres" },
      { status: 500 }
    )
  }
}

// POST /api/arbres
export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()

    // Validation basique
    if (!body.nom?.trim()) {
      return NextResponse.json(
        { error: "Le nom est requis" },
        { status: 400 }
      )
    }

    if (!body.type) {
      return NextResponse.json(
        { error: "Le type est requis" },
        { status: 400 }
      )
    }
    // La route porte la liste des types (QA 2026-10-19) : un type hors liste
    // créait un arbre absent de tous les onglets et de tous les filtres.
    if (!estTypeArbre(body.type)) {
      return NextResponse.json({ error: messageTypeArbreInvalide(body.type) }, { status: 400 })
    }

    // Bug #2 — Date plantation requise (audit Marc 2026-05-14).
    if (!body.datePlantation) {
      return NextResponse.json(
        { error: "La date de plantation est requise" },
        { status: 400 }
      )
    }

    const dateAchat = normaliserDateApi(body.dateAchat)
    const datePlantation = normaliserDateApi(body.datePlantation)
    const dateGreffe = normaliserDateApi(body.dateGreffe)
    if (!dateAchat.ok || !datePlantation.ok || !dateGreffe.ok) {
      return NextResponse.json(
        { error: "Date invalide : saisissez une année sur quatre chiffres (par exemple 2020)." },
        { status: 400 }
      )
    }

    // Friction du 2026-08-12 (compte inscrit le jour même) : l'espèce était
    // facultative, et un arbre sans espèce est un arbre sans rien — le
    // calendrier d'entretien n'est généré que `if (arbre.espece)`, l'adéquation
    // au climat n'est pas contrôlée, et l'âge d'entrée en production n'est pas
    // connu (l'arbre ressortait « Productif » le jour de sa plantation).
    // Même motif que la date de plantation ci-dessus, et même exigence que le
    // lot agrégé, qui la réclame déjà (`validerLotArbres`).
    if (!body.espece || !String(body.espece).trim()) {
      return NextResponse.json(
        {
          error:
            "L’espèce est requise : elle conditionne le calendrier d’entretien, l’âge d’entrée en production et le contrôle d’adéquation au climat.",
        },
        { status: 400 }
      )
    }

    const gpsLat =
      body.gpsLat == null || body.gpsLat === "" ? null : Number(body.gpsLat)
    const gpsLng =
      body.gpsLng == null || body.gpsLng === "" ? null : Number(body.gpsLng)
    const mesures = lireMesures(body, MESURES_ARBRE)
    const repere = lireRepere(body)
    const obtention = lireObtention(body)
    // Même message circonstancié qu'au PUT : nommer le champ et la valeur plutôt
    // qu'un « invalides » que l'utilisateur ne peut pas relier à sa saisie.
    const erreurGps = messageErreurCoordonnees(gpsLat, gpsLng)
    if (erreurGps) {
      return NextResponse.json({ error: erreurGps }, { status: 400 })
    }

    // Isolation multi-tenant : la zone / parcelle référencée doit appartenir à l'utilisateur
    if (body.zoneId) {
      const zoneId = parseInt(body.zoneId)
      const zone = isNaN(zoneId)
        ? null
        : await prisma.zoneVerger.findFirst({
            where: { id: zoneId, userId: session!.user.id },
          })
      if (!zone) {
        return NextResponse.json({ error: "Zone non trouvée" }, { status: 404 })
      }
    }
    // Revue du 2026-10-23 : un porte-greffe visé par id doit être visible du
    // compte, sinon son nom fuitait par la liste et la fiche.
    if (body.porteGreffeId && !(await porteGreffeAccessible(session!.user.id, String(body.porteGreffeId)))) {
      return NextResponse.json({ error: "Porte-greffe introuvable", champ: "porteGreffeId" }, { status: 400 })
    }

    // Espèce rattachée au catalogue quand la saisie le désigne (casse, accents
    // et tirets près) ; repli explicite hors catalogue — voir espece-arbre.ts.
    const especeResolue = await resoudreEspeceArbre(prisma, session!.user.id, String(body.espece))

    let parcelleGeoId = body.parcelleGeoId || null
    let parcelleAttribueeAuto = false
    // « Aucune parcelle » choisie à l'écran n'est pas une parcelle oubliée.
    if (body.sansParcelle === true) {
      parcelleGeoId = null
    } else if (parcelleGeoId) {
      const parcelle = await prisma.parcelleGeo.findFirst({
        where: { id: parcelleGeoId, userId: session!.user.id },
      })
      if (!parcelle) {
        return NextResponse.json({ error: "Parcelle non trouvée" }, { status: 404 })
      }
    } else if (gpsLat != null && gpsLng != null) {
      const parcelles = await prisma.parcelleGeo.findMany({
        where: { userId: session!.user.id },
        select: { id: true, geometry: true },
      })
      parcelleGeoId = trouverParcelleGpsProche(parcelles, gpsLat, gpsLng)?.id ?? null
    } else {
      // Friction du 2026-10-05 : créé depuis la vue « toutes les parcelles » du
      // plan, chaque arbre naissait orphelin alors que le compte n'avait qu'une
      // parcelle. Sans ambiguïté possible, on rattache ; sinon on ne devine pas.
      const parcelles = await prisma.parcelleGeo.findMany({
        where: { userId: session!.user.id },
        select: { id: true, usage: true, couches: true },
      })
      parcelleGeoId = parcelleParDefautArbre(parcelles)
      parcelleAttribueeAuto = parcelleGeoId != null
    }
    const { arbre, calendrierGenere, placeOccupee } = await prisma.$transaction(async tx => {
      await verrouillerStockCommercial(tx, session!.user.id)
      // Une fiche ouverte pour un arbre déjà mort ne se compte pas : elle n'entre pas en conflit avec un lot.
      if (body.etat !== "mort") {
        await verifierSuiviIndividuel(tx, session!.user.id, parcelleGeoId, [String(body.espece).trim(), especeResolue.espece], await lotDuRemplace(tx, session!.user.id, { ...repere, parcelleGeoId }))
      }
      const arbre = await tx.arbre.create({
      data: {
        userId: session!.user.id,
        nom: body.nom.trim(),
        type: body.type,
        // Normaliser les libellés libres (2026-08-03) : deux arbres portaient
        // l'espèce « Cerisier » avec une espace finale, ce qui créait une
        // seconde ligne d'espèce dans le diagramme d'entretien et les
        // regroupements. Une espace invisible ne doit jamais fabriquer une
        // espèce distincte.
        espece: especeResolue.espece,
        especeId: especeResolue.especeId,
        variete: normaliserLibelle(body.variete),
        portGreffe: normaliserLibelle(body.portGreffe),
        fournisseur: normaliserLibelle(body.fournisseur),
        dateAchat: dateAchat.value ?? null,
        prixAchat: mesures.prixAchat ?? null,
        datePlantation: datePlantation.value ?? null,
        age: mesures.age ?? null,
        posX: body.posX ?? 0,
        posY: body.posY ?? 0,
        envergure: mesures.envergure ?? 2,
        envergureAdulte: mesures.envergureAdulte ?? null,
        hauteur: mesures.hauteur ?? null,
        etat: body.etat || null,
        pollinisateur: body.pollinisateur || null,
        couleur: body.couleur || null,
        notes: body.notes || null,
        // QA cmsnobba5 — un arbre planté le jour même sortait « Productif :
        // Oui » et gonflait le KPI fruitiers productifs : le défaut `true`
        // ignorait l'âge d'entrée en production, pourtant connu du
        // référentiel. Friction du 2026-08-12 : la dérivation retombait sur
        // `true` dès que l'espèce était hors barème. `productifParDefaut`
        // ajoute le plancher « moins d'un an ⇒ pas productif ».
        productif:
          body.productif !== undefined
            ? body.productif
            : productifParDefaut(especeResolue.espece, body.datePlantation),
        anneeProduction: mesures.anneeProduction ?? null,
        rendementMoyen: mesures.rendementMoyen ?? null,
        // Nouveaux champs verger enrichi
        formeTaille: body.formeTaille || null,
        vigueur: body.vigueur || null,
        distancePlantation: mesures.distancePlantation ?? null,
        distanceRang: mesures.distanceRang ?? null,
        orientationRang: body.orientationRang || null,
        dateGreffe: dateGreffe.value ?? null,
        typeGreffe: body.typeGreffe || null,
        heuresFroidRequis: mesures.heuresFroidRequis ?? null,
        floraison: body.floraison || null,
        groupePollinisation: body.groupePollinisation || null,
        autofertile: body.autofertile || false,
        periodeRecolte: body.periodeRecolte || null,
        conservation: body.conservation || null,
        zoneId: body.zoneId ? parseInt(body.zoneId) : null,
        parcelleGeoId,
        // PROMPT 10 — porte-greffe FK + circonférence + GPS
        porteGreffeId: body.porteGreffeId || null,
        modeObtention: obtention.modeObtention ?? null,
        situationPorteGreffe: obtention.situationPorteGreffe ?? null,
        rang: repere.rang ?? null,
        place: repere.place ?? null,
        circonferenceCm: mesures.circonferenceCm ?? null,
        gpsLat,
        gpsLng,
      },
      include: {
        zone: { select: { id: true, nom: true } },
        _count: {
          select: {
            recoltesArbres: true,
            operationsArbres: true,
            observationsSante: true,
          },
        },
      },
    })

    // Geste partagé avec l'outil `create_arbre` de l'assistant : voir
    // `src/lib/verger/creation-arbre.ts`.
      const calendrierGenere = await genererCalendrierEntretien(arbre, session!.user.id, tx)
      await createDepenseFromAchatArbre(session!.user.id, arbre, tx)
      return { arbre, calendrierGenere, placeOccupee: await avertissementPlace(tx, session!.user.id, arbre) }
    })
    invalidateKpi(session!.user.id)

    // Avertissement d'adéquation géographique (non bloquant) : ex. planter un
    // fruitier à besoin de froid en zone tropicale. Renvoyé pour affichage
    // (toast) — couvre le plan du jardin, le chat et les imports, qui passent
    // tous par cette route. Le catalogue officiel a id = nom (rattachement direct).
    let avertissementZone: string | null = null
    try {
    if (arbre.espece) {
      const espece = await prisma.espece.findFirst({
        where: { AND: [{ id: arbre.espece }, visibiliteReferentiel(session!.user.id)] },
        select: { zonesAdaptees: true, besoinFroid: true },
      })
      if (espece && (espece.zonesAdaptees || espece.besoinFroid)) {
        const userZone = await zoneEffectiveUser(prisma, session!.user.id)
        const { statut, raison } = adequationEspece({
          zonesAdaptees: espece.zonesAdaptees,
          besoinFroid: espece.besoinFroid,
          userZone,
        })
        if (statut === "peu_adaptee") avertissementZone = raison
      }
    }
    } catch (cause) {
      console.warn('Contrôle de zone indisponible après création d’un arbre', cause instanceof Error ? cause.message : 'Erreur')
      avertissementZone = 'L’arbre est enregistré ; le contrôle d’adéquation au climat est temporairement indisponible.'
    }

    return NextResponse.json(
      {
        ...arbre,
        calendrierGenere,
        avertissementZone,
        avertissementPlace: placeOccupee,
        especeHorsCatalogue: especeResolue.horsCatalogue,
        parcelleAttribueeAuto,
      },
      { status: 201 }
    )
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("POST /api/arbres error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la création de l'arbre" },
      { status: 500 }
    )
  }
}
