import { corpsRefusStockPromis } from "@/lib/boutique/stock-promis"
import { ErreurCommerciale } from '@/lib/commercial/regles'
import { chargerSourceRecolte, prixFruitApi, dateRecolteApi, statutBioApresModification, type SourceRecolte } from "@/lib/verger/creation-recolte"
import { cleCible, lireEffectifConcerne, lireRefCible, refCible, SELECT_LOT_CIBLE, type RefCible } from "@/lib/verger/cible"
import { snapshotStatutBio } from "@/lib/statut-bio"
import { avertissementsDarFruit } from "@/lib/verger/dar"
import { modifierVenteVerger } from "@/lib/verger/vente"
import { corpsRefusDar } from '@/lib/phyto/refus-dar'
import { ErreurVerger } from "@/lib/verger/erreur"
import { exigerLotEnPlace } from "@/lib/verger/lot-clos"
import { TransformesAReclasser, reclasserTransformes } from "@/lib/verger/statut-transformes"
import { refusPeremptionAvantRecolte } from '@/lib/recolte/date-coherente'
import { refusRecolteArbreFuture, refusRecolteAvantPlantation } from '@/lib/verger/date-recolte-arbre'
import { jourCivilStocke } from '@/lib/jour-civil'
import { etatSortiesLotVerger, NATURE_TRANSFORMATION, reliquatApresCorrection } from "@/lib/verger/sortie-stock"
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
        include: { arbre: { select: { espece: true, datePlantation: true } }, lotArbres: { select: { nom: true, closLe: true, espece: true, datePlantation: true, effectif: true } } },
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
      const cibleActuelle = existing.lotArbres ?? existing.arbre
      const cibleDemandee = lireRefCible(body)
      let nouvelleCible: { ref: RefCible; source: SourceRecolte } | undefined
      if (cibleDemandee && cleCible(cibleDemandee) !== cleCible(existing)) {
        nouvelleCible = { ref: cibleDemandee, source: await chargerSourceRecolte(tx, userId, cibleDemandee) }
      }
      const especeLot = nouvelleCible ? nouvelleCible.source.espece : cibleActuelle?.espece ?? null
      // Arbres du lot concernés : relus sur la nouvelle cible, sinon seulement s'ils sont saisis.
      const effectifConcerne = nouvelleCible
        ? nouvelleCible.source.effectif == null ? null : lireEffectifConcerne(body.effectifConcerne, nouvelleCible.source.effectif)
        : existing.lotArbres && body.effectifConcerne !== undefined
          ? lireEffectifConcerne(body.effectifConcerne, existing.lotArbres.effectif, existing.effectifConcerne)
          : undefined

      let nouvelleDate: Date | undefined
      if (body.date !== undefined && body.date !== null && body.date !== "") {
        nouvelleDate = dateRecolteApi(body.date, 'date') ?? undefined
        if (!nouvelleDate) {
          return NextResponse.json({ error: "Date de récolte invalide" }, { status: 400 })
        }
      }

      // La péremption ne précède jamais la récolte (même règle qu'au maraîchage).
      // Confrontée à la valeur stockée de l'autre date, en jours civils, et
      // seulement si l'une des deux change : un ancien lot incohérent reste
      // corrigeable sur ses autres champs. Levée (et non renvoyée) avant toute
      // écriture : un `return` validerait la transaction, numéro de lot compris.
      const nouvellePeremption = body.datePeremption !== undefined
        ? dateRecolteApi(body.datePeremption, 'datePeremption')
        : undefined
      const jourRecolteChange = nouvelleDate !== undefined && jourCivilStocke(nouvelleDate) !== jourCivilStocke(existing.date)
      // FB-EFZIYD / FB-LSBHGO : comme à la création, mais seulement si la date ou
      // l'arbre change ; un ancien lot mal daté reste corrigeable sur le reste.
      if (jourRecolteChange || nouvelleCible) {
        const dateFinale = nouvelleDate ?? existing.date
        const refusDate = (jourRecolteChange ? refusRecolteArbreFuture(dateFinale) : null)
          ?? refusRecolteAvantPlantation(
            dateFinale,
            nouvelleCible ? nouvelleCible.source.datePlantation : cibleActuelle?.datePlantation,
            nouvelleCible ? nouvelleCible.source.genre : existing.lotArbres ? 'lot' : 'arbre',
          )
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

      // Parcelle d'origine : `null` explicite la retire, `undefined` la laisse.
      let nouvelleParcelleId: string | null | undefined
      let nouvelleParcelleNom: string | null = null
      // Cible changée sans parcelle nommée : la récolte suit celle de la nouvelle cible.
      const parcelleDemandee = body.parcelleId !== undefined ? body.parcelleId : nouvelleCible?.source.parcelleGeoId ?? undefined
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
        calculer: async () => {
          const parcelleId = nouvelleParcelleId !== undefined ? nouvelleParcelleId : existing.parcelleId
          const origine = nouvelleCible?.source ?? await chargerSourceRecolte(tx, userId, refCible(existing))
          const parcelle = parcelleId
            ? await tx.parcelleGeo.findFirst({ where: { id: parcelleId, userId }, select: { statutBio: true, dateDebutConversion: true } })
            : null
          const zone = origine.zoneId && parcelleId === origine.parcelleGeoId
            ? await tx.zoneVerger.findFirst({ where: { id: origine.zoneId, userId }, select: { statutBio: true, dateDebutConversion: true } })
            : null
          const source = zone ?? parcelle
          return source ? snapshotStatutBio(source.statutBio, source.dateDebutConversion, dateBio) : null
        },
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
        const lotExistantAuto = async () => {
          if (!existing.numLot) return true
          if (!estNumeroLotAuto(existing.numLot)) return false
          const parcelleNomExistante = existing.parcelleId
            ? (await tx.parcelleGeo.findFirst({ where: { id: existing.parcelleId, userId }, select: { nom: true } }))?.nom ?? null
            : null
          const prefixe = genererNumeroLot({ date: existing.date, parcelleNom: parcelleNomExistante, espece: cibleActuelle?.espece ?? null }).replace(/\d+$/, "")
          return existing.numLot.startsWith(prefixe)
        }
        if ((dateChange || parcelleChange || especeChange) && await lotExistantAuto()) {
          const dateLot = nouvelleDate ?? existing.date
          const parcelleIdLot = nouvelleParcelleId !== undefined ? nouvelleParcelleId : existing.parcelleId
          let parcelleNomLot = nouvelleParcelleNom
          if (!parcelleNomLot && parcelleIdLot) {
            parcelleNomLot =
              (await tx.parcelleGeo.findFirst({ where: { id: parcelleIdLot, userId }, select: { nom: true } }))?.nom ??
              null
          }
          numLot = await prochainNumeroLotVerger(tx, userId, {
            date: dateLot,
            parcelleNom: parcelleNomLot,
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
          notes: texteOuNull(body.notes === undefined ? undefined : retirerMarqueSaison(body.notes)),
          parcelleId: nouvelleParcelleId,
          numLot,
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

      warnings.push(...await avertissementsDarFruit(tx, userId, refCible(recolte), recolte.parcelleId, recolte.date))
      return NextResponse.json(warnings.length > 0 ? { ...recolte, warnings } : recolte)
    })
  } catch (err) {
    const clos = refusExerciceClos(err)
    if (clos) return clos
    if (err instanceof FicheModifieeAilleurs) return err.reponse()
    if (err instanceof TransformesAReclasser) return NextResponse.json({ error: err.message, code: err.code, produits: err.produits, champ: err.champ }, { status: err.status })
    if (err instanceof ErreurCommerciale) return NextResponse.json({ error: err.message }, { status: err.status })
    if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
    if (err instanceof ErreurReglement) return NextResponse.json({ error: err.message }, { status: err.status })
    if (String(err).includes('STOCK_COMMERCIAL_LIE')) return NextResponse.json({ error: 'Ce lot vient d’être lié à un document commercial. Actualisez les stocks.' }, { status: 409 })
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
      if (etatVuPerime(request, vueLot({ statut: courante.statut, reste: courante.stockDisponibleCommercial ?? courante.quantite, sorties: sorties.sorties.length }))) {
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
