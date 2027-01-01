import { corpsRefusStockPromis } from "@/lib/boutique/stock-promis"
import { ErreurCommerciale } from '@/lib/commercial/regles'
import { documentQuiPorte, messageLotDeDocument } from '@/lib/commercial/lot-de-document'
import { calculerStatutBioOrigine, chargerSourceRecolte, effectifConcerneDuJour, effectifDuLotAu, exigerStatutBioSaisi, prixFruitApi, dateRecolteApi, statutBioApresModification, type SourceRecolte } from "@/lib/verger/creation-recolte"
import { cleCible, lireRefCible, refCible, SELECT_LOT_CIBLE, type RefCible } from "@/lib/verger/cible"
import { avertissementsDarFruit } from "@/lib/verger/dar"
import { modifierVenteVerger } from "@/lib/verger/vente"
import { corpsRefusDar } from '@/lib/phyto/refus-dar'
import { ErreurVerger } from "@/lib/verger/erreur"
import { exigerLotEnPlace } from "@/lib/verger/lot-clos"
import { TransformesAReclasser, exigerPeremptionApresFabrications, reclasserTransformes } from "@/lib/verger/statut-transformes"
import { refusPeremptionAvantRecolte } from '@/lib/recolte/date-coherente'
import { refusRecolteApresRetrait, refusRecolteArbreFuture, refusRecolteAvantPlantation } from '@/lib/verger/date-recolte-arbre'
import { jourCivilStocke } from '@/lib/jour-civil'
import { ecartIdentiteFruit, identiteFruit } from '@/lib/verger/identite-fruit'
import { formatJourPiece } from '@/lib/facture-regles'
import { etatSortiesLotVerger, exigerHorsMarche, NATURE_TRANSFORMATION, reliquatApresCorrection } from "@/lib/verger/sortie-stock"
import { verrouillerStockCommercial } from '@/lib/stocks/verrou-commercial'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
/**
 * API Récolte Arbre individuelle (avec gestion stock/vente)
 * GET - Détail d'une recolte
 * PUT - Mise à jour complète
 * PATCH - Transition de statut (vente, perte, etc.)
 * DELETE - Suppression
 */

import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { FicheModifieeAilleurs, INCREMENT_VERSION, controlerVersionFiche, lireVersionLue } from "@/lib/api/version-fiche"
import { requireAuthApi } from "@/lib/auth-utils"
import { deleteAutoEntry } from "@/lib/auto-compta"
import { invalidateKpi } from "@/lib/kpi/cache"
import { annulerFactureLiee } from "@/lib/facture-utils"
import { messageConflitStockCaisse } from '@/lib/caisse/conflit-stock'
import { MESSAGE_PLUS_EN_STOCK } from '@/lib/recolte/lignee'
import { etatVuPerime, messageFicheChangee, vueLot } from '@/lib/api/etat-vu'
import { estNumeroLotAuto, genererNumeroLot } from "@/lib/recolte/lot"
import { prochainNumeroLotVerger } from '@/lib/verger/numero-lot'
import { alerteSaisonRecolteArbre, chargerPeriodesRecolteVarietes, retirerMarqueSaison } from "@/lib/verger/saison-recolte-arbre"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

interface Params {
  params: Promise<{ id: string }>
}

// GET /api/arbres/recoltes/[id]
export async function GET(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const recolteId = parseInt(id, 10)
    if (isNaN(recolteId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }

    const recolte = await prisma.recolteArbre.findUnique({
      where: {
        id: recolteId,
        userId: session!.user.id,
      },
      include: {
        arbre: {
          select: {
            id: true,
            nom: true,
            type: true,
            espece: true,
          },
        },
        lotArbres: { select: SELECT_LOT_CIBLE },
      },
    })

    if (!recolte) {
      return NextResponse.json({ error: "Récolte non trouvée" }, { status: 404 })
    }

    return NextResponse.json(recolte)
  } catch (err) {
    if (err instanceof ErreurCommerciale) return NextResponse.json({ error: err.message }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    if (String(err).includes('STOCK_COMMERCIAL_LIE')) return NextResponse.json({ error: 'Ce lot vient d’être lié à un document commercial. Actualisez les stocks.' }, { status: 409 })
    console.error("GET /api/arbres/recoltes/[id] error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la récupération de la récolte" },
      { status: 500 }
    )
  }
}

// PUT /api/arbres/recoltes/[id]
export async function PUT(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const recolteId = parseInt(id, 10)
    if (isNaN(recolteId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }

    const userId = session!.user.id
    return await prisma.$transaction(async (tx) => {
      await verrouillerStockCommercial(tx, session!.user.id)
      const existing = await tx.recolteArbre.findUnique({
        where: { id: recolteId, userId },
        include: { arbre: { select: { espece: true, datePlantation: true, dateSuppression: true } }, lotArbres: { select: { nom: true, closLe: true, espece: true, datePlantation: true, effectif: true } } },
      })

      if (!existing) {
        return NextResponse.json({ error: "Récolte non trouvée" }, { status: 404 })
      }
      // Revue du 2026-10-29 : seul un BL ou une facture fige le lot ; une
      // perte ou un usage interne laisse corriger la récolte (voir plus bas).
      const sorties = await etatSortiesLotVerger(tx, userId, 'fruit', existing)
      if (sorties.fige) return NextResponse.json({ error: 'Ce lot est lié à un document commercial. Préparez un BL pour livrer son reliquat ou utilisez Retour en stock sur le document.' }, { status: 409 })

      if (existing.statut === 'vendu' || existing.factureId) return NextResponse.json({ error: 'Ce lot est vendu. Corrigez la vente ou sa facture, ou annulez sa vente avant de modifier la récolte.' }, { status: 409 })
      const body = await request.json()
      // Version de fiche : le formulaire resté ouvert ne réécrit pas ce qui a changé ailleurs.
      const lecture = lireVersionLue(body)
      if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
      // Avec une version lue : verrou de ligne, relecture de la version, refus si elle a avancé.
      await controlerVersionFiche(tx, 'recoltes_arbres', recolteId, lecture.version, 'Récolte')

      // Production 2026-09-04 : un maraîcher a saisi deux fois la même récolte à
      // une minute d'écart, seule la date différait — l'écran n'offrait aucune
      // modification, seulement la suppression. La route acceptait déjà PUT,
      // mais sans contrôle : on valide ici ce que le formulaire peut désormais
      // corriger (arbre, date, quantité, qualité, prix, péremption, parcelle
      // d'origine, catégorie, destination, conditionnement, notes, n° de lot).
      if (body.quantite !== undefined) {
        if (typeof body.quantite !== "number" || !isFinite(body.quantite) || body.quantite <= 0) {
          return NextResponse.json(
            { error: "La quantité doit être un nombre supérieur à 0" },
            { status: 400 }
          )
        }
      }

      // QA cmv2ebsdk — l'arbre se corrige comme le reste : la route l'ignorait,
      // le formulaire l'envoyait. L'arbre, ou le lot d'arbres, doit appartenir au
      // compte ; l'espèce suit, et avec elle le numéro de lot automatique.
      // La date se lit avant la cible : l'effectif d'un lot est celui du jour de la récolte.
      let nouvelleDate: Date | undefined
      if (body.date !== undefined && body.date !== null && body.date !== "") {
        nouvelleDate = dateRecolteApi(body.date, 'date') ?? undefined
        if (!nouvelleDate) {
          return NextResponse.json({ error: "Date de récolte invalide" }, { status: 400 })
        }
      }
      const jourRecolteChange = nouvelleDate !== undefined && jourCivilStocke(nouvelleDate) !== jourCivilStocke(existing.date)
      const dateFinale = nouvelleDate ?? existing.date
      // La base n'accepte que les statuts connus (CHECK) : le dire avant elle, avec le champ.
      exigerStatutBioSaisi(body.statutBioSnapshot)

      const cibleActuelle = existing.lotArbres ?? existing.arbre
      const cibleDemandee = lireRefCible(body)
      let nouvelleCible: { ref: RefCible; source: SourceRecolte } | undefined
      if (cibleDemandee && cleCible(cibleDemandee) !== cleCible(existing)) {
        nouvelleCible = { ref: cibleDemandee, source: await chargerSourceRecolte(tx, userId, cibleDemandee, dateFinale) }
      }
      const especeLot = nouvelleCible ? nouvelleCible.source.espece : cibleActuelle?.espece ?? null
      // Arbres du lot concernés : relus sur la nouvelle cible ; sur le même lot,
      // s'ils sont saisis ou si le jour change. Toujours jugés sur l'effectif du
      // jour de la récolte : une récolte de septembre garde les vingt arbres de
      // septembre, redatée après la perte d'octobre elle n'en a plus que quinze.
      const memeLotAJuger = !nouvelleCible && existing.lotArbres && existing.lotArbresId != null
        && (body.effectifConcerne !== undefined || (jourRecolteChange && existing.effectifConcerne != null))
      const effectifConcerne = nouvelleCible
        ? nouvelleCible.source.effectif == null ? null : effectifConcerneDuJour(body.effectifConcerne, nouvelleCible.source.effectif)
        : memeLotAJuger
          ? effectifConcerneDuJour(
            body.effectifConcerne !== undefined ? body.effectifConcerne : existing.effectifConcerne,
            await effectifDuLotAu(tx, userId, existing.lotArbresId!, existing.lotArbres!.effectif, dateFinale),
            jourRecolteChange ? undefined : existing.effectifConcerne,
          )
          : undefined

      // La péremption ne précède jamais la récolte (même règle qu'au maraîchage).
      // Confrontée à la valeur stockée de l'autre date, en jours civils, et
      // seulement si l'une des deux change : un ancien lot incohérent reste
      // corrigeable sur ses autres champs. Levée (et non renvoyée) avant toute
      // écriture : un `return` validerait la transaction, numéro de lot compris.
      const nouvellePeremption = body.datePeremption !== undefined
        ? dateRecolteApi(body.datePeremption, 'datePeremption')
        : undefined
      // FB-EFZIYD / FB-LSBHGO : comme à la création, mais seulement si la date ou
      // l'arbre change ; un ancien lot mal daté reste corrigeable sur le reste.
      if (jourRecolteChange || nouvelleCible) {
        const refusDate = (jourRecolteChange ? refusRecolteArbreFuture(dateFinale) : null)
          ?? refusRecolteAvantPlantation(
            dateFinale,
            nouvelleCible ? nouvelleCible.source.datePlantation : cibleActuelle?.datePlantation,
            nouvelleCible ? nouvelleCible.source.genre : existing.lotArbres ? 'lot' : 'arbre',
          )
          // Un arbre retiré ne se récolte plus après son retrait, quand la date en est connue.
          ?? refusRecolteApresRetrait(dateFinale, nouvelleCible ? nouvelleCible.source.dateSuppression : existing.arbre?.dateSuppression)
        if (refusDate) throw new ErreurVerger(refusDate, 400, 'date')
        exigerLotEnPlace(nouvelleCible ? nouvelleCible.source.lot : existing.lotArbres, dateFinale)
      }
      const peremptionChange = nouvellePeremption !== undefined && jourCivilStocke(nouvellePeremption) !== jourCivilStocke(existing.datePeremption)
      if (jourRecolteChange || peremptionChange) {
        const refusPeremption = refusPeremptionAvantRecolte(
          nouvelleDate ?? existing.date,
          nouvellePeremption !== undefined ? nouvellePeremption : existing.datePeremption,
        )
        if (refusPeremption) throw new ErreurVerger(refusPeremption, 400, jourRecolteChange ? 'date' : 'datePeremption')
      }
      // Une date limite ramenée avant une fabrication déjà faite laisserait un
      // produit fait de fruits périmés, livrable sans alerte : même règle qu'à la
      // fabrication, jugée sur la date limite qui sera enregistrée.
      if (peremptionChange && nouvellePeremption) await exigerPeremptionApresFabrications(tx, userId, recolteId, dateFinale, nouvellePeremption)

      // Parcelle d'origine : `null` explicite la retire, `undefined` la laisse.
      let nouvelleParcelleId: string | null | undefined
      let nouvelleParcelleNom: string | null = null
      // Cible changée sans parcelle nommée : la récolte suit celle de la nouvelle cible.
      // Y compris vers « aucune parcelle » : le lot d'un arbre sans parcelle gardait
      // la parcelle, le statut bio et le numéro de l'ancien arbre.
      const parcelleDemandee = body.parcelleId !== undefined ? body.parcelleId : nouvelleCible ? nouvelleCible.source.parcelleGeoId : undefined
      if (parcelleDemandee !== undefined) {
        if (parcelleDemandee === null || parcelleDemandee === "") {
          nouvelleParcelleId = null
        } else {
          const parcelle = await tx.parcelleGeo.findFirst({
            where: { id: String(parcelleDemandee), userId },
            select: { id: true, nom: true },
          })
          if (!parcelle) {
            return NextResponse.json({ error: "Parcelle non trouvée" }, { status: 404 })
          }
          nouvelleParcelleId = parcelle.id
          nouvelleParcelleNom = parcelle.nom
        }
      }

      // Statut bio : recalculé depuis la nouvelle origine quand la parcelle, la
      // date ou l'arbre change et que le statut n'est pas ressaisi (même source
      // qu'à la création : la zone de l'arbre s'il est récolté sur sa propre
      // parcelle, la parcelle sinon).
      const dateBio = nouvelleDate ?? existing.date
      const statutBioSnapshot = await statutBioApresModification({
        saisi: body.statutBioSnapshot,
        stocke: existing.statutBioSnapshot,
        origineChangee:
          (nouvelleParcelleId !== undefined && nouvelleParcelleId !== existing.parcelleId)
          || (nouvelleDate !== undefined && nouvelleDate.getTime() !== existing.date.getTime())
          || nouvelleCible !== undefined,
        calculer: async () => calculerStatutBioOrigine(tx, userId, {
          source: nouvelleCible?.source ?? await chargerSourceRecolte(tx, userId, refCible(existing)),
          parcelleId: nouvelleParcelleId !== undefined ? nouvelleParcelleId : existing.parcelleId,
          date: dateBio,
        }),
        // Ce que l'origine d'avant donnait : un statut stocké plus bas a été choisi à la main.
        calculerAncien: async () => calculerStatutBioOrigine(tx, userId, {
          source: await chargerSourceRecolte(tx, userId, refCible(existing)), parcelleId: existing.parcelleId, date: existing.date,
        }),
      })

      // Avant toute écriture : les produits faits avec ces fruits suivent leur statut, une fois confirmés.
      if (statutBioSnapshot !== undefined && statutBioSnapshot !== existing.statutBioSnapshot) {
        await reclasserTransformes(tx, userId, recolteId, statutBioSnapshot, body.reclasserTransformes === true)
      }

      // Numéro de lot : un numéro saisi explicitement gagne toujours. Sinon, si
      // la date, la parcelle ou l'espèce change et que le lot courant est
      // automatique, on le régénère (le lot encode date, parcelle et espèce) ; un
      // lot saisi à la main par l'utilisateur n'est jamais écrasé.
      // Le formulaire renvoie toujours le lot qu'il affiche : un lot identique au
      // lot stocké n'est pas une saisie, sinon un lot automatique ne suivrait
      // jamais un changement d'arbre, de date ou de parcelle (revue cmv2ebsdk).
      let numLot: string | undefined
      /** Origine du numéro d'un ancien lot, dite par la personne (`numeroLotAncien`). */
      let origineNumeroApprise: boolean | undefined
      const lotSaisi = typeof body.numLot === "string" ? body.numLot.trim() : ""
      if (lotSaisi && lotSaisi !== existing.numLot) {
        numLot = lotSaisi
      } else {
        const dateChange = nouvelleDate !== undefined && nouvelleDate.getTime() !== existing.date.getTime()
        const parcelleChange = nouvelleParcelleId !== undefined && nouvelleParcelleId !== existing.parcelleId
        const especeChange = especeLot !== (cibleActuelle?.espece ?? null)
        // D354 — la forme seule ne dit pas qu'un lot est automatique : un numéro
        // d'étiquetage saisi à la main sous la même forme (« 20261023-QALOT-
        // Pommier-77 ») était régénéré au premier changement de date. Un lot
        // n'est automatique que s'il porte le préfixe que Gleba aurait généré
        // pour cette récolte (sa date, sa parcelle, son espèce).
        /** Parcelle du lot après la correction, pour son numéro. */
        const parcelleDuNumero = async () => {
          const parcelleIdLot = nouvelleParcelleId !== undefined ? nouvelleParcelleId : existing.parcelleId
          if (nouvelleParcelleNom || !parcelleIdLot) return nouvelleParcelleNom
          return (await tx.parcelleGeo.findFirst({ where: { id: parcelleIdLot, userId }, select: { nom: true } }))?.nom ?? null
        }
        const lotExistantAuto = async () => {
          if (!existing.numLot) return true
          // Noté à la pesée depuis le 2026-12-31 : un numéro saisi sous la forme
          // et le préfixe des numéros générés (« …-Pommier-77 ») était renuméroté.
          // Un numéro généré qui porte déjà le jour, la parcelle et l'espèce de
          // la correction reste : la fiche renvoie le jour du lot à une autre
          // heure, et « -01 » devenait « -02 » sans que rien ait changé.
          if (existing.numLotAuto === true) {
            const dejaAJour = genererNumeroLot({ date: nouvelleDate ?? existing.date, parcelleNom: await parcelleDuNumero(), espece: especeLot }).replace(/\d+$/, "")
            return !existing.numLot.startsWith(dejaAJour)
          }
          if (existing.numLotAuto != null) return existing.numLotAuto
          if (!estNumeroLotAuto(existing.numLot)) return false
          const parcelleNomExistante = existing.parcelleId
            ? (await tx.parcelleGeo.findFirst({ where: { id: existing.parcelleId, userId }, select: { nom: true } }))?.nom ?? null
            : null
          const prefixe = genererNumeroLot({ date: existing.date, parcelleNom: parcelleNomExistante, espece: cibleActuelle?.espece ?? null }).replace(/\d+$/, "")
          if (!existing.numLot.startsWith(prefixe)) return false
          // Lot d'avant ce suivi, dont le numéro a la forme et le préfixe d'un
          // numéro généré : rien ne dit s'il a été saisi. Si la correction ne
          // changerait rien à ce préfixe (même jour, même parcelle, même espèce :
          // la fiche renvoie toujours la date du lot), le numéro reste et rien
          // n'est demandé. Sinon la personne tranche une fois, et sa réponse est
          // notée sur le lot.
          const prefixeApres = genererNumeroLot({ date: nouvelleDate ?? existing.date, parcelleNom: await parcelleDuNumero(), espece: especeLot }).replace(/\d+$/, "")
          if (prefixeApres === prefixe) return false
          if (body.numeroLotAncien === 'garder') { origineNumeroApprise = false; return false }
          if (body.numeroLotAncien === 'renumeroter') { origineNumeroApprise = true; return true }
          throw new ErreurVerger(
            `Le lot porte le numéro « ${existing.numLot} », qui a la forme d’un numéro généré par Gleba. Rien n’est enregistré : indiquez s’il faut le renuméroter avec cette correction, ou le garder s’il a été saisi à la main.`,
            409, 'numLot', 'NUMERO_LOT_A_CONFIRMER', { numLot: existing.numLot, attendu: { numeroLotAncien: ['renumeroter', 'garder'] } },
          )
        }
        if ((dateChange || parcelleChange || especeChange) && await lotExistantAuto()) {
          numLot = await prochainNumeroLotVerger(tx, userId, {
            date: nouvelleDate ?? existing.date,
            parcelleNom: await parcelleDuNumero(),
            espece: especeLot,
          })
        }
      }

      const texteOuNull = (v: unknown): string | null | undefined =>
        v === undefined ? undefined : typeof v === "string" && v.trim() ? v.trim() : null

      // Lot déjà entamé par des sorties physiques : la production corrigée
      // doit les couvrir, et le reliquat suit la nouvelle quantité.
      const stockDisponibleCommercial = existing.stockDisponibleCommercial == null ? undefined
        : reliquatApresCorrection(sorties, { quantite: body.quantite ?? existing.quantite, unite: 'kg', date: nouvelleDate ?? existing.date })
      // Une quantité revue à la baisse ne descend pas sous les kilos emportés au marché.
      if (typeof body.quantite === 'number' && body.quantite < existing.quantite) {
        await exigerHorsMarche(tx, userId, recolteId, {
          disponible: existing.stockDisponibleCommercial ?? existing.quantite,
          resteApres: stockDisponibleCommercial ?? body.quantite,
        })
      }
      // Changer d'arbre détache le travail de récolte de l'ancien : ses kilos lui
      // restaient attribués, et le bon travail refusait ensuite la pesée.
      const lienRetire = nouvelleCible !== undefined && existing.operationArbreId != null
      // Espèce et variété de l'étiquette : celles de la nouvelle cible, ou, sur
      // demande explicite, celles que la fiche de l'arbre porte aujourd'hui.
      const identite = nouvelleCible?.source
        ?? (body.reprendreIdentite === true ? await chargerSourceRecolte(tx, userId, refCible(existing)) : undefined)
      // Sur un devis ou un bon encore à livrer, le lot garde son fruit : sa ligne en porte le nom et le prix. C'est
      // l'étiquette du lot qui compte, pas la fiche de l'arbre, corrigée ou surgreffée depuis la pesée.
      if (identite && (identite.espece ?? null) !== identiteFruit(existing, cibleActuelle ?? {}).espece) {
        const document = await documentQuiPorte(tx, userId, 'fruit', recolteId)
        if (document) throw new ErreurVerger(messageLotDeDocument(document), 409)
      }
      // Reprise demandée : l'ancienne étiquette reste écrite dans les notes du lot,
      // elle ne disparaît pas sans trace (les étiquettes déjà imprimées la portent).
      const etiquetteAvant = body.reprendreIdentite === true && !nouvelleCible && identite ? ecartIdentiteFruit(existing, identite)?.etiquette : null
      const traceEtiquette = etiquetteAvant
        ? `Étiquette reprise de la fiche le ${formatJourPiece(new Date())} : elle indiquait « ${[etiquetteAvant.espece, etiquetteAvant.variete].filter(Boolean).join(' · ') || 'rien'} ».`
        : null
      const notesSaisies = texteOuNull(body.notes === undefined ? undefined : retirerMarqueSaison(body.notes))
      // La trace garde sa place : ce sont les notes, si elles débordent, qui cèdent la leur.
      const notesAvecTrace = traceEtiquette
        ? [((notesSaisies === undefined ? existing.notes : notesSaisies) ?? '').slice(0, 5000 - traceEtiquette.length - 3), traceEtiquette].filter(Boolean).join(' · ')
        : notesSaisies

      const recolte = await tx.recolteArbre.update({
        where: { id: recolteId },
        data: {
          ...nouvelleCible?.ref,
          effectifConcerne,
          date: nouvelleDate,
          quantite: body.quantite,
          stockDisponibleCommercial,
          qualite: texteOuNull(body.qualite),
          prixKg: prixFruitApi(body.prixKg, "prixKg"),
          datePeremption: nouvellePeremption,
          notes: notesAvecTrace,
          parcelleId: nouvelleParcelleId,
          numLot,
          // Régénéré : automatique. Saisi différent : manuel. Inchangé : rien ne bouge.
          numLotAuto: numLot === undefined ? origineNumeroApprise : !(lotSaisi && lotSaisi !== existing.numLot),
          ...(identite ? { especeSnapshot: identite.espece, varieteSnapshot: identite.variete } : {}),
          operationArbreId: lienRetire ? null : undefined,
          categorieCommerciale: texteOuNull(body.categorieCommerciale),
          destinationCommerce: texteOuNull(body.destinationCommerce),
          conditionnement: texteOuNull(body.conditionnement),
          statutBioSnapshot,
          ...INCREMENT_VERSION,
        },
        include: {
          arbre: {
            select: { id: true, nom: true, type: true, espece: true, especeId: true, variete: true },
          },
          lotArbres: { select: SELECT_LOT_CIBLE },
          parcelle: { select: { id: true, nom: true } },
        },
      })

      // QA cmvkoxe5o (2026-10-23) — la modification ne contrôlait pas la saison :
      // une récolte de Mirabelle (mi-août) déplacée au 10 juillet passait sans
      // un mot. Même règle que la création, sur l'arbre et la date finaux.
      // L'écran renvoie toujours la date : seul un changement réel (date ou
      // arbre) relance le contrôle, sinon corriger un prix redonnait l'alerte.
      const warnings: string[] = []
      const dateChangee = nouvelleDate !== undefined && nouvelleDate.getTime() !== existing.date.getTime()
      const recolteSur = recolte.lotArbres ? { ...recolte.lotArbres, especeId: null } : recolte.arbre
      if ((dateChangee || nouvelleCible) && recolteSur) {
        const periodes = await chargerPeriodesRecolteVarietes(tx, userId, [recolteSur])
        const alerte = alerteSaisonRecolteArbre({
          espece: recolteSur.espece,
          variete: periodes.get(recolteSur),
          date: recolte.date,
        })
        if (alerte) warnings.push(alerte.message)
      }

      if (lienRetire) warnings.push(`Cette pesée était liée à un travail de récolte de ${existing.lotArbres ? 'l’ancien lot' : 'l’ancien arbre'} : le lien est retiré. Reliez-la au travail du bon arbre depuis ce travail, si besoin.`)
      warnings.push(...await avertissementsDarFruit(tx, userId, refCible(recolte), recolte.parcelleId, recolte.date))
      return NextResponse.json(warnings.length > 0 ? { ...recolte, warnings } : recolte)
    })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof FicheModifieeAilleurs) return err.reponse()
    if (err instanceof TransformesAReclasser) return NextResponse.json({ error: err.message, code: err.code, produits: err.produits, champ: err.champ }, { status: err.status })
    if (err instanceof ErreurCommerciale) return NextResponse.json({ error: err.message }, { status: err.status })
    // Le code et ses détails sortent aussi : l'écran s'en sert pour poser sa question (numéro d'un ancien lot).
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ, code: err.code, ...err.details }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    if (String(err).includes('STOCK_COMMERCIAL_LIE')) return NextResponse.json({ error: 'Ce lot vient d’être lié à un document commercial. Actualisez les stocks.' }, { status: 409 })
    const conflitStock = messageConflitStockCaisse(err)
    if (conflitStock) return NextResponse.json({ error: conflitStock }, { status: 409 })
    console.error("PUT /api/arbres/recoltes/[id] error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la mise à jour" },
      { status: 500 }
    )
  }
}

// PATCH : état relu sous verrou, source/facture/miroir/règlement atomiques.
export async function PATCH(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    const { id } = await params
    return NextResponse.json(await modifierVenteVerger('fruit', session!.user.id, session!.user.acteurId ?? session!.user.id, Number(id), await request.json()))
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    // Délai avant récolte en cours : 409 { error, code: 'DAR_EN_COURS', traitements }.
    const refusDar = corpsRefusDar(err)
    if (refusDar) return NextResponse.json(refusDar, { status: 409 })
    // Fruits promis à la boutique : 422 { error, code, details }, confirmable.
    const promis = corpsRefusStockPromis(err)
    if (promis) return NextResponse.json(promis.corps, { status: promis.status })
    if (err instanceof ErreurCommerciale) return NextResponse.json({ error: err.message }, { status: err.status })
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ, code: err.code, ...err.details }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    if (String(err).includes('STOCK_COMMERCIAL_LIE')) return NextResponse.json({ error: 'Ce lot est lié à un document commercial. Actualisez les stocks.' }, { status: 409 })
    const conflitStock = messageConflitStockCaisse(err)
    if (conflitStock) return NextResponse.json({ error: conflitStock }, { status: 409 })
    console.error('PATCH /api/arbres/recoltes/[id] error:', err)
    return NextResponse.json({ error: 'Erreur lors de la mise à jour' }, { status: 500 })
  }
}

// DELETE /api/arbres/recoltes/[id]
export async function DELETE(request: NextRequest, { params }: Params) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const recolteId = parseInt(id, 10)
    if (isNaN(recolteId)) {
      return NextResponse.json({ error: "ID invalide" }, { status: 400 })
    }

    const existing = await prisma.recolteArbre.findUnique({
      where: { id: recolteId, userId: session!.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: "Récolte non trouvée" }, { status: 404 })
    }

    await prisma.$transaction(async (tx) => {
      await verrouillerStockCommercial(tx, session!.user.id)
      const courante = await tx.recolteArbre.findFirst({ where: { id: recolteId, userId: session!.user.id } })
      if (!courante) throw new ErreurReglement('Pièce introuvable.', 404)
      // Un lot sans BL ni facture se supprime avec son journal de pertes et
      // d'usages internes (revue du 2026-10-29) ; un lot livré est conservé.
      const sorties = await etatSortiesLotVerger(tx, session!.user.id, 'fruit', courante)
      if (sorties.fige) throw new ErreurReglement('Ce lot est lié à un document commercial. Conservez ses mouvements de stock.')
      // Un produit transformé garde la trace de ses fruits (2026-10-30).
      if (sorties.sorties.some(m => m.nature === NATURE_TRANSFORMATION)) throw new ErreurReglement('Ces fruits ont servi à un produit transformé. Annulez d’abord la transformation depuis Productions > Produits transformés.')
      // La suppression ne se propose que sur un lot en stock : vendu ou sorti en
      // entier depuis, il s'annule d'abord. Une question restée ouverte effaçait
      // la vente et sa recette (fiche du 2026-12-27).
      if (courante.statut !== 'en_stock') throw new ErreurReglement(MESSAGE_PLUS_EN_STOCK)
      // Une application annule sa saisie : jamais avec la perte notée à l'écran entre-temps.
      if (new URL(request.url).searchParams.get('prudent') === '1' && sorties.sorties.length) throw new ErreurReglement(MESSAGE_PLUS_EN_STOCK)
      if (etatVuPerime(request, vueLot({ statut: courante.statut, reste: courante.stockDisponibleCommercial ?? courante.quantite, sorties: sorties.sorties.length, version: courante.version }))) {
        throw new ErreurReglement(messageFicheChangee('Cette récolte'))
      }
      if (sorties.sorties.length) await tx.mouvementStockCommercial.deleteMany({ where: { userId: session!.user.id, id: { in: sorties.sorties.map(m => m.id) } } })
      if (courante.factureId) {
        const liee = await annulerFactureLiee(tx, session!.user.id, courante.factureId)
        if (!liee.ok) throw new ErreurReglement(liee.raison)
      }
      await deleteAutoEntry('recolte_arbre', recolteId, 'vente', session!.user.id, tx)
      await tx.recolteArbre.delete({ where: { id: recolteId, userId: session!.user.id } })
    })
    // Sa vente est partie avec elle (FB-ZGMRAN).
    invalidateKpi(session!.user.id)

    return NextResponse.json({ success: true })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof ErreurCommerciale) return NextResponse.json({ error: err.message }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    if (String(err).includes('STOCK_COMMERCIAL_LIE')) return NextResponse.json({ error: 'Ce lot vient d’être lié à un document commercial. Actualisez les stocks.' }, { status: 409 })
    const conflitStock = messageConflitStockCaisse(err)
    if (conflitStock) return NextResponse.json({ error: conflitStock }, { status: 409 })
    console.error("DELETE /api/arbres/recoltes/[id] error:", err)
    return NextResponse.json(
      { error: "Erreur lors de la suppression" },
      { status: 500 }
    )
  }
}
