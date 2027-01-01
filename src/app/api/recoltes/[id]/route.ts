import { CODE_LOT_BLOQUE, messageBlocage } from '@/lib/blocage/blocage'
import { chargerBlocages, refusSortieBloquee } from '@/lib/blocage/blocage.server'
import { CHAMPS_HORS_FICHE, FicheModifieeAilleurs, INCREMENT_VERSION, avecVersionSiFiche, lireVersionLue, versionFichePerimee } from '@/lib/api/version-fiche'
import { messageConflitStockCaisse } from '@/lib/caisse/conflit-stock'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
import { arrondiDevise, prixUnitaireDuMontant, totalDeVente } from '@/lib/comptabilite/arrondi'
import { deviseDeLaVente } from '@/lib/comptabilite/montant-exigible'
import { ventilerTTC } from '@/lib/comptabilite/ventilation-ttc'
import { apresDemain, MESSAGE_RECOLTE_FUTURE } from '@/lib/interventions/date-realisee'
import { verrouillerRecolteLibre } from '@/lib/commercial/verrou-lot'
import { controlerMisDeCote, correctionDeLotsGardes, ErreurStockMisDeCote, lireCaissesARefaire, rendreAPreparer, type CaissesARefaire } from '@/lib/commandes/mis-de-cote'
import { commandeQuiAttend, messageLotReserve } from '@/lib/commandes/lot-reserve'
import { verrouillerAffectations } from '@/lib/commandes/service'
import { CODE_STOCK_MIS_DE_COTE } from '@/lib/elevage/lait-indisponible'
import { ErreurCommerciale } from '@/lib/commercial/regles'
import { documentQuiPorte, messageLotDeDocument } from '@/lib/commercial/lot-de-document'
import { verdictDarLegume } from '@/lib/recolte/dar'
import { CODE_DAR_EN_COURS, corpsRefusDar, ErreurDarEnCours } from '@/lib/phyto/refus-dar'
import { CODE_DAR_A_CONFIRMER, avecTrace, delaisDuVerdict, messageDarAConfirmer, sansTraceSortie, traceRecolteRedateeSousDar, traceSortieSousDar, vueDelais } from '@/lib/recolte/sortie-sous-dar'
/**
 * API Routes pour une Récolte spécifique
 * GET /api/recoltes/[id] - Détail d'une recolte
 * PUT /api/recoltes/[id] - Modifier une recolte
 * DELETE /api/recoltes/[id] - Supprimer une recolte
 */

import { NextRequest, NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { modePaiementDepuisReglement } from '@/lib/validations/reglement'
import { updateRecolteSchema, recoltePatchSchema } from '@/lib/validations'
import { estSortieRecolte, STATUT_ECART_INVENTAIRE } from '@/lib/validations/recolte'
import { MESSAGE_PRECISION_LOT, instantSortie, jourSortie, lendemain, preparerSortieLot, quantiteDuLot } from '@/lib/recolte/sortie-lot'
import { estAuMillieme, retirerDuStock } from '@/lib/stocks/milliemes'
import { dateIsoFacture } from '@/lib/facture-regles'
import { requireAuthApi } from '@/lib/auth-utils'
import { createVenteFromRecolte, deleteAutoEntry } from '@/lib/auto-compta'
import { invalidateKpi } from '@/lib/kpi'
import { creerFacture, annulerFactureLiee, garderClassementFacture } from '@/lib/facture-utils'
import {
  OPTIONS_TRANSACTION_CULTURE,
  SELECT_ETAPES,
  ecrituresApresRetraitRecolte,
  ecrituresPassageAFait,
  jourCivilLocal,
  verrouillerCultures,
} from '@/lib/cultures/execution'
import { refusPeremptionAvantRecolte, refusRecolteApresFin, refusRecolteAvantDebut } from '@/lib/recolte/date-coherente'
import { CODE_PEREMPTION_AVANT_VENTE, CODE_RECOLTE_PERIMEE, questionPeremptionAvantVente, refusVentePeremption } from '@/lib/recolte/peremption'
import { jourCivilStocke } from '@/lib/jour-civil'
import { cederLaLignee, MESSAGE_PLUS_EN_STOCK, suivreDansLesSaisies, suivreLesBlocages } from '@/lib/recolte/lignee'
import { CODE_FICHE_CHANGEE, etatVu, etatVuPerime, messageFicheChangee, vueRecolte, vueVente } from '@/lib/api/etat-vu'
import { CODE_LOT_CHANGE, messageLotChange } from '@/lib/api/lot-change'
import { oublierCreationDe } from '@/lib/api/creation-traces'
import { normaliserNomClient } from '@/lib/comptabilite/rattachement-client'
import { libelleUniteQuantite, type UniteQuantite } from '@/lib/recolte/projection'
import { formatQuantite } from '@/lib/recolte/quantites'
import { masquerReferentielsEmbarques } from '@/lib/referentiel-embarque'
import { snapshotStatutBio } from '@/lib/statut-bio'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

type RouteParams = { params: Promise<{ id: string }> }

// Refonte stock 2026-07 : le compteur UserStockEspece.inventaire n'est plus
// ajusté à chaque mouvement de récolte. Le stock est recalculé par
// calculerStocksNet (somme des restes des lots en stock depuis L4.2), ce qui
// supprime le double comptage (audit #28). Les anciens appels à
// ajusterInventaireEspece ont donc été retirés.

/** Un écart d'inventaire vient d'un comptage et ne se corrige que par un autre. */
const MESSAGE_ECART_INVENTAIRE =
  'Cet écart vient d’un comptage du stock : recomptez le stock dans Stocks > Récoltes pour le corriger.'

/** Un lot né d'un comptage se corrige par un comptage. */
const MESSAGE_LOT_INVENTAIRE =
  'Ce lot vient d’un comptage du stock, sans récolte d’origine : corrigez-le par un nouveau comptage dans Stocks > Récoltes.'

/** Un lot pris par une sortie de Consommations ne se rend au stock que par elle. */
const MESSAGE_SORTIE_CONSOMMATION =
  'Ce lot a été sorti par une sortie saisie dans Stocks > Consommations : annulez-la là-bas, ses lots reviendront en stock.'

// GET /api/recoltes/[id]
export async function GET(
  request: NextRequest,
  { params }: RouteParams
) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  try {
    const { id } = await params
    const recolteId = parseInt(id)

    if (isNaN(recolteId)) {
      return NextResponse.json(
        { error: 'ID de récolte invalide' },
        { status: 400 }
      )
    }

    const recolte = await prisma.recolte.findUnique({
      where: {
        id: recolteId,
        userId: session!.user.id,
      },
      include: {
        espece: {
          include: { famille: true },
        },
        culture: {
          include: {
            variete: true,
            planche: true,
            itp: true,
          },
        },
      },
    })

    if (!recolte) {
      return NextResponse.json(
        { error: `Récolte #${id} non trouvée` },
        { status: 404 }
      )
    }

    // Espèce, variété et ITP embarqués : jamais l'id de l'auteur d'une entrée
    // partagée par un autre compte (revue 2026-10-20).
    return NextResponse.json(masquerReferentielsEmbarques(recolte, session!.user.id))
  } catch (error) {
    const conflitStock = messageConflitStockCaisse(error)
    if (conflitStock) return NextResponse.json({ error: conflitStock }, { status: 409 })
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message }, { status: error.status })
    if (String(error).includes('STOCK_COMMERCIAL_LIE')) return NextResponse.json({ error: 'Ce lot vient d’être lié à un document commercial. Actualisez les stocks.' }, { status: 409 })
    console.error('GET /api/recoltes/[id] error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération de la récolte' },
      { status: 500 }
    )
  }
}

// PUT /api/recoltes/[id]
export async function PUT(request: NextRequest, { params }: RouteParams) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    const recolteId = Number((await params).id)
    if (!Number.isInteger(recolteId) || recolteId <= 0) return NextResponse.json({ error: 'ID de récolte invalide' }, { status: 400 })
    const corps = await request.json()
    const validation = updateRecolteSchema.safeParse(corps)
    if (!validation.success) return NextResponse.json({ error: 'Données invalides', details: validation.error.flatten() }, { status: 400 })
    const lecture = lireVersionLue(corps)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
    const userId = session!.user.id
    const data = validation.data
    const resultat = await prisma.$transaction(async tx => {
      // Poids et dates décident de ce qu'une commande peut prendre dans ce lot : même verrou que
      // l'enregistrement d'une préparation, pris avant celui du lot comme elle le fait.
      await verrouillerAffectations(tx, userId)
      // Contre-revue adverse 2 (2026-11-15) : avancer la date d'une récolte ne
      // touche pas la clé étrangère, donc n'attendait pas le verrou commun des
      // étapes de culture. Un PUT culture validé sur l'ancienne première
      // récolte écrivait ensuite une récolte faite postérieure à celle-ci.
      // Ordre global : cultures (ancienne et nouvelle) PUIS lot. La culture du
      // lot est lue sans verrou pour savoir quoi verrouiller, puis revérifiée.
      const apercu = await tx.recolte.findFirst({ where: { id: recolteId, userId }, select: { cultureId: true } })
      if (!apercu) throw new ErreurCommerciale('Récolte introuvable', 404)
      await verrouillerCultures(tx, userId, [apercu.cultureId, data.cultureId ?? apercu.cultureId].filter((id): id is number => id != null), 'sansCle')
      const lot = await verrouillerRecolteLibre(tx, userId, recolteId)
      // Version de fiche, contrôlée sous le verrou de ligne, avant toute écriture.
      if (versionFichePerimee(lecture.version, lot)) throw new FicheModifieeAilleurs('Récolte', lot.version)
      if (lot.cultureId !== apercu.cultureId) {
        throw new ErreurCommerciale('Cette récolte vient d’être rattachée à une autre culture. Actualisez la page puis recommencez.', 409)
      }
      // Pas de date future (comme à la création), sauf si c'est déjà celle du lot :
      // un lot ancien mal daté reste corrigeable sur ses autres champs.
      if (data.date && apresDemain(data.date) && data.date.toISOString().slice(0, 10) !== lot.date.toISOString().slice(0, 10)) {
        throw new ErreurCommerciale(MESSAGE_RECOLTE_FUTURE, 400)
      }
      if (data.quantite != null && (lot.unite ?? 'kg') !== 'kg' && !Number.isInteger(data.quantite)) {
        throw new ErreurCommerciale('Indiquez une quantité entière dans l’unité de ce lot.', 400)
      }
      // Un ancien lot plus fin que le gramme reste corrigeable sur ses autres champs.
      if (data.quantite != null && data.quantite !== lot.quantite && !(data.quantite > 0 && estAuMillieme(data.quantite))) {
        throw new ErreurCommerciale(data.quantite > 0 ? MESSAGE_PRECISION_LOT : 'Indiquez une quantité supérieure à zéro.', 400)
      }
      // Lot d'inventaire (né d'un comptage, sans culture) : il se corrige par un
      // nouveau comptage, jamais en le rattachant ou en le redatant ici. La fiche
      // renvoie toujours le jour : le même jour ne redate pas l'instant du lot.
      if (lot.cultureId == null && data.date !== undefined && jourSortie(data.date) === jourSortie(lot.date)) delete data.date
      // Écart d'inventaire : le journal d'un comptage ne se réécrit pas.
      if (lot.statut === STATUT_ECART_INVENTAIRE && (
        (data.quantite !== undefined && data.quantite !== lot.quantite) ||
        (data.especeId !== undefined && data.especeId !== lot.especeId) ||
        (data.cultureId !== undefined && data.cultureId !== lot.cultureId) ||
        (data.date !== undefined && jourSortie(data.date) !== jourSortie(lot.date))
      )) throw new ErreurCommerciale(MESSAGE_ECART_INVENTAIRE, 409)
      if (lot.cultureId == null && (
        (data.quantite !== undefined && data.quantite !== lot.quantite) ||
        (data.especeId !== undefined && data.especeId !== lot.especeId) ||
        data.cultureId !== undefined ||
        (data.date !== undefined && jourSortie(data.date) !== jourSortie(lot.date))
      )) throw new ErreurCommerciale(MESSAGE_LOT_INVENTAIRE, 409)
      if (lot.consommationId != null && (
        (data.quantite !== undefined && data.quantite !== lot.quantite) ||
        (data.especeId !== undefined && data.especeId !== lot.especeId) ||
        (data.cultureId !== undefined && data.cultureId !== lot.cultureId) ||
        (data.date !== undefined && jourSortie(data.date) !== jourSortie(lot.date))
      )) throw new ErreurCommerciale(MESSAGE_SORTIE_CONSOMMATION, 409)
      // Une ligne sortie (perte, consommation, don) ne se redate pas après son jour de sortie.
      if (data.date && lot.dateSortie && jourSortie(data.date) > jourSortie(lot.dateSortie)) {
        throw new ErreurCommerciale('Ce lot est sorti du stock avant cette date. Remettez-le en stock ou choisissez une date antérieure à sa sortie.', 400)
      }
      // Revue du 2026-12-19 : même règle pour un lot vendu. La vente efface le
      // jour de sortie, si bien que la garde ci-dessus ne voyait jamais une
      // récolte redatée APRÈS sa vente. Jugé seulement si le jour change : une
      // fiche ancienne déjà incohérente reste modifiable sur ses autres champs.
      if (
        data.date && lot.statut === 'vendu' && lot.dateVente &&
        jourSortie(data.date) !== jourSortie(lot.date) &&
        jourSortie(data.date) > jourSortie(lot.dateVente)
      ) {
        const jourVente = jourSortie(lot.dateVente).split('-').reverse().join('/')
        throw new ErreurCommerciale(`Ce lot a été vendu le ${jourVente} : la récolte ne peut pas être datée après ce jour. Corrigez la date, ou annulez d’abord sa vente.`, 400)
      }
      // Fiche du 2026-12-31 : pesé le 19 pendant un délai avant récolte, la vente
      // est refusée ; redaté au 20, le lot se vend ; remis au 19, il restait
      // vendu sans un mot, alors que la même vente refaite était refusée. Le
      // délai se rejuge au jour corrigé : la vente s'annule d'abord.
      // Fiche du 2026-12-31 (traçabilité) : 10 kg pesés le 15, 3 kg vendus le 28 et les 7 kg restants
      // le 18 ; la part de 3 kg redatée au 25, le suivi du lot montrait une récolte du 25 et une vente
      // du 18, et deux historiques selon la part consultée. Une récolte vendue ou sortie en plusieurs
      // parts garde un seul jour : le jour corrigé vaut pour toutes ses parts, et il est refusé s'il
      // dépasse la sortie de l'une d'elles. Rattachée ailleurs, la part redevient une récolte à part.
      let autresParts: Array<{ id: number; statut: string; notes: string | null }> = []
      const origineGardee = (data.cultureId === undefined || data.cultureId === lot.cultureId) && (data.especeId === undefined || data.especeId === lot.especeId)
      if (data.date && jourSortie(data.date) !== jourSortie(lot.date) && origineGardee) {
        const racine = lot.recolteOrigineId ?? recolteId
        const parts = await tx.recolte.findMany({
          where: { userId, id: { not: recolteId }, OR: [{ id: racine }, { recolteOrigineId: racine }] },
          select: { id: true, quantite: true, unite: true, statut: true, notes: true, dateVente: true, dateSortie: true, datePeremption: true }, orderBy: { id: 'asc' },
        })
        const jourFr = (d: Date) => jourSortie(d).split('-').reverse().join('/')
        for (const part of parts) {
          const sortie = part.statut === 'vendu' ? part.dateVente : part.dateSortie
          if (sortie && jourSortie(data.date) > jourSortie(sortie)) {
            const quantite = `${String(part.quantite).replace('.', ',')} ${part.unite ?? 'kg'}`
            throw new ErreurCommerciale(`Une autre part de cette récolte (${quantite}) ${part.statut === 'vendu' ? 'a été vendue' : part.statut === 'ecart_inventaire' ? 'a été retirée au comptage' : 'est sortie du stock'} le ${jourFr(sortie)} : la récolte ne peut pas être datée après ce jour. ${part.statut === 'ecart_inventaire' ? 'Corrigez la date : un écart de comptage ne s’annule pas.' : `Corrigez la date, ou annulez d’abord cette ${part.statut === 'vendu' ? 'vente' : 'sortie'}.`}`, 400)
          }
          const refusPeremption = refusPeremptionAvantRecolte(data.date, part.datePeremption)
          if (refusPeremption) throw new ErreurCommerciale(`Une autre part de cette récolte : ${refusPeremption}`, 400)
          // Liée à un marché, à la boutique ou à un document, une part ne se redate pas : dit ici, plutôt que refusé par la base.
          try { await verrouillerRecolteLibre(tx, userId, part.id) } catch (e) {
            if (!(e instanceof ErreurCommerciale)) throw e
            throw new ErreurCommerciale(`Une autre part de cette récolte (${String(part.quantite).replace('.', ',')} ${part.unite ?? 'kg'}) ne peut pas être redatée. ${e.message}`, 409)
          }
        }
        autresParts = parts
      }
      if (data.date && (lot.statut === 'vendu' || autresParts.some((p) => p.statut === 'vendu')) && jourSortie(data.date) !== jourSortie(lot.date)) {
        const plancheId = lot.culture?.plancheId ?? null
        const planche = plancheId ? await tx.planche.findFirst({ where: { id: plancheId, userId }, select: { parcelleGeoId: true } }) : null
        const verdict = await verdictDarLegume(tx, userId, { id: recolteId, cultureId: lot.cultureId, plancheId, parcelleId: planche?.parcelleGeoId ?? null, date: data.date })
        if (verdict.traitements.length > 0) {
          return { ok: false as const, response: NextResponse.json({
            error: lot.statut === 'vendu'
              ? `Date refusée : ce lot est vendu, et une récolte de ce jour tombe dans un délai avant récolte. ${delaisDuVerdict(verdict).join(' ')} Annulez d’abord sa vente, puis corrigez la date.`
              : `Date refusée : une autre part de cette récolte est vendue, et une récolte de ce jour tombe dans un délai avant récolte. ${delaisDuVerdict(verdict).join(' ')} Annulez d’abord cette vente, puis corrigez la date.`,
            champ: 'date', code: CODE_DAR_EN_COURS, traitements: verdict.traitements,
          }, { status: 409 }) }
        }
      }
      // Donné ou consommé, le lot se redate encore, mais la correction qui le place dans un délai
      // avant récolte reste écrite : donner hors délai puis corriger la date ne contourne pas la
      // confirmation demandée au don.
      // Et la règle vaut pour toute la récolte : 3 kg donnés hors délai, puis les 7 kg restants redatés
      // vers un jour du délai, le don y passait avec eux sans un mot (contre-relecture du 2027-01-01).
      let traceRedate: string | null = null
      let traceDesParts: string | null = null
      const sorti = (statut: string) => statut === 'don' || statut === 'consomme'
      if (data.date && (sorti(lot.statut) || autresParts.some((p) => sorti(p.statut))) && jourSortie(data.date) !== jourSortie(lot.date)) {
        // Rattaché à une autre culture dans le même envoi : c'est sur elle que le délai se juge.
        const cultureJugee = data.cultureId ?? lot.cultureId
        const plancheId = cultureJugee === lot.cultureId ? lot.culture?.plancheId ?? null
          : cultureJugee != null ? (await tx.culture.findFirst({ where: { id: cultureJugee, userId }, select: { plancheId: true } }))?.plancheId ?? null : null
        const planche = plancheId ? await tx.planche.findFirst({ where: { id: plancheId, userId }, select: { parcelleGeoId: true } }) : null
        const verdict = await verdictDarLegume(tx, userId, { id: recolteId, cultureId: cultureJugee, plancheId, parcelleId: planche?.parcelleGeoId ?? null, date: data.date })
        if (verdict.traitements.length > 0) {
          const trace = traceRecolteRedateeSousDar(verdict, new Date())
          if (sorti(lot.statut)) traceRedate = trace
          // Les autres parts ne suivent la date que sur la même culture (`origineGardee`) : même délai.
          traceDesParts = trace
        }
      }
      if (lot.statut === 'vendu' && (
        (data.quantite !== undefined && data.quantite !== lot.quantite) ||
        (data.especeId !== undefined && data.especeId !== lot.especeId) ||
        (data.cultureId !== undefined && data.cultureId !== lot.cultureId)
      )) throw new ErreurCommerciale('Ce lot est vendu : corrigez ou annulez d’abord sa vente avant de modifier sa quantité ou sa culture.')
      let caissesARefaire: string[] = []
      const cultureCible = data.cultureId ?? lot.cultureId
      const especeCible = data.especeId ?? lot.especeId
      const dateCible = data.date ?? lot.date
      const dateChange = data.date !== undefined && jourCivilLocal(data.date) !== jourCivilLocal(lot.date)
      // La péremption ne précède jamais la récolte. La règle confronte la valeur
      // reçue à celle du lot (le formulaire n'envoie que la date), et seulement
      // si l'une des deux change : un lot ancien déjà incohérent reste
      // corrigeable sur ses autres champs.
      const peremptionCible = data.datePeremption !== undefined ? data.datePeremption : lot.datePeremption
      const peremptionChange = data.datePeremption !== undefined && jourCivilStocke(data.datePeremption) !== jourCivilStocke(lot.datePeremption)
      if (dateChange || peremptionChange) {
        const refusPeremption = refusPeremptionAvantRecolte(dateCible, peremptionCible)
        if (refusPeremption) return { ok: false as const, response: NextResponse.json(
          { error: refusPeremption, champ: dateChange ? 'date' : 'datePeremption' }, { status: 400 },
        ) }
      }
      // Péremption d'un lot vendu ramenée avant sa vente : la vente reste, la correction se confirme
      // (`confirmerPeremption`, lu dans le corps brut : le schéma ne garde que les champs de la fiche).
      if (peremptionChange && lot.statut === 'vendu' && (corps as { confirmerPeremption?: unknown } | null)?.confirmerPeremption !== true) {
        const question = questionPeremptionAvantVente(peremptionCible, lot.dateVente)
        if (question) return { ok: false as const, response: NextResponse.json(
          { error: question, code: CODE_PEREMPTION_AVANT_VENTE, champ: 'datePeremption' }, { status: 409 },
        ) }
      }
      // Statut bio : le corps n'en porte jamais (schéma), il suit l'origine. Redatée
      // ou rattachée à une autre culture, la récolte reprend le calcul de la
      // création (planche de la culture, à la date de récolte) ; sinon le statut
      // figé reste (MAR-04, 2026-11-12, parité avec PUT /api/arbres/recoltes/[id]).
      let statutBioSnapshot: string | null | undefined
      // Vérifier les références après le verrou, dans le même état que l’écriture.
      if (cultureCible != null && (cultureCible !== lot.cultureId || especeCible !== lot.especeId || dateChange)) {
        const culture = await tx.culture.findUnique({
          where: { id: cultureCible, userId },
          select: {
            id: true, especeId: true, dateSemis: true, datePlantation: true, semisFait: true, plantationFaite: true, terminee: true, termineeLe: true,
            planche: { select: { statutBio: true, dateDebutConversion: true } },
          },
        })
        if (!culture) throw new ErreurCommerciale(`La culture #${cultureCible} n'existe pas`, 400)
        if (culture.especeId !== especeCible) return { ok: false as const, response: NextResponse.json(
          { error: `L'espèce de la récolte doit correspondre à l'espèce de la culture #${culture.id}`, champ: 'especeId' }, { status: 400 },
        ) }
        const refusDate = refusRecolteAvantDebut(culture, dateCible) ?? refusRecolteApresFin(culture, dateCible)
        if (refusDate) return { ok: false as const, response: NextResponse.json({ error: refusDate, champ: 'date' }, { status: 400 }) }
        if (cultureCible !== lot.cultureId || dateChange) {
          statutBioSnapshot = culture.planche
            ? snapshotStatutBio(culture.planche.statutBio, culture.planche.dateDebutConversion, dateCible)
            : null
        }
      }
      // Mis de côté pour une commande : rangé sous une autre espèce, le lot ne la sert plus ; moins lourd ou
      // daté autrement, la correction se confirme et la commande repasse « à préparer ». Après tous les
      // refus : une correction refusée ne change rien aux commandes.
      if (lot.statut === 'en_stock') {
        if (especeCible !== lot.especeId) {
          const attendue = await commandeQuiAttend(tx, userId, [recolteId])
          if (attendue) throw new ErreurCommerciale(messageLotReserve('Cette récolte', attendue.clientNom), 409)
          const document = await documentQuiPorte(tx, userId, 'recolte', recolteId)
          if (document) throw new ErreurCommerciale(messageLotDeDocument(document), 409)
        }
        const corriges = [
          { id: recolteId, quantite: data.quantite ?? undefined, ...(dateChange ? { date: data.date } : {}), ...(peremptionChange ? { datePeremption: data.datePeremption } : {}) },
          ...(dateChange ? autresParts.filter((p) => p.statut === 'en_stock').map((p) => ({ id: p.id, date: data.date })) : []),
        ]
        // Une note ou un poids revu à la hausse ne retire rien à personne : les commandes ne se lisent pas.
        const peutRetirer = dateChange || peremptionChange || (data.quantite != null && data.quantite < lot.quantite)
        const garde = peutRetirer ? await correctionDeLotsGardes(tx, userId, corriges) : null
        if (garde && (corps as { confirmerMisDeCote?: unknown } | null)?.confirmerMisDeCote !== true) {
          return { ok: false as const, response: NextResponse.json({ error: garde.question, code: CODE_STOCK_MIS_DE_COTE }, { status: 422 }) }
        }
        if (garde) { await rendreAPreparer(tx, userId, garde.caisses.ids); caissesARefaire = garde.caisses.clients }
      }
      // Lignée : rattachée à une autre culture ou à une autre espèce, une
      // récolte saisie laisse ses parts à la plus ancienne d'entre elles.
      const origineChange = cultureCible !== lot.cultureId || especeCible !== lot.especeId
      if (origineChange && lot.recolteOrigineId == null) await cederLaLignee(tx, userId, recolteId)
      else if (origineChange) {
        await suivreDansLesSaisies(tx, userId, lot.recolteOrigineId!, recolteId)
        await suivreLesBlocages(tx, userId, lot.recolteOrigineId!, recolteId)
      }
      const recolte = await tx.recolte.update({
        where: { id: recolteId },
        data: {
          ...data,
          ...INCREMENT_VERSION,
          ...(traceRedate ? { notes: avecTrace(data.notes !== undefined ? data.notes : lot.notes, traceRedate) } : {}),
          ...(statutBioSnapshot !== undefined ? { statutBioSnapshot } : {}),
          // Rattachée à une autre culture ou à une autre espèce, une part n'est
          // plus une part de la récolte d'origine : elle redevient une récolte.
          ...(lot.recolteOrigineId != null && origineChange ? { recolteOrigineId: null } : {}),
        },
        include: { espece: true, culture: true },
      })
      // Les autres parts de la même récolte prennent le même jour ; leur version avance, une fiche de
      // reliquat restée ouverte ne ramène pas l'ancien.
      if (autresParts.length && data.date) {
        const suite = { date: data.date, ...(statutBioSnapshot !== undefined ? { statutBioSnapshot } : {}), ...INCREMENT_VERSION }
        // Une part donnée ou consommée qui passe sous un délai garde la trace de cette correction, chacune dans ses notes.
        const tracees = traceDesParts ? autresParts.filter((p) => sorti(p.statut)) : []
        for (const part of tracees) {
          await tx.recolte.updateMany({ where: { userId, id: part.id }, data: { ...suite, notes: avecTrace(part.notes, traceDesParts!) } })
        }
        const autres = autresParts.filter((p) => !tracees.includes(p)).map((p) => p.id)
        if (autres.length) await tx.recolte.updateMany({ where: { userId, id: { in: autres } }, data: suite })
      }
      // Redatée ou rattachée, la récolte change ce que sa culture sait de sa
      // récolte. La culture qui la reçoit suit la règle d'une pesée saisie
      // (`recolte/creation`) ; celle qu'elle quitte, ou dont elle n'ouvre plus
      // la récolte, suit celle d'une pesée supprimée (fiches du 2026-12-31).
      const changeDeCulture = cultureCible !== lot.cultureId
      const premierePesee = async (cultureId: number) =>
        (await tx.recolte.findFirst({ where: { userId, cultureId }, orderBy: { date: 'asc' }, select: { date: true } }))?.date ?? null
      let cultureEcrite: Awaited<ReturnType<typeof tx.culture.update>> | null = null
      if (cultureCible != null && (changeDeCulture || dateChange)) {
        const etat = await tx.culture.findFirst({ where: { id: cultureCible, userId }, select: SELECT_ETAPES })
        if (etat) {
          // Reçue d'une autre culture : l'étape se coche, comme à la première pesée
          // saisie. Elle restait « à récolter » avec des kilos déjà rattachés.
          let ecritures: Prisma.CultureUpdateInput = changeDeCulture
            ? { ...(etat.recolteFaite ? {} : { recolteFaite: true }), ...ecrituresPassageAFait(etat, 'recolteFaite', dateCible) }
            : etat.recolteFaite ? ecrituresPassageAFait(etat, 'recolteFaite', dateCible) : {}
          // Redatée plus tard sur sa culture : si c'est elle qui datait le début
          // de récolte, il reprend le jour de la première pesée restante, ou le
          // plan s'il est antérieur. Il restait au jour d'une pesée disparue.
          if (!changeDeCulture && Object.keys(ecritures).length === 0) {
            ecritures = ecrituresApresRetraitRecolte(etat, lot.date, await premierePesee(cultureCible))
          }
          if (Object.keys(ecritures).length > 0) {
            cultureEcrite = await tx.culture.update({ where: { id: cultureCible }, data: { ...ecritures, ...INCREMENT_VERSION } })
          }
        }
      }
      // Culture quittée : comme après la suppression de cette pesée. S'il ne lui
      // reste aucune pesée, son étape reste telle quelle (même règle que la
      // suppression) : rien ne dit qui l'avait cochée, la décocher se fait sur sa fiche.
      if (changeDeCulture && lot.cultureId != null) {
        const etat = await tx.culture.findFirst({ where: { id: lot.cultureId, userId }, select: SELECT_ETAPES })
        const recalage = etat ? ecrituresApresRetraitRecolte(etat, lot.date, await premierePesee(lot.cultureId)) : {}
        if (Object.keys(recalage).length > 0) await tx.culture.update({ where: { id: lot.cultureId }, data: { ...recalage, ...INCREMENT_VERSION } })
      }
      if (cultureEcrite) return { ok: true as const, caissesARefaire, recolte: { ...recolte, culture: cultureEcrite } }
      return { ok: true as const, caissesARefaire, recolte }
    }, OPTIONS_TRANSACTION_CULTURE)
    if (!resultat.ok) return resultat.response
    invalidateKpi(userId)
    return NextResponse.json({ ...masquerReferentielsEmbarques(resultat.recolte, userId), ...(resultat.caissesARefaire.length ? { caissesARefaire: resultat.caissesARefaire } : {}) })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    const conflitStock = messageConflitStockCaisse(error)
    if (conflitStock) return NextResponse.json({ error: conflitStock }, { status: 409 })
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof FicheModifieeAilleurs) return error.reponse()
    if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('PUT /api/recoltes/[id] error:', error)
    return NextResponse.json({ error: 'Erreur lors de la mise à jour de la récolte' }, { status: 500 })
  }
}

// PATCH /api/recoltes/[id] - Vente et miroir comptable dans la même transaction.
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    const recolteId = Number((await params).id)
    if (!Number.isInteger(recolteId) || recolteId <= 0) return NextResponse.json({ error: 'ID de récolte invalide' }, { status: 400 })
    const body = await request.json()
    const lecture = lireVersionLue(body)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
    const userId = session!.user.id
    const resultat = await prisma.$transaction(async tx => {
      // Un changement de statut ou de date limite peut retirer le lot à une commande : même verrou que
      // l'enregistrement d'une préparation, pris avant celui du lot comme elle le fait, pour qu'une mise de
      // côté en cours soit vue par le contrôle.
      if (body?.statut !== undefined || body?.datePeremption !== undefined) await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`${userId}:affectations`}, 0))`
      // Relire TOUT l'état après le verrou : une vente concurrente peut avoir
      // changé statut, quantité et facture pendant l'attente.
      const existing = await verrouillerRecolteLibre(tx, userId, recolteId)
      const refuser = (error: string, status = 400, extras: Record<string, unknown> = {}) => ({
        ok: false as const, response: NextResponse.json({ error, ...extras }, { status }),
      })
      const statut = body.statut ?? existing.statut
      // « Annuler cette vente ? » ou « Remettre ce lot en stock ? » restée ouverte
      // pendant qu'un autre poste annulait la vente et revendait le lot, ou le
      // notait en perte : la réponse vaut pour l'état affiché, pas pour celui du
      // moment (fiche du 2026-12-31). Quel que soit le statut du moment : une
      // vente annulée ailleurs puis un lot noté en perte n'est pas non plus ce
      // que la question montrait. Sans empreinte (application, ancien écran),
      // rien ne change.
      if (body.statut === 'en_stock' && typeof body.vu === 'string'
        && body.vu !== vueVente({ statut: existing.statut, version: existing.version, clientId: existing.clientId, clientNom: existing.clientNom,
          dateVente: existing.dateVente, montant: existing.prixTotal, factureId: existing.factureId })) {
        return refuser(messageFicheChangee(existing.statut === 'vendu' ? 'Cette vente' : 'Ce lot', 'annulé'), 409, { code: CODE_FICHE_CHANGEE })
      }
      // Fenêtre « Vendre » ou « Sortir du stock » restée ouverte pendant qu'un autre poste corrigeait le lot : à
      // poids égal, les radis affichés étaient devenus des poireaux, et la vente passait (fiche du 2027-01-01).
      // Un lot déjà sorti du stock a son propre refus, plus bas.
      const sortDuStock = body.statut === 'vendu' || estSortieRecolte(body.statut)
      if (sortDuStock && existing.statut === 'en_stock' && versionFichePerimee(lecture.version, existing)) {
        const variete = existing.culture?.variete
        const lot = `${existing.espece.nom ?? existing.espece.id}${variete ? ` (${variete.nom ?? variete.id})` : ''}, ${formatQuantite(existing.quantite, (existing.unite ?? 'kg') as UniteQuantite)}, récolté le ${jourSortie(existing.date).split('-').reverse().join('/')}`
        return refuser(messageLotChange(lot, body.statut === 'vendu' ? 'vendu' : 'sorti'), 409, { code: CODE_LOT_CHANGE, versionActuelle: existing.version })
      }
      const effectif = {
        ...body, statut,
        ...Object.fromEntries(['prixKg','prixTotal','dateVente','clientId','clientNom'].map(champ => [
          champ, body[champ] !== undefined ? body[champ] : existing[champ as keyof typeof existing],
        ])),
      }
      const validation = recoltePatchSchema.safeParse(effectif)
      if (!validation.success) return refuser('Données invalides', 400, { details: validation.error.flatten() })
      const donnees = validation.data
      if (donnees.quantiteVendue != null && (body.statut !== 'vendu' || existing.statut !== 'en_stock')) {
        return refuser('Ce lot est déjà sorti du stock ou ne fait pas l’objet d’une vente. Actualisez les récoltes.', 409)
      }
      const quantiteVendue = quantiteDuLot(donnees.quantiteVendue ?? existing.quantite, existing.quantite)
      if (quantiteVendue > existing.quantite) {
        return refuser('La quantité vendue dépasse la quantité disponible du lot.', 400, { champ: 'quantiteVendue' })
      }
      // Sortie hors vente (perte, consommation personnelle, don) : en tout ou
      // partie, à son jour. Seul un lot en stock sort ; un lot déjà sorti se
      // remet d'abord en stock.
      const nouvelleSortie = estSortieRecolte(body.statut) && existing.statut !== body.statut
      if ((donnees.quantiteSortie != null || donnees.dateSortie != null) && !nouvelleSortie) {
        return refuser('La quantité et le jour de sortie ne valent que pour une perte, une consommation personnelle ou un don.', 400)
      }
      // Écart d'inventaire : seul un comptage l'écrit, seul un nouveau comptage le corrige.
      if ((existing.statut === STATUT_ECART_INVENTAIRE && body.statut !== undefined && body.statut !== existing.statut)
        || (body.statut === STATUT_ECART_INVENTAIRE && existing.statut !== STATUT_ECART_INVENTAIRE)) {
        return refuser(MESSAGE_ECART_INVENTAIRE, 409)
      }
      // Lot pris par une sortie de Consommations : elle seule le rend au stock.
      if (existing.consommationId != null && body.statut !== undefined && body.statut !== existing.statut) {
        return refuser(MESSAGE_SORTIE_CONSOMMATION, 409)
      }
      if (nouvelleSortie && existing.statut !== 'en_stock') {
        return refuser('Ce lot est déjà sorti du stock. Actualisez les récoltes.', 409)
      }
      // Même règle dans l'autre sens : une perte ou un don ne devient pas une
      // vente sans repasser par le stock (sinon le motif d'origine se perd).
      if (body.statut === 'vendu' && estSortieRecolte(existing.statut)) {
        return refuser('Remettez ce lot en stock avant de le vendre.', 409)
      }
      const sortie = nouvelleSortie ? preparerSortieLot(existing, donnees) : null
      if (sortie && !sortie.ok) return refuser(sortie.error, 400, { champ: sortie.champ })
      if (statut === 'vendu' && (existing.unite ?? 'kg') !== 'kg' && !Number.isInteger(quantiteVendue)) {
        return refuser(`Un nombre entier de ${libelleUniteQuantite(existing.unite as UniteQuantite, 2)} est attendu.`, 400, { champ: 'quantiteVendue' })
      }
      // Une part de lot se vend au gramme près, comme une sortie ; le lot entier
      // part tel qu'il est, quelle que soit sa précision d'origine.
      if (statut === 'vendu' && quantiteVendue !== existing.quantite && !estAuMillieme(quantiteVendue)) {
        return refuser(MESSAGE_PRECISION_LOT, 400, { champ: 'quantiteVendue' })
      }
      const reliquat = sortie?.ok ? sortie.reliquat
        : statut === 'vendu' && existing.statut === 'en_stock' ? retirerDuStock(existing.quantite, quantiteVendue) : 0
      // Vente ou sortie depuis Récoltes : comme une livraison, elle ne prend ce qui est mis de côté pour une
      // commande que sur confirmation. Les 10 kg d'un lot dont 6 kg attendaient une commande prête partaient
      // au marché sans un mot (fiche du 2026-12-31). Lu après le verrou du lot, qui attend une préparation en
      // cours d'enregistrement ; confirmée, la sortie rend « à préparer » les commandes qu'elle entame, mais
      // seulement une fois tous les refus passés : lues ici, écrites avec la sortie.
      let caissesARefaire: CaissesARefaire = { ids: [], clients: [] }
      const quantitePrise = existing.statut !== 'en_stock' ? 0 : sortie?.ok ? existing.quantite - sortie.reliquat : statut === 'vendu' ? quantiteVendue : 0
      if (quantitePrise > 0) {
        const prises = [{ articleStockType: 'recolte', articleStockId: String(recolteId), quantite: quantitePrise }]
        try {
          await controlerMisDeCote(tx, userId, prises, { confirme: body.confirmerMisDeCote === true })
        } catch (e) {
          if (!(e instanceof ErreurStockMisDeCote)) throw e
          return refuser(e.message, 422, { code: e.code })
        }
        if (body.confirmerMisDeCote === true) caissesARefaire = await lireCaissesARefaire(tx, userId, prises)
      }
      // Le nom enregistré sur la vente est celui de la fiche choisie, comme sur
      // la facture : une fiche renommée pendant la saisie donnait « A » dans la
      // liste des lots vendus et « B » sur la pièce (fiche du 2026-12-31). Jugé
      // quand la requête choisit le client d'une vente ; corriger une vente déjà
      // faite au même client ne rejuge pas son nom.
      let nomFicheClient: string | null = null
      if (donnees.clientId != null) {
        const client = await tx.client.findFirst({ where: { id: donnees.clientId, userId }, select: { id: true, nom: true } })
        if (!client) return refuser('Client introuvable', 400, { champ: 'clientId' })
        if (body.clientId != null && !(existing.statut === 'vendu' && existing.clientId === donnees.clientId)) {
          if (typeof body.clientNom === 'string' && body.clientNom.trim() && normaliserNomClient(body.clientNom) !== normaliserNomClient(client.nom)) {
            return refuser(`La fiche de ce client s’appelle maintenant « ${client.nom} ». Rien n’est enregistré. Vérifiez l’acheteur, puis validez à nouveau.`,
              409, { champ: 'clientId', code: 'CLIENT_CHANGE', clientNomActuel: client.nom })
          }
          nomFicheClient = client.nom
          donnees.clientNom = client.nom
        }
      }
      if (donnees.creerFacture && existing.factureId) return refuser('Cette récolte est déjà facturée', 409, { factureId: existing.factureId })
      // Mise en vente (passage à « vendu ») : refusée tant qu'un délai avant
      // récolte légal court sur ce lot ; un rappel informatif accompagne la
      // vente sans l'empêcher. Corriger une vente déjà faite n'est pas rejugé.
      let dar = null
      if (statut === 'vendu' && existing.statut !== 'vendu') {
        // Lot d'inventaire : ni planche ni traitement connus, aucun délai à juger.
        const plancheId = existing.culture?.plancheId ?? null
        const planche = plancheId ? await tx.planche.findFirst({ where: { id: plancheId, userId }, select: { parcelleGeoId: true } }) : null
        dar = await verdictDarLegume(tx, userId, { id: recolteId, cultureId: existing.cultureId, plancheId, parcelleId: planche?.parcelleGeoId ?? null, date: existing.date }, { le: donnees.dateVente ?? new Date() })
        if (dar.niveau === 'bloquant') return { ok: false as const, response: NextResponse.json(corpsRefusDar(new ErreurDarEnCours(dar)), { status: 409 }) }
      }
      const blocage = ['consomme', 'don'].includes(String(statut)) && existing.statut === 'en_stock' ? await refusSortieBloquee(tx, userId, 'recolte', recolteId, sortie?.ok ? sortie.date : null) : null
      if (blocage) return refuser(blocage, 409, { code: CODE_LOT_BLOQUE })
      // Fiche du 2026-12-31 : la vente d'un lot pesé pendant un délai avant
      // récolte est refusée, son don passait sans un mot depuis l'écran voisin.
      // Donner ou consommer reste la décision de la ferme, mais prise en le
      // sachant : le délai est montré, la sortie ne s'enregistre qu'une fois
      // confirmée, et la confirmation reste écrite sur le lot. Une perte ou une
      // destruction se note sans cela.
      let traceDar: string | null = null
      if ((statut === 'consomme' || statut === 'don') && existing.statut === 'en_stock') {
        const plancheId = existing.culture?.plancheId ?? null
        const planche = plancheId ? await tx.planche.findFirst({ where: { id: plancheId, userId }, select: { parcelleGeoId: true } }) : null
        const verdict = await verdictDarLegume(tx, userId, { id: recolteId, cultureId: existing.cultureId, plancheId, parcelleId: planche?.parcelleGeoId ?? null, date: existing.date })
        if (verdict.traitements.length > 0) {
          // La confirmation vaut pour les délais montrés : un traitement ajouté entre-temps, elle se redemande.
          if (body.confirmerDar !== true || body.darVu !== vueDelais(verdict)) return refuser(messageDarAConfirmer(statut, verdict), 409, { code: CODE_DAR_A_CONFIRMER, traitements: verdict.traitements, darVu: vueDelais(verdict) })
          traceDar = traceSortieSousDar(statut, verdict, new Date())
        }
      }
      if (body.datePeremption !== undefined && jourCivilStocke(donnees.datePeremption) !== jourCivilStocke(existing.datePeremption)) {
        const refusPeremption = refusPeremptionAvantRecolte(existing.date, donnees.datePeremption)
        if (refusPeremption) return refuser(refusPeremption, 400, { champ: 'datePeremption' })
        // Même question que la fiche du lot (PUT) : ramenée avant la vente d'un lot vendu, elle se confirme.
        if (existing.statut === 'vendu' && body.confirmerPeremption !== true) {
          const question = questionPeremptionAvantVente(donnees.datePeremption, existing.dateVente)
          if (question) return refuser(question, 409, { code: CODE_PEREMPTION_AVANT_VENTE, champ: 'datePeremption' })
        }
        // Ramenée avant une livraison qui attend ce lot en caisse, même question aussi : la commande restait
        // « Prête » avec un lot que sa date ne permettait plus de livrer (fiche du 2027-01-01).
        if (existing.statut === 'en_stock' && statut === 'en_stock') {
          const garde = await correctionDeLotsGardes(tx, userId, [{ id: recolteId, datePeremption: donnees.datePeremption }])
          if (garde && body.confirmerMisDeCote !== true) return refuser(garde.question, 422, { code: CODE_STOCK_MIS_DE_COTE })
          if (garde) caissesARefaire = garde.caisses
        }
      }
      // Revue du 2026-12-19 : le jour de la vente se saisit (une vente de la
      // veille saisie le 1er tombait dans le mois suivant) et se borne comme
      // une sortie : pas avant la récolte du lot, pas dans le futur. Le jour
      // même garde l'instant présent, un autre jour est stocké à minuit UTC.
      // Jugé pour une vente nouvelle ou un jour changé seulement.
      let dateVenteRetenue = donnees.dateVente ?? null
      /** Vente déjà notée dont le jour change : jugée à son nouveau jour, comme une vente nouvelle. */
      let venteRedatee = false
      if (statut === 'vendu' && body.dateVente != null && donnees.dateVente) {
        const jourVente = jourSortie(donnees.dateVente)
        if (existing.statut === 'vendu' && existing.dateVente && jourSortie(existing.dateVente) === jourVente) {
          dateVenteRetenue = existing.dateVente
        } else {
          if (jourVente < jourSortie(existing.date)) {
            return refuser('La vente ne peut pas être antérieure à la récolte du lot.', 400, { champ: 'dateVente' })
          }
          if (jourVente > lendemain(dateIsoFacture(new Date()))) {
            return refuser('Une vente réelle ne peut pas être datée dans le futur.', 400, { champ: 'dateVente' })
          }
          dateVenteRetenue = instantSortie(jourVente)
          // Vente déjà notée dont on change le jour : le blocage du lot se relit
          // à sa nouvelle date, comme pour une vente nouvelle. Une vente du 28
          // ne se redate pas au 30 sous un blocage du 29 ; la ramener avant le
          // blocage reste permis (fiche du 2026-12-31, même règle qu'au verger).
          if (existing.statut === 'vendu') {
            venteRedatee = true
            const bloque = (await chargerBlocages(tx, userId, 'recolte', [recolteId], { le: dateVenteRetenue })).get(recolteId)
            if (bloque) return refuser(`Date de vente refusée. ${messageBlocage(bloque)}`, 409, { champ: 'dateVente', code: CODE_LOT_BLOQUE })
          }
        }
      }
      // Revue du 2026-12-24 : la publication refusait un lot périmé, la vente
      // directe l'acceptait. Comparé au jour de la vente, pas à celui de la
      // saisie. Comme le délai avant récolte, une vente déjà faite n'est pas
      // rejugée quand on la corrige, sauf si son jour change : périmé le 29, le lot
      // vendu le 28 ne se redate pas au 30, que la vente directe refuse.
      if (statut === 'vendu' && (existing.statut !== 'vendu' || venteRedatee)) {
        const peremption = body.datePeremption !== undefined ? donnees.datePeremption : existing.datePeremption
        const refusPerime = refusVentePeremption(peremption, dateVenteRetenue ?? new Date())
        if (refusPerime) return refuser(refusPerime, 409, { champ: 'dateVente', code: CODE_RECOLTE_PERIMEE })
      }
      const updateData: Record<string, unknown> = {}
      for (const champ of ['statut','dateVente','prixKg','prixTotal','clientId','clientNom','datePeremption','notes'] as const) {
        if (body[champ] !== undefined) updateData[champ] = donnees[champ]
      }
      if (nomFicheClient !== null) updateData.clientNom = nomFicheClient
      if (updateData.dateVente !== undefined && statut === 'vendu') updateData.dateVente = dateVenteRetenue
      let prixTotal: number | null = null
      let prixKg: number | null = null
      if (statut === 'vendu') {
        // Un prix unitaire seul est une vente complète aussi pour TVA/FEC.
        // Une correction du PU recalcule le total ; un total seul déduit le PU.
        // D394 — le total s'enregistre au centime (2,5 × 4,27 = 10,68, pas
        // 10,675) : l'écran, la recette et le FEC lisent le même montant.
        // Au franc en francs Pacifique (FB-GVJI13), sauf une vente déjà enregistrée
        // dont le prix ne change pas : corriger sa note ne touche pas son montant.
        const prixInchange = existing.statut === 'vendu' && existing.prixTotal != null && body.prixTotal == null && body.prixKg == null && !(reliquat > 0)
        const devise = prixInchange ? null : await deviseDeLaVente(userId, existing.statut === 'vendu' ? { sourceType: 'recolte', id: recolteId, factureId: existing.factureId } : null)
        const totalRecu = body.prixTotal != null ? donnees.prixTotal
          : body.prixKg != null || existing.prixTotal == null || reliquat > 0 ? null : existing.prixTotal
        prixTotal = totalDeVente(quantiteVendue, totalRecu, body.prixTotal != null && body.prixKg == null ? null : donnees.prixKg, devise)
        prixKg = body.prixKg != null ? donnees.prixKg! : body.prixTotal != null
          ? prixUnitaireDuMontant(quantiteVendue, prixTotal, existing.prixKg, devise) : existing.prixKg ?? prixTotal / quantiteVendue
        if (!(Number.isFinite(prixTotal) && prixTotal > 0 && Number.isFinite(prixKg) && prixKg > 0)) {
          return refuser('Indiquez un montant de vente strictement positif.', 400, { champ: 'prixTotal' })
        }
        if (!prixInchange && arrondiDevise(quantiteVendue * prixKg, devise) !== prixTotal) {
          return refuser('Le prix total doit correspondre à la quantité vendue multipliée par le prix unitaire.', 400, { champ: 'prixTotal' })
        }
        Object.assign(updateData, { prixTotal, prixKg })
        if (existing.factureId && (
          prixTotal !== existing.prixTotal || prixKg !== existing.prixKg ||
          dateVenteRetenue?.getTime() !== existing.dateVente?.getTime() ||
          donnees.clientId !== existing.clientId || donnees.clientNom !== existing.clientNom
        )) return refuser('Cette vente est facturée : régularisez sa facture par un avoir avant de corriger les montants ou le client.', 409)
      }
      if (existing.factureId && existing.statut === 'vendu' && statut !== 'vendu') {
        const annulation = await annulerFactureLiee(tx, userId, existing.factureId, body.prudent === true)
        if (!annulation.ok) return refuser(annulation.raison, 409)
        await garderClassementFacture(tx, userId, existing.factureId, { articleStockType: 'recolte', articleStockId: String(recolteId), categorieComptable: 'legumes', atelier: 'potager' })
        updateData.factureId = null
      }
      if (statut === 'vendu' && donnees.creerFacture) {
        // Même ventilation que la vente directe, l'aide CA3 et le FEC (FB-E1G6DS).
        const { montantHT: totalHT, montantTVA: totalTVA } = ventilerTTC(prixTotal!, 5.5)
        const espece = existing.espece.nom ?? existing.espece.id
        const variete = existing.culture?.variete
        const description = `${espece}${variete ? ` - ${variete.nom ?? variete.id}` : ''}`
        const suivi = await tx.venteManuelle.findFirst({
          where: { userId, auto: true, sourceType: 'recolte', sourceId: recolteId },
          select: { paye: true, modeReglement: true },
        })
        const facture = await creerFacture(tx, {
          userId, type: 'facture', neeDUneVente: true, clientId: donnees.clientId, clientNom: donnees.clientNom ?? undefined,
          objet: `Vente de ${description}`, totalHT, totalTVA, totalTTC: prixTotal!,
          statut: suivi?.paye === false ? 'emise' : 'payee',
          datePaiement: suivi?.paye === false ? null : dateVenteRetenue,
          jourVente: dateVenteRetenue,
          // La facture garde sa date d'émission (aujourd'hui) ; le jour réel
          // de la vente, s'il diffère, est sa date de livraison.
          ...(dateVenteRetenue && jourSortie(dateVenteRetenue) !== dateIsoFacture(new Date()) ? { dateLivraison: dateVenteRetenue } : {}),
          modePaiement: modePaiementDepuisReglement(suivi?.modeReglement),
          lignes: [{ description, quantite: quantiteVendue,
            unite: libelleUniteQuantite((existing.unite ?? 'kg') as UniteQuantite, 1),
            prixUnitaire: prixKg! / 1.055, tauxTVA: 5.5,
            montantHT: totalHT, montantTVA: totalTVA, montantTTC: prixTotal!,
            statutBio: existing.statutBioSnapshot,
            articleStockType: 'recolte', articleStockId: String(recolteId), categorieComptable: 'legumes', atelier: 'potager',
          }],
        })
        updateData.factureId = facture.id
        // Facturée après coup : la vente prend le nom que porte sa facture (fiche du client renommée depuis).
        if (donnees.clientId != null && typeof facture.clientNom === 'string') updateData.clientNom = facture.clientNom
      }
      if (sortie?.ok) {
        updateData.dateSortie = sortie.date
        // La note de la sortie s'ajoute à celle du lot au lieu de l'effacer.
        if (typeof donnees.notes === 'string' && donnees.notes && existing.notes) {
          updateData.notes = `${existing.notes} · ${donnees.notes}`.slice(0, 5000)
        }
        // La confirmation d'une sortie sous délai garde sa place : ce sont les notes, si elles débordent, qui cèdent la leur.
        if (traceDar) updateData.notes = avecTrace(typeof updateData.notes === 'string' ? updateData.notes : existing.notes, traceDar)
      }
      // Remis en stock ou vendu : le jour de sortie ne décrit plus le lot.
      else if (body.statut !== undefined && !estSortieRecolte(statut)) updateData.dateSortie = null
      // La confirmation d'un don ou d'une consommation sous délai ne décrit plus un lot remis en stock.
      if (statut === 'en_stock' && (existing.statut === 'don' || existing.statut === 'consomme')) {
        const notes = typeof updateData.notes === 'string' ? updateData.notes : existing.notes
        const sans = sansTraceSortie(notes)
        if (sans !== (notes ?? null)) updateData.notes = sans
      }
      if (reliquat > 0) {
        updateData.quantite = sortie?.ok ? sortie.quantite : quantiteVendue
        const reste = await tx.recolte.create({ data: {
          userId, especeId: existing.especeId, cultureId: existing.cultureId,
          // Même instant de saisie que le lot : le reste d'un lot compté reste compté.
          date: existing.date, createdAt: existing.createdAt, quantite: reliquat, unite: existing.unite, statut: 'en_stock',
          // Lignée : le reliquat est une part de la récolte saisie, pas une récolte de plus.
          recolteOrigineId: existing.recolteOrigineId ?? existing.id,
          datePeremption: existing.datePeremption, statutBioSnapshot: existing.statutBioSnapshot,
          // Le reste d'une sortie garde la note du lot : c'est le même produit.
          notes: sortie?.ok ? existing.notes ?? `Reliquat de la récolte #${recolteId}` : `Reliquat non vendu de la récolte #${recolteId}`,
        } })
        // Mis de côté pour une commande : c'est le reste qui l'attend, pas la part partie.
        await tx.affectationCommande.updateMany({ where: { recolteId, commande: { userId, statut: { in: ['a_confirmer', 'confirmee'] } } }, data: { recolteId: reste.id } })
      }
      // Plus aucun refus ne suit : les commandes que cette sortie entame repassent « à préparer ».
      await rendreAPreparer(tx, userId, caissesARefaire.ids)
      // Une vente ou une sortie partielle change la quantité de la fiche : sa
      // version avance. Le statut, le prix et le client seuls ne la touchent pas.
      const recolte = await tx.recolte.update({ where: { id: recolteId }, data: avecVersionSiFiche(updateData, CHAMPS_HORS_FICHE.recolte),
        include: { espece: { include: { famille: true } }, culture: { include: { variete: true, planche: true } } },
      })
      if (statut === 'vendu') await createVenteFromRecolte(userId, recolte, tx)
      else if (existing.statut === 'vendu') await deleteAutoEntry('recolte', recolteId, 'vente', userId, tx)
      return { ok: true as const, recolte, avertissementsDar: dar?.rappels, caissesARefaire: caissesARefaire.clients }
    })
    if (!resultat.ok) return resultat.response
    invalidateKpi(userId)
    return NextResponse.json({ ...masquerReferentielsEmbarques(resultat.recolte, userId), ...(resultat.avertissementsDar ? { avertissementsDar: resultat.avertissementsDar } : {}), ...(resultat.caissesARefaire.length ? { caissesARefaire: resultat.caissesARefaire } : {}) })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    const conflitStock = messageConflitStockCaisse(error)
    if (conflitStock) return NextResponse.json({ error: conflitStock }, { status: 409 })
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message }, { status: error.status })
    if (String(error).includes('STOCK_COMMERCIAL_LIE')) return NextResponse.json({ error: 'Ce lot vient d’être lié à un document commercial. Actualisez les stocks.' }, { status: 409 })
    console.error('PATCH /api/recoltes/[id] error:', error)
    return NextResponse.json({ error: 'La modification de la récolte et de sa vente n’a pas été enregistrée.' }, { status: 500 })
  }
}

// DELETE /api/recoltes/[id] : source, facture et miroir réussissent ensemble.
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  try {
    const recolteId = Number((await params).id)
    if (!Number.isInteger(recolteId) || recolteId <= 0) return NextResponse.json({ error: 'ID de récolte invalide' }, { status: 400 })
    const userId = session!.user.id
    // Une application annule sa saisie : jamais avec la vente faite à l'écran entre-temps.
    const prudent = new URL(request.url).searchParams.get('prudent') === '1'
    const resultat = await prisma.$transaction(async tx => {
      // Même ordre de verrous que la modification : la culture, puis le lot.
      const apercu = await tx.recolte.findFirst({ where: { id: recolteId, userId }, select: { cultureId: true } })
      if (apercu?.cultureId != null) await verrouillerCultures(tx, userId, [apercu.cultureId], 'sansCle')
      const recolte = await verrouillerRecolteLibre(tx, userId, recolteId)
      if (recolte.consommationId != null) throw new ErreurCommerciale(MESSAGE_SORTIE_CONSOMMATION, 409)
      if (recolte.cultureId == null) throw new ErreurCommerciale(MESSAGE_LOT_INVENTAIRE, 409)
      if (recolte.statut === STATUT_ECART_INVENTAIRE) throw new ErreurCommerciale(MESSAGE_ECART_INVENTAIRE, 409)
      if (prudent && recolte.statut !== 'en_stock') throw new ErreurCommerciale(MESSAGE_PLUS_EN_STOCK, 409)
      const attendue = await tx.commandeClient.findFirst({ where: { userId, statut: { in: ['a_confirmer', 'confirmee'] }, affectations: { some: { recolteId } } }, select: { clientNom: true } })
      if (attendue) throw new ErreurCommerciale(`Ce lot est mis de côté pour la commande de ${attendue.clientNom}. Retirez-le d’abord de la feuille « Préparer les livraisons ».`, 409)
      // L'écran supprime aussi une récolte vendue, avec sa recette, mais seulement
      // s'il la montrait vendue : une question restée ouverte n'efface pas la
      // vente faite entre-temps (fiche du 2026-12-27).
      if (etatVu(request) === null ? recolte.statut !== 'en_stock' : etatVuPerime(request, vueRecolte(recolte))) {
        throw new ErreurCommerciale(etatVu(request) === null ? MESSAGE_PLUS_EN_STOCK : messageFicheChangee('Cette récolte'), 409)
      }
      if (recolte.factureId) {
        const liee = await annulerFactureLiee(tx, userId, recolte.factureId)
        if (!liee.ok) return liee
        await garderClassementFacture(tx, userId, recolte.factureId, { articleStockType: 'recolte', articleStockId: String(recolteId), categorieComptable: 'legumes', atelier: 'potager' })
      }
      await deleteAutoEntry('recolte', recolteId, 'vente', userId, tx)
      // Lignée : la part la plus ancienne devient la récolte saisie des autres.
      await cederLaLignee(tx, userId, recolteId, true)
      await tx.recolte.delete({ where: { id: recolteId } })
      // La pesée n'existe plus : sa clé de création ne doit plus rendre sa réponse.
      await oublierCreationDe(tx, userId, '/api/recoltes', recolteId)
      // La pesée supprimée datait peut-être le début de récolte de sa culture
      // (saisie par erreur) : la culture reprend le jour de la première pesée
      // restante, ou son plan s'il est antérieur.
      if (recolte.cultureId === apercu?.cultureId) {
        const etat = await tx.culture.findFirst({
          where: { id: recolte.cultureId, userId },
          select: SELECT_ETAPES,
        })
        if (etat?.recolteFaite && etat.dateRecolte && etat.dateRecoltePlan
          && jourCivilLocal(etat.dateRecolte) === jourCivilLocal(recolte.date)) {
          const premiere = await tx.recolte.findFirst({
            where: { userId, cultureId: recolte.cultureId },
            orderBy: { date: 'asc' },
            select: { date: true },
          })
          const recalage = ecrituresApresRetraitRecolte(etat, recolte.date, premiere?.date ?? null)
          if (Object.keys(recalage).length > 0) {
            await tx.culture.update({ where: { id: recolte.cultureId }, data: { ...recalage, ...INCREMENT_VERSION } })
          }
        }
      }
      return { ok: true as const }
    }, OPTIONS_TRANSACTION_CULTURE)
    if (!resultat.ok) return NextResponse.json({ error: resultat.raison }, { status: 409 })
    invalidateKpi(userId)
    return NextResponse.json({ success: true, deleted: recolteId })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    const conflitStock = messageConflitStockCaisse(error)
    if (conflitStock) return NextResponse.json({ error: conflitStock }, { status: 409 })
    if (error instanceof ErreurReglement) return NextResponse.json({ error: error.message }, { status: error.status })
    if (error instanceof ErreurCommerciale) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('DELETE /api/recoltes/[id] error:', error)
    return NextResponse.json({ error: 'La suppression de la récolte et de sa vente n’a pas été enregistrée.' }, { status: 500 })
  }
}
