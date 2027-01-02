import { verifierSuiviIndividuel } from '@/lib/verger/suivi-individuel'
import { ErreurVerger } from '@/lib/verger/erreur'
import { lireMesures, MESURES_ARBRE } from '@/lib/verger/mesures'
import { lireRepere } from '@/lib/verger/repere'
import { autresALaPlace, avertissementPlace, lotDuRemplace } from '@/lib/verger/repere.server'
import { lireObtention } from '@/lib/verger/porte-greffe-situation'
import { normalizeReferentielKey } from '@/lib/normalize'
import { exigerPlantationAvantRecoltes, exigerRetraitCoherent } from '@/lib/verger/date-recolte-arbre'
import { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'
import { detacherVersementsAnnules, suiviReglementActif, verifierSuppressionSourceReglee } from '@/lib/comptabilite/suivi-reglement-source'
import { cleSourceReglement } from '@/lib/comptabilite/cle-reglement'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
/**
 * API Arbre individuel
 * GET - Detail d'un arbre
 * PUT - Mise a jour
 * DELETE - Suppression
 */

import { NextRequest, NextResponse } from "next/server"
import { porteGreffeAccessible } from "@/lib/verger/porte-greffe-accessible"
import { chargerPorteGreffesArbres } from "@/lib/verger/porte-greffe-lecture"
import prisma from "@/lib/prisma"
import { createDepenseFromAchatArbre } from "@/lib/auto-compta"
import { invalidateKpi } from "@/lib/kpi/cache"
import { requireAuthApi } from "@/lib/auth-utils"
import { doitInfererParcelle, trouverParcelleGpsProche } from "@/lib/parcelle-gps-utils"
import { messageErreurCoordonnees } from "@/lib/geolocation"
import { normaliserLibelle } from "@/lib/libelle-libre"
import { figerIdentiteDesRecoltes } from "@/lib/verger/identite-fruit.server"
import { resoudreEspeceArbre } from "@/lib/verger/espece-arbre"
import { contexteAConserver, noteArbreSupprime, preserverTracesPhytoArbre } from "@/lib/verger/preserver-traces-phyto"
import { normaliserDateApi } from "@/lib/validations/date-api"
import { estTypeArbre, messageTypeArbreInvalide } from "@/lib/verger/types-arbre"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

interface Params {
  params: Promise<{ id: string }>
}

type SourceAchat = {
  nom: string; prixAchat: number | null; fournisseur: string | null
  dateAchat: Date | null; datePlantation: Date | null; createdAt: Date
}
/**
 * Ce que la dépense d'achat recopie de l'arbre (`createDepenseFromAchatArbre`) :
 * la plantation ne compte que lorsqu'elle sert de date d'achat. Revue du
 * 2026-10-29 : la dépense était supprimée puis recréée à chaque modification,
 * même un simple relevé GPS.
 */
function empreinteAchat(a: SourceAchat) {
  const date = a.dateAchat ?? a.datePlantation ?? a.createdAt
  return JSON.stringify([a.prixAchat ?? 0, date ? new Date(date).getTime() : null, a.nom, a.fournisseur ?? null])
}

// GET /api/arbres/[id]
export async function GET(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const arbreId = parseInt(id, 10)
    if (isNaN(arbreId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }

    // Feedback Marc 2026-05-16 — V4 Bug 1 : on expose le _count des
    // dépendances supprimées en cascade (récoltes, opérations,
    // observations) pour que la fiche puisse alerter l'utilisateur
    // avant de cliquer sur Supprimer.
    const arbre = await prisma.arbre.findUnique({
      where: {
        id: arbreId,
        userId: session!.user.id,
      },
      include: {
        _count: {
          select: {
            recoltesArbres: true,
            operationsArbres: true,
            observationsSante: true,
          },
        },
        lotOrigine: { select: { id: true, nom: true } },
        materielOrigine: { select: { id: true, nom: true, nature: true } },
        ligneCampagne: { select: { campagne: { select: { id: true, nom: true } } } },
      },
    })

    if (!arbre) {
      return NextResponse.json({ error: "Arbre non trouvé" }, { status: 404 })
    }

    const [visible] = await chargerPorteGreffesArbres(prisma, session!.user.id, [arbre])
    return NextResponse.json({ ...visible, memePlace: await autresALaPlace(prisma, session!.user.id, arbre) })
  } catch (err) {
    console.error("GET /api/arbres/[id] error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la récupération de l'arbre" },
      { status: 500 }
    )
  }
}

// PUT /api/arbres/[id]
export async function PUT(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const arbreId = parseInt(id, 10)
    if (isNaN(arbreId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }

    // Verifier propriete
    const existing = await prisma.arbre.findUnique({
      where: {
        id: arbreId,
        userId: session!.user.id,
      },
    })

    if (!existing) {
      return NextResponse.json({ error: "Arbre non trouvé" }, { status: 404 })
    }

    const body = await request.json()
    // Le nom est obligatoire, comme à la création : la fiche permettait de le
    // retirer (équipe debug, D242). Absent du corps, il reste inchangé. Seul
    // un RETRAIT est refusé : un arbre déjà sans nom (import, ancienne fiche)
    // doit rester déplaçable sur le plan, qui renvoie le nom tel quel.
    const nomSaisi: string | undefined = body.nom === undefined ? undefined : typeof body.nom === "string" ? body.nom.trim() : ""
    if (nomSaisi !== undefined && nomSaisi === "" && (existing.nom ?? "").trim() !== "") {
      return NextResponse.json({ error: "Le nom de l'arbre est obligatoire.", champ: "nom" }, { status: 400 })
    }

    // Revue du 2026-10-23 : seul un CHANGEMENT de porte-greffe est contrôlé
    // (l'écran renvoie l'id en place) ; il doit être visible du compte.
    if (
      body.porteGreffeId &&
      body.porteGreffeId !== existing.porteGreffeId &&
      !(await porteGreffeAccessible(session!.user.id, String(body.porteGreffeId)))
    ) {
      return NextResponse.json({ error: "Porte-greffe introuvable", champ: "porteGreffeId" }, { status: 400 })
    }

    // Liste unique des types (QA 2026-10-19). Seul un CHANGEMENT de type est
    // contrôlé : une fiche historique au type hors liste reste modifiable.
    if (body.type !== undefined && body.type !== existing.type && !estTypeArbre(body.type)) {
      return NextResponse.json({ error: messageTypeArbreInvalide(body.type) }, { status: 400 })
    }

    const dateAchat = normaliserDateApi(body.dateAchat)
    const datePlantation = normaliserDateApi(body.datePlantation)
    const dateGreffe = normaliserDateApi(body.dateGreffe)
    const dateSuppression = normaliserDateApi(body.dateSuppression)
    if (!dateAchat.ok || !datePlantation.ok || !dateGreffe.ok || !dateSuppression.ok) {
      return NextResponse.json(
        { error: "Date invalide : saisissez une année sur quatre chiffres (par exemple 2020)." },
        { status: 400 }
      )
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
    if (body.parcelleGeoId) {
      const parcelle = await prisma.parcelleGeo.findFirst({
        where: { id: body.parcelleGeoId, userId: session!.user.id },
      })
      if (!parcelle) {
        return NextResponse.json({ error: "Parcelle non trouvée" }, { status: 404 })
      }
    }

    // Espèce rattachée au catalogue à chaque écriture du champ (cf.
    // espece-arbre.ts) : la sauvegarde du plan renvoie l'espèce de chaque
    // arbre, ce qui recale aussi les saisies historiques (« kiwi » → « Kiwi »).
    const saisieEspece =
      body.espece !== undefined && body.espece !== null ? String(body.espece).trim() : null
    const especeResolue = saisieEspece
      ? await resoudreEspeceArbre(prisma, session!.user.id, saisieEspece)
      : null
    const arbre = await prisma.$transaction(async tx => {
      await verrouillerStockCommercial(tx, session!.user.id)
      // Toute décision sur le couple parcelle / espèce part de l’état relu
      // sous le verrou partagé avec les lots agrégés et bulk-parcelle.
      const avant = await tx.arbre.findUnique({ where: { id: arbreId, userId: session!.user.id } })
      if (!avant) throw new ErreurVerger("Arbre non trouvé", 404)
      const mesures = lireMesures(body, MESURES_ARBRE, avant)
      const repere = lireRepere(body)
      const obtention = lireObtention(body)
      await exigerPlantationAvantRecoltes(tx, session!.user.id, [avant], datePlantation.value)
      // Sens inverse : un retrait daté avant une récolte, un travail ou une observation déjà enregistrés.
      await exigerRetraitCoherent(tx, session!.user.id, avant, dateSuppression.value)
      const gpsLat =
        body.gpsLat !== undefined
          ? body.gpsLat == null || body.gpsLat === ""
            ? null
            : Number(body.gpsLat)
          : avant.gpsLat
      const gpsLng =
        body.gpsLng !== undefined
          ? body.gpsLng == null || body.gpsLng === ""
            ? null
            : Number(body.gpsLng)
          : avant.gpsLng
      // Message circonstancié (2026-08-03) : deux fiches de production étaient
      // devenues insauvegardables parce que le formulaire renvoyait une longitude
      // héritée hors bornes (point décimal perdu à la saisie, avant l'ajout du
      // garde-fou). L'utilisateur recevait « coordonnées invalides » en modifiant
      // un tout autre champ, sans moyen de comprendre ni de corriger.
      const erreurGps = messageErreurCoordonnees(gpsLat, gpsLng)
      if (erreurGps) {
        throw new ErreurVerger(erreurGps, 400)
      }

      let parcelleGeoId =
        body.parcelleGeoId !== undefined ? (body.parcelleGeoId || null) : avant.parcelleGeoId

      // Rattachement GPS → parcelle : règle et justification dans
      // `doitInfererParcelle` (`src/lib/parcelle-gps-utils.ts`).
      if (
        doitInfererParcelle({
          parcelleChoisie: parcelleGeoId,
          parcelleExistante: avant.parcelleGeoId,
          coordonneesFournies: body.gpsLat !== undefined || body.gpsLng !== undefined,
          lat: gpsLat,
          lng: gpsLng,
          latExistante: avant.gpsLat,
          lngExistante: avant.gpsLng,
        }) &&
        gpsLat != null &&
        gpsLng != null
      ) {
        const parcelles = await tx.parcelleGeo.findMany({
          where: { userId: session!.user.id },
          select: { id: true, geometry: true },
        })
        parcelleGeoId = trouverParcelleGpsProche(parcelles, gpsLat, gpsLng)?.id ?? null
      }
      const espece =
        body.espece !== undefined ? (especeResolue?.espece ?? null) : avant.espece
      const rattachementChange =
        parcelleGeoId !== avant.parcelleGeoId ||
        normalizeReferentielKey(espece ?? "") !== normalizeReferentielKey(avant.espece ?? "")
      // Un arbre mort ne compte plus dans l'inventaire : rien à contrôler tant
      // qu'il le reste, tout à recontrôler quand il redevient vivant.
      const mortApres = (body.etat !== undefined ? body.etat : avant.etat) === "mort"
      const redevientVivant = avant.etat === "mort" && !mortApres
      if (!mortApres && (rattachementChange || redevientVivant) && espece) {
        // Replanté à côté du lot de son prédécesseur, il y revient comme à sa création.
        const lotVoisin = avant.lotOrigineId ?? await lotDuRemplace(tx, session!.user.id, { rang: avant.rang, place: avant.place, parcelleGeoId })
        await verifierSuiviIndividuel(tx, session!.user.id, parcelleGeoId, [espece], lotVoisin, rattachementChange ? undefined : avant.createdAt)
      }
      const arbre = await tx.arbre.update({
      where: { id: arbreId },
      data: {
        nom: nomSaisi,
        type: body.type,
        // Libellés libres normalisés à l'écriture (cf. `normaliserLibelle`) :
        // une espace de bordure créait une espèce en double dans les
        // regroupements. `undefined` reste `undefined` : un payload partiel ne
        // doit rien effacer.
        espece: body.espece !== undefined ? espece : undefined,
        variete: normaliserLibelle(body.variete),
        portGreffe: normaliserLibelle(body.portGreffe),
        // Bug #1 — Le PUT ignorait porte-greffe structuré + circonférence + GPS,
        // d'où le bug "fiche détail vide" alors que la création persistait bien.
        porteGreffeId: body.porteGreffeId !== undefined ? (body.porteGreffeId || null) : undefined,
        modeObtention: obtention.modeObtention,
        situationPorteGreffe: obtention.situationPorteGreffe,
        rang: repere.rang,
        place: repere.place,
        circonferenceCm: mesures.circonferenceCm,
        gpsLat: body.gpsLat !== undefined ? gpsLat : undefined,
        gpsLng: body.gpsLng !== undefined ? gpsLng : undefined,
        fournisseur: normaliserLibelle(body.fournisseur),
        dateAchat: dateAchat.value,
        prixAchat: mesures.prixAchat,
        datePlantation: datePlantation.value,
        age: mesures.age,
        posX: body.posX,
        posY: body.posY,
        // Colonne obligatoire : vidée, elle reprend la valeur par défaut affichée.
        envergure: mesures.envergure === null ? 2 : mesures.envergure,
        envergureAdulte: mesures.envergureAdulte,
        hauteur: mesures.hauteur,
        etat: body.etat,
        pollinisateur: body.pollinisateur,
        couleur: body.couleur,
        notes: body.notes,
        productif: body.productif !== undefined ? body.productif : undefined,
        anneeProduction: mesures.anneeProduction,
        rendementMoyen: mesures.rendementMoyen,
        especeId:
          body.espece !== undefined ? (especeResolue?.especeId ?? null) : body.especeId || undefined,
        // Champs verger enrichis
        formeTaille: body.formeTaille !== undefined ? (body.formeTaille || null) : undefined,
        vigueur: body.vigueur !== undefined ? (body.vigueur || null) : undefined,
        distancePlantation: mesures.distancePlantation,
        distanceRang: mesures.distanceRang,
        orientationRang: body.orientationRang !== undefined ? (body.orientationRang || null) : undefined,
        dateGreffe: dateGreffe.value,
        typeGreffe: body.typeGreffe !== undefined ? (body.typeGreffe || null) : undefined,
        heuresFroidRequis: mesures.heuresFroidRequis,
        floraison: body.floraison !== undefined ? (body.floraison || null) : undefined,
        groupePollinisation: body.groupePollinisation !== undefined ? (body.groupePollinisation || null) : undefined,
        autofertile: body.autofertile !== undefined ? body.autofertile : undefined,
        periodeRecolte: body.periodeRecolte !== undefined ? (body.periodeRecolte || null) : undefined,
        conservation: body.conservation !== undefined ? (body.conservation || null) : undefined,
        surfaceCanopee: mesures.surfaceCanopee,
        zoneId: body.zoneId !== undefined ? (body.zoneId ? parseInt(body.zoneId) : null) : undefined,
        parcelleGeoId:
          body.parcelleGeoId !== undefined || parcelleGeoId !== avant.parcelleGeoId
            ? parcelleGeoId
            : undefined,
        dateSuppression: dateSuppression.value,
        causeSuppression: body.causeSuppression !== undefined ? (body.causeSuppression || null) : undefined,
      },
      include: {
        zone: { select: { id: true, nom: true } },
        // Le GPS a pu rattacher l'arbre à une parcelle : l'écran montre la fiche écrite.
        parcelleGeo: { select: { id: true, nom: true } },
      },
    })

      // Espèce ou variété corrigée : les anciennes récoltes de l'arbre gardent ce que sa fiche disait.
      await figerIdentiteDesRecoltes(tx, session!.user.id, { arbreId }, avant, arbre)
      if (empreinteAchat(avant) !== empreinteAchat(arbre)) await createDepenseFromAchatArbre(session!.user.id, arbre, tx)
      // Seule une saisie qui touche au repère, à la parcelle ou à l'état fait relire la place.
      const placeEnJeu = [body.rang, body.place, body.parcelleGeoId, body.etat].some((v) => v !== undefined)
      return { ...arbre, avertissementPlace: placeEnJeu ? await avertissementPlace(tx, session!.user.id, arbre) : null }
    })
    invalidateKpi(session!.user.id)
    return NextResponse.json(arbre)
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("PUT /api/arbres/[id] error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour" },
      { status: 500 }
    )
  }
}

// DELETE /api/arbres/[id]
export async function DELETE(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const arbreId = parseInt(id, 10)
    if (isNaN(arbreId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }

    const reponse = await prisma.$transaction(async (tx) => {
      await verrouillerStockCommercial(tx, session!.user.id)
      await tx.$queryRaw`SELECT id FROM arbres WHERE id = ${arbreId} AND user_id = ${session!.user.id} FOR UPDATE`
      // Verifier propriete
      const existing = await tx.arbre.findUnique({
        where: {
          id: arbreId,
          userId: session!.user.id,
        },
      })

      if (!existing) {
        return NextResponse.json({ error: "Arbre non trouvé" }, { status: 404 })
      }

      // Seuls les BL et factures comptent ici ; pertes et usages internes
      // suivent leur lot (récoltes ci-dessous, bois conservé).
      if (await tx.mouvementStockCommercial.count({ where: { userId: session.user.id, nature: 'livraison', OR: [{ fruit: { arbreId } }, { bois: { arbreId } }] } })) return NextResponse.json({ error: 'Cet arbre possède des lots liés à des bons ou factures. Archivez-le depuis la liste du verger pour garder leur traçabilité.' }, { status: 409 })

      // Revue du 2026-10-29 : la dépense d'achat ne bloque que si des
      // versements actifs la règlent ; sinon elle disparaît avec l'arbre, dans
      // cette transaction (verrous des règlements déjà pris ci-dessus).
      const miroirAchat = await tx.depenseManuelle.findFirst({ where: { userId: session!.user.id, auto: true, sourceType: 'achat_arbre', sourceId: arbreId }, select: { id: true } })
      if (miroirAchat && await suiviReglementActif(tx, session!.user.id, cleSourceReglement('depense', 'achat_arbre', arbreId))) {
        return NextResponse.json({ error: 'L’achat de cet arbre a des versements enregistrés. Archivez-le depuis la liste du verger pour conserver cet achat et ses règlements.' }, { status: 409 })
      }
      // Récoltes et écritures doivent survivre à la disparition physique
      // de l'arbre : sa fiche ne se supprime plus lorsqu'elle porte cet historique.
      const recoltes = await tx.recolteArbre.findMany({
        where: { arbreId, userId: session!.user.id },
        select: { id: true, factureId: true },
      })
      if (recoltes.length) return NextResponse.json({ error: 'Cet arbre possède des récoltes. Archivez-le depuis la liste du verger pour préserver le stock, les ventes et leur traçabilité.' }, { status: 409 })
      // Une greffe et son résultat partaient avec la fiche (cascade), en laissant
      // la sortie de greffons sans lien : décocher le travail suffisait à lever
      // le refus des opérations réalisées (revue du 2026-12-31).
      if (await tx.greffe.count({ where: { arbreId, userId: session!.user.id } })) {
        return NextResponse.json({ error: 'Cet arbre porte des greffes. Archivez-le depuis la liste du verger pour garder leur résultat ; une greffe notée par erreur se supprime dans son onglet Greffes.' }, { status: 409 })
      }
      const operations = await tx.operationArbre.findMany({ where: { arbreId, userId: session!.user.id }, select: { id: true, fait: true, cout: true, abandonneeLe: true } })
      if (operations.some(o => o.fait || (o.cout ?? 0) > 0 || o.abandonneeLe)) return NextResponse.json({ error: 'Cet arbre possède un historique d’opérations ou de coûts. Archivez-le depuis la liste du verger pour préserver cet historique.' }, { status: 409 })
      for (const operation of operations) await verifierSuppressionSourceReglee(tx, session!.user.id, cleSourceReglement('depense', 'operation_arbre', operation.id))
      if (operations.length && await tx.depenseManuelle.findFirst({ where: { userId: session!.user.id, auto: true,
        sourceType: 'operation_arbre', sourceId: { in: operations.map(o => o.id) } }, select: { id: true } })) {
        return NextResponse.json({ error: 'Cet arbre possède des écritures historiques. Archivez-le depuis la liste du verger pour préserver la comptabilité.' }, { status: 409 })
      }

      // QA cmsjhogc8 — les productions de bois (arbreId onDelete:SetNull) sont du
      // stock réel : on ne les supprime pas (sinon perte d'inventaire), mais leur
      // rattachement à l'arbre allait être nullé, cassant la traçabilité (« Arbre
      // - »). On snapshote donc l'identité de l'arbre dans les notes du lot avant
      // la coupe du lien, pour conserver l'origine au registre.
      const boisAOrpheliner = await tx.productionBois.findMany({
        where: { arbreId, userId: session!.user.id },
        select: { id: true, notes: true },
      })
      const origineArbre = `Arbre d'origine : ${existing.nom}${existing.espece ? ` (${existing.espece})` : ""} — fiche supprimée le ${new Date().toLocaleDateString("fr-FR")}.`

      // QA cmsofhlzg — Intervention.arbreId est une colonne SANS FK : la
      // suppression de l'arbre laissait les traitements phyto « orphelins »
      // (le registre affichait « Arbre #587 »). Le registre phyto est une
      // traçabilité réglementaire : on ne supprime JAMAIS ces interventions.
      // Même approche que la traçabilité bois ci-dessus : on snapshote
      // l'identité de l'arbre dans les notes, puis on détache le lien.
      const interventionsADetacher = await tx.intervention.findMany({
        where: { arbreId, userId: session!.user.id },
        select: {
          id: true, notes: true, type: true, date: true, cultureId: true, plancheId: true, parcelleId: true,
          cultureRegistre: true, localisationRegistre: true, conduiteBio: true,
          // Marqueur et provenances : un contexte vidé reste figé (ADV158-1).
          contexteFige: true, origineCultureRegistre: true, origineConduiteBio: true,
        },
      })
      const snapshotArbre = noteArbreSupprime({
        id: arbreId,
        nom: existing.nom,
        espece: existing.espece,
      })

      let tracesPhyto = { observations: 0, operations: 0 }
      // Conserver la traçabilité de l'arbre sur les lots de bois avant que la
      // suppression ne mette arbreId à NULL (onDelete: SetNull).
      for (const bois of boisAOrpheliner) {
        await tx.productionBois.update({
          where: { id: bois.id },
          data: { notes: bois.notes ? `${bois.notes}\n${origineArbre}` : origineArbre },
        })
      }
      // QA cmsofhlzg — détacher les interventions (registre phyto) en
      // conservant l'identité de l'arbre dans les notes.
      for (const intervention of interventionsADetacher) {
        // CR-PHY-01 : un traitement détaché garde son contexte du registre,
        // relu tant que l'arbre existe s'il n'avait jamais été figé.
        const contexte = intervention.type === 'traitement_phyto'
          ? await contexteAConserver(tx, session!.user.id, { ...intervention, source: 'intervention' }, {
              cultureId: intervention.cultureId,
              plancheId: intervention.plancheId,
              arbreId,
              parcelleId: intervention.parcelleId,
            })
          : null
        await tx.intervention.update({
          where: { id: intervention.id },
          data: {
            version: { increment: 1 },
            arbreId: null,
            notes: intervention.notes ? `${snapshotArbre}\n${intervention.notes}` : snapshotArbre,
            ...(contexte ?? {}),
          },
        })
      }
      // QA cmswxinhf — les traitements saisis via Verger > Santé & Phyto
      // (`ObservationSante`) et via Verger > Opérations (`OperationArbre`)
      // portent un `arbre_id` obligatoire en cascade : ils disparaissaient du
      // registre phytosanitaire avec l'arbre, alors que ce registre est une
      // obligation de conservation. On les matérialise en interventions
      // détachées avant la suppression.
      tracesPhyto = await preserverTracesPhytoArbre(tx, session!.user.id, {
        id: arbreId,
        nom: existing.nom,
        espece: existing.espece,
      })
      if (miroirAchat) await detacherVersementsAnnules(tx, session!.user.id, cleSourceReglement('depense', 'achat_arbre', arbreId))
      if (miroirAchat) await tx.depenseManuelle.deleteMany({ where: { userId: session!.user.id, auto: true, sourceType: 'achat_arbre', sourceId: arbreId } })
      // La suppression de l'arbre cascade sur les récoltes (onDelete: Cascade)
      await tx.arbre.delete({ where: { id: arbreId } })

      return NextResponse.json({ success: true, tracesPhytoConservees: tracesPhyto })
    })
    // Sa dépense d'achat est partie avec lui (FB-ZGMRAN).
    if (reponse.ok) invalidateKpi(session!.user.id)
    return reponse
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error("DELETE /api/arbres/[id] error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la suppression" },
      { status: 500 }
    )
  }
}
