/**
 * API Production d'œufs
 * GET /api/elevage/production-oeufs - Liste des productions
 * POST /api/elevage/production-oeufs - Enregistrer une production
 * PATCH /api/elevage/production-oeufs - Modifier une production
 */

import { messageConflitStockCaisse } from '@/lib/caisse/conflit-stock'
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { lireAnnee } from '@/lib/api/annee'
import { PLAFOND_LISTE } from '@/lib/api/plafond-liste'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION, lireVersionLue, versionFichePerimee } from '@/lib/api/version-fiche'
import { CODE_FICHE_CHANGEE, etatVuPerime, messageFicheChangee, vueVersion } from '@/lib/api/etat-vu'
import { productionOeufsSchema } from '@/lib/validations/elevage-production-oeufs'
import { seuilCollecteMaxJour } from '@/lib/elevage/taux-ponte'
import { reconstituerEffectifsLots } from '@/lib/elevage/effectif'
import { tetesDuLotLe } from '@/lib/elevage/effectif-au-jour.server'
import { refuserAvantEntree } from '@/lib/elevage/avant-entree.server'
import { ErreurElevage } from '@/lib/elevage/erreurs'
import { jourChange } from '@/lib/elevage/chronologie'
import { Prisma } from '@prisma/client'
import { finJourLivraison } from '@/lib/commercial/dates-stock'
import { refusModificationCollecteEntamee } from '@/lib/elevage/stock-oeufs'
import { bornesPeriode } from '@/lib/api/dates-filtre'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'

class CollecteEntameeError extends Error {}
/** La collecte n'est plus celle que la question de suppression montrait. */
class CollecteChangeeError extends Error {}
class CollecteDisparueError extends Error {}
/** Casses et œufs souillés supérieurs à la collecte : saisie invalide, pas un conflit de stock. */
class DeclassesSuperieursError extends Error {}
class CollecteIntrouvableError extends Error {}

/** Bornes [jour ; lendemain[ d'une collecte, pour chercher une collecte du même jour. */
function bornesJourCollecte(date: Date | string) {
  const debut = new Date(date)
  debut.setHours(0, 0, 0, 0)
  const fin = new Date(debut)
  fin.setDate(fin.getDate() + 1)
  return { gte: debut, lt: fin }
}

function refusDoublonCollecte(existant: { id: number; quantite: number }, date: Date | string) {
  const jour = bornesJourCollecte(date).gte.toLocaleDateString('fr-FR')
  return NextResponse.json(
    {
      error: 'Collecte déjà saisie',
      code: 'DOUBLON_DATE_LOT',
      details: {
        idExistant: existant.id,
        quantiteExistante: existant.quantite,
        dateLue: jour,
        message: `Une collecte de ${existant.quantite} œufs existe déjà sur ce lot pour le ${jour}. Confirmer pour ajouter une 2e ligne (ex. 2 passages dans la journée), sinon modifiez la ligne existante.`,
      },
    },
    { status: 422 },
  )
}

const COLLECTE = 'Collecte d’œufs'

const LOT_PLAFOND_SELECT = {
  id: true,
  quantiteInitiale: true,
  quantiteActuelle: true,
  statut: true,
  nom: true,
  especeAnimale: { select: { nom: true } },
} satisfies Prisma.LotAnimauxSelect
type LotPlafond = Prisma.LotAnimauxGetPayload<{ select: typeof LOT_PLAFOND_SELECT }>

/** Champs scalaires d'une collecte modifiables par le PATCH. */
type ProductionOeufModif = {
  date?: Date
  quantite?: number
  casses?: number
  sales?: number
  calibre?: string | null
  notes?: string | null
  lotId?: number | null
  animalId?: number | null
}

/**
 * BUG #2 (audit Julien 15/05/2026) — plafond de ponte plausible d'une collecte
 * de lot : refus 422 `COLLECTE_OVER_SEUIL` si quantite > effectif × marge
 * d'espèce (`seuilCollecteMaxJour`). Règle unique du POST et du PATCH (revue
 * 2026-10-20 : le PATCH n'appliquait aucun plafond). L'appelant lève la garde
 * sur `overrideCoherence`.
 *
 * Revue 2026-10-20 — le plafond se calcule sur l'effectif reconstitué du lot
 * (celui de l'écran Lots et de l'aide à la saisie), pas sur le compteur stocké
 * `quantiteActuelle`, qui dérive : la mort d'une fiche nominative rattachée ne
 * le décrémente pas (lot démo 71 : 5 contre 4). `seuilCollecteMaxJour` rend
 * null pour un effectif nul : pas de plafond.
 *
 * QA cmy7okwdr — une collecte saisie en retard se juge sur les têtes présentes
 * ce jour-là : des poules vendues depuis avaient bien pondu.
 */
async function refusCollecteHorsPlafond(
  userId: string,
  lot: LotPlafond,
  quantite: number,
  date: Date,
): Promise<NextResponse | null> {
  const effectif = await tetesDuLotLe(userId, lot.id, date)
    ?? (await reconstituerEffectifsLots(userId, [lot])).get(lot.id)?.effectifCalcule ?? lot.quantiteActuelle
  const seuil = seuilCollecteMaxJour(effectif, lot.especeAnimale?.nom ?? null)
  if (seuil == null || quantite <= seuil) return null
  return NextResponse.json(
    {
      error: 'Saisie incohérente',
      code: 'COLLECTE_OVER_SEUIL',
      details: {
        quantite,
        seuilMax: seuil,
        effectif,
        espece: lot.especeAnimale?.nom ?? null,
        lotNom: lot.nom,
        message: `${effectif} ${lot.especeAnimale?.nom ?? 'pondeuse(s)'} ne peuvent pas pondre ${quantite} œufs en 1 jour (plafond plausible ≈ ${seuil}). Confirmer pour forcer la saisie.`,
      },
    },
    { status: 422 }
  )
}

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const lotId = searchParams.get('lotId')
    const animalId = searchParams.get('animalId')
    const dateDebut = searchParams.get('dateDebut')
    const dateFin = searchParams.get('dateFin')
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '100') || 100, 1), PLAFOND_LISTE)
    const { annee, bornes } = lireAnnee(searchParams)

    const date: Prisma.DateTimeFilter = { ...bornes, ...bornesPeriode(dateDebut, dateFin) }
    const where: Prisma.ProductionOeufWhereInput = { userId: session.user.id, date }
    if (lotId) where.lotId = parseInt(lotId)
    if (animalId) where.animalId = parseInt(animalId)

    const productions = await prisma.productionOeuf.findMany({
      where,
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: limit,
      include: {
        lot: {
          select: { id: true, nom: true },
        },
        animal: {
          select: { id: true, nom: true, identifiant: true },
        },
      },
    })

    // Stats agrégées
    const stats = await prisma.productionOeuf.aggregate({
      // Les lignes futures restent dans la liste pour être corrigées, comme
      // dans l'alerte du stock, mais ne constituent pas une production acquise.
      where: { ...where, date: { ...date, lte: new Date(Math.min(
        (date.lte as Date | undefined)?.getTime() ?? Infinity, finJourLivraison(new Date()).getTime(),
      )) } },
      _sum: {
        quantite: true,
        casses: true,
        sales: true,
      },
      _count: true,
    })

    return NextResponse.json({
      data: productions,
      stats: {
        total: stats._sum.quantite || 0,
        casses: stats._sum.casses || 0,
        sales: stats._sum.sales || 0,
        nbEnregistrements: stats._count,
      },
      meta: {
        year: annee,
        total: productions.length < limit ? productions.length : await prisma.productionOeuf.count({ where }),
        affiches: productions.length,
      },
    })
  } catch (error) {
    const conflitCaisse = messageConflitStockCaisse(error)
    if (conflitCaisse) return NextResponse.json({ error: conflitCaisse, code: 'CONFLIT_STOCK_CAISSE' }, { status: 409 })
    console.error('GET /api/elevage/production-oeufs error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    const parsed = productionOeufsSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Données invalides', details: parsed.error.flatten() },
        { status: 400 }
      )
    }

    const { lotId, animalId, date, quantite, casses, sales, calibre, notes, overrideCoherence } = parsed.data

    // Audit élevage 2026-06-11 — validation tenant : l'animal référencé doit
    // appartenir au user (le lot l'est déjà plus bas).
    if (animalId) {
      const a = await prisma.animal.findFirst({
        where: { id: animalId, userId: session.user.id },
        select: { id: true },
      })
      if (!a) return NextResponse.json({ error: 'Animal introuvable' }, { status: 404 })
    }

    // BUG #2 (audit Julien 15/05/2026) — Validation de cohérence sur
    // l'effectif. Avant : 999 œufs pour 29 pondeuses passait silencieusement.
    // Désormais : refus 422 si quantite > effectif × marge_espèce, sauf
    // si l'éleveur a explicitement coché `overrideCoherence`.
    if (lotId) {
      const lot = await prisma.lotAnimaux.findFirst({
        where: { id: lotId, userId: session.user.id },
        select: LOT_PLAFOND_SELECT,
      })
      if (!lot) {
        return NextResponse.json(
          { error: 'Lot introuvable' },
          { status: 404 }
        )
      }
      // D'abord : rien ne sert de confirmer un nombre d'œufs qu'aucune poule n'a pu pondre. Rejoué à l'écriture.
      await refuserAvantEntree(prisma, session.user.id, { lotId }, date ?? new Date(), COLLECTE)
      // Feedback Marc 2026-05-16 — V3 Bug 3 : un lot dont le statut
      // est `termine` ou `reforme` ne doit plus accepter de saisies
      // de production (pondeuses 2026 « termine » continuait à recevoir
      // 75 œufs/jour). Bypass possible via `overrideCoherence` pour
      // corriger un statut erroné.
      if (!overrideCoherence && (lot.statut === 'termine' || lot.statut === 'reforme')) {
        return NextResponse.json(
          {
            error: 'Lot clôturé',
            code: 'LOT_TERMINE',
            details: {
              lotNom: lot.nom,
              statut: lot.statut,
              message: `Le lot « ${lot.nom} » est ${lot.statut}. Réactivez-le (statut « actif ») avant d'enregistrer une nouvelle collecte, ou cochez l'override pour forcer la saisie.`,
            },
          },
          { status: 422 }
        )
      }
      // Plafond de ponte plausible : voir `refusCollecteHorsPlafond`.
      if (!overrideCoherence) {
        const refus = await refusCollecteHorsPlafond(session.user.id, lot, quantite, date ?? new Date())
        if (refus) return refus
      }

      // Bug feedback testeur 2026-05-26 (cmpm75c6r) — Garde-fou doublon :
      // 2 saisies sur la même date+lot dans la même journée est
      // probablement une double saisie accidentelle (ou 2 passages au
      // poulailler dans la même journée). On bloque la 2e avec un code
      // distinct ; l'éleveur peut confirmer pour additionner.
      // QA cmsp58ce5 — ce garde-fou était le seul des trois à ignorer
      // `overrideCoherence` : la confirmation « Ajouter une 2e ligne » du client
      // rejouait le POST et se faisait refuser à l'identique, donc une seconde
      // collecte du jour était impossible à saisir.
      // Contrôle rapide ; il est rejoué sous verrou juste avant l'écriture.
      if (!overrideCoherence && date && !animalId) {
        const existant = await prisma.productionOeuf.findFirst({
          where: { userId: session.user.id, lotId, date: bornesJourCollecte(date) },
          select: { id: true, quantite: true },
        })
        if (existant) return refusDoublonCollecte(existant, date)
      }
    }

    // Le contrôle de doublon et la création se font sous le verrou du stock
    // d'œufs : deux envois simultanés de la même collecte passaient chacun le
    // contrôle (lu avant l'écriture de l'autre) et créaient deux collectes,
    // doublant stock, taux de ponte et valorisation.
    const controleDoublon = !overrideCoherence && Boolean(date) && !animalId && Boolean(lotId)
    const resultat = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:stock-oeufs:${session!.user.id}`}))`
      if (controleDoublon && date) {
        const existant = await tx.productionOeuf.findFirst({
          where: { userId: session!.user.id, lotId, date: bornesJourCollecte(date) },
          select: { id: true, quantite: true },
        })
        if (existant) return { doublon: existant }
      }
      // Jamais levé par `overrideCoherence` : avant l'arrivée du lot, il n'y avait personne pour pondre.
      await refuserAvantEntree(tx, session!.user.id, { lotId, animalId }, date || new Date(), COLLECTE)
      return {
        production: await tx.productionOeuf.create({
          data: {
            userId: session!.user.id,
            lotId: lotId || null,
            animalId: animalId || null,
            date: date || new Date(),
            quantite,
            casses,
            sales,
            calibre,
            notes,
          },
          include: {
            lot: true,
            animal: true,
          },
        }),
      }
    })
    if ('doublon' in resultat) return refusDoublonCollecte(resultat.doublon!, date!)
    const production = resultat.production

    return NextResponse.json({ data: production }, { status: 201 })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof ErreurElevage) return NextResponse.json({ error: error.message, code: error.code, ...(error.details as object | undefined) }, { status: error.status })
    const conflitCaisse = messageConflitStockCaisse(error)
    if (conflitCaisse) return NextResponse.json({ error: conflitCaisse, code: 'CONFLIT_STOCK_CAISSE' }, { status: 409 })
    console.error('POST /api/elevage/production-oeufs error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la création', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export async function PATCH(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const body = await request.json()
    // Version de fiche : le formulaire resté ouvert ne réécrit pas ce qui a changé ailleurs.
    const lecture = lireVersionLue(body)
    if (!lecture.ok) return NextResponse.json({ error: lecture.erreur }, { status: 400 })
    const { id, date, quantite, casses, sales, calibre, notes, lotId, animalId } = body
    const overrideCoherence = (body as { overrideCoherence?: boolean })?.overrideCoherence === true

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }

    const existing = await prisma.productionOeuf.findFirst({
      where: { id: parseInt(id), userId: session.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Production non trouvée' }, { status: 404 })
    }

    const updateData: ProductionOeufModif = {}
    if (date !== undefined) updateData.date = new Date(date)
    // Audit élevage 2026-06-11 — garde NaN : parseInt("abc") partait en
    // erreur Prisma 500 illisible ; on renvoie un 400 explicite.
    if (quantite !== undefined) {
      const q = parseInt(quantite)
      if (Number.isNaN(q) || q < 0) return NextResponse.json({ error: 'Quantité invalide' }, { status: 400 })
      updateData.quantite = q
    }
    if (casses !== undefined) {
      const c = parseInt(casses)
      if (Number.isNaN(c) || c < 0) return NextResponse.json({ error: 'Nombre de cassés invalide' }, { status: 400 })
      updateData.casses = c
    }
    if (sales !== undefined) {
      const s = parseInt(sales)
      if (Number.isNaN(s) || s < 0) return NextResponse.json({ error: 'Nombre de sales invalide' }, { status: 400 })
      updateData.sales = s
    }
    if (calibre !== undefined) updateData.calibre = calibre
    if (notes !== undefined) updateData.notes = notes
    if (lotId !== undefined) updateData.lotId = lotId ? parseInt(lotId) : null
    if (animalId !== undefined) updateData.animalId = animalId ? parseInt(animalId) : null

    // Validation tenant des cibles modifiées.
    if (updateData.lotId) {
      const l = await prisma.lotAnimaux.findFirst({
        where: { id: updateData.lotId, userId: session.user.id },
        select: { id: true },
      })
      if (!l) return NextResponse.json({ error: 'Lot introuvable' }, { status: 404 })
    }
    if (updateData.animalId) {
      const a = await prisma.animal.findFirst({
        where: { id: updateData.animalId, userId: session.user.id },
        select: { id: true },
      })
      if (!a) return NextResponse.json({ error: 'Animal introuvable' }, { status: 404 })
    }

    // Seulement si le jour, le lot ou l'animal change : une collecte ancienne, notée avant l'arrivée, reste
    // corrigeable sur ses autres champs. Avant le plafond (forcer un nombre ne lèverait pas ce refus), puis
    // rejoué à l'écriture.
    const verifierEntree = async (db: Prisma.TransactionClient, avant: { date: Date; lotId: number | null; animalId: number | null }) => {
      const cible = { lotId: updateData.lotId !== undefined ? updateData.lotId : avant.lotId, animalId: updateData.animalId !== undefined ? updateData.animalId : avant.animalId }
      if (cible.lotId !== avant.lotId || cible.animalId !== avant.animalId || (updateData.date && jourChange(updateData.date, avant.date))) {
        await refuserAvantEntree(db, session.user.id, cible, updateData.date ?? avant.date, COLLECTE)
      }
    }
    await verifierEntree(prisma, existing)

    // Revue 2026-10-20 — même plafond de ponte que le POST (`COLLECTE_OVER_SEUIL`,
    // levé par `overrideCoherence`) dès que la quantité ou le lot change. Une
    // modification qui ne touche ni l'un ni l'autre (notes, calibre, date) n'est
    // pas replafonnée : on peut corriger une collecte forcée à sa saisie.
    const lotCibleId = updateData.lotId !== undefined ? updateData.lotId : existing.lotId
    const quantiteCible = updateData.quantite ?? existing.quantite
    if (
      !overrideCoherence &&
      lotCibleId != null &&
      (quantiteCible !== existing.quantite || lotCibleId !== existing.lotId)
    ) {
      const lot = await prisma.lotAnimaux.findFirst({
        where: { id: lotCibleId, userId: session.user.id },
        select: LOT_PLAFOND_SELECT,
      })
      if (!lot) return NextResponse.json({ error: 'Lot introuvable' }, { status: 404 })
      const refus = await refusCollecteHorsPlafond(session.user.id, lot, quantiteCible, updateData.date ?? existing.date)
      if (refus) return refus
    }

    // Contrôle et écriture sous le verrou du stock d'œufs, celui que prennent
    // les ventes : une vente qui puise dans cette ponte pendant la correction
    // attend, et la correction voit ses sorties.
    //
    // ELEV-02 (revue Codex du 2026-11-12) : la collecte est relue SOUS le
    // verrou. Fusionner les champs absents avec la lecture d'avant le verrou
    // laissait passer deux corrections concurrentes ({quantite} puis {casses})
    // qui, validées chacune sur l'état périmé, faisaient descendre le net sous
    // les œufs déjà vendus.
    const production = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:stock-oeufs:${session!.user.id}`}))`
      const courante = await tx.productionOeuf.findFirst({
        where: { id: existing.id, userId: session!.user.id },
      })
      if (!courante) throw new CollecteIntrouvableError()
      if (courante && versionFichePerimee(lecture.version, courante)) throw new FicheModifieeAilleurs('Collecte', courante.version)
      await verifierEntree(tx, courante)
      // Seulement si l'un des trois nombres change : une collecte ancienne déjà
      // incohérente reste corrigeable sur ses autres champs.
      if (updateData.quantite !== undefined || updateData.casses !== undefined || updateData.sales !== undefined) {
        const quantiteFinale = (updateData.quantite as number | undefined) ?? courante.quantite
        const declasses = ((updateData.casses as number | undefined) ?? courante.casses ?? 0) + ((updateData.sales as number | undefined) ?? courante.sales ?? 0)
        if (declasses > quantiteFinale) {
          throw new DeclassesSuperieursError(`Casses et œufs souillés (${declasses}) sont compris dans les ${quantiteFinale} œufs collectés : leur total ne peut pas dépasser ${quantiteFinale}.`)
        }
      }
      const sorties = await tx.mouvementStockOeuf.findMany({
        where: { productionId: courante.id, userId: session!.user.id },
        select: { quantite: true, date: true, type: true },
      })
      const refus = refusModificationCollecteEntamee(
        courante,
        {
          quantite: updateData.quantite ?? courante.quantite,
          casses: updateData.casses ?? courante.casses,
          sales: updateData.sales ?? courante.sales,
          date: updateData.date ?? courante.date,
          lotId: updateData.lotId !== undefined ? updateData.lotId : courante.lotId,
          animalId: updateData.animalId !== undefined ? updateData.animalId : courante.animalId,
        },
        sorties,
        finJourLivraison,
      )
      if (refus) throw new CollecteEntameeError(refus)
      return tx.productionOeuf.update({
        where: { id: courante.id },
        data: { ...updateData, ...INCREMENT_VERSION },
        include: {
          lot: { select: { id: true, nom: true } },
          animal: { select: { id: true, nom: true, identifiant: true } },
        },
      })
    })

    return NextResponse.json({ data: production })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    if (error instanceof FicheModifieeAilleurs) return error.reponse()
    const conflitCaisse = messageConflitStockCaisse(error)
    if (conflitCaisse) return NextResponse.json({ error: conflitCaisse, code: 'CONFLIT_STOCK_CAISSE' }, { status: 409 })
    if (error instanceof CollecteIntrouvableError) {
      return NextResponse.json({ error: 'Production non trouvée' }, { status: 404 })
    }
    if (error instanceof ErreurElevage) return NextResponse.json({ error: error.message, code: error.code, ...(error.details as object | undefined) }, { status: error.status })
    if (error instanceof DeclassesSuperieursError) {
      return NextResponse.json({ error: error.message, champ: 'casses' }, { status: 400 })
    }
    if (error instanceof CollecteEntameeError) {
      return NextResponse.json({ error: error.message, code: 'STOCK_OEUFS_MOUVEMENTS_EXISTANTS' }, { status: 409 })
    }
    console.error('PATCH /api/elevage/production-oeufs error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la mise à jour', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

export async function DELETE(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'ID requis' }, { status: 400 })
    }

    const existing = await prisma.productionOeuf.findFirst({
      where: { id: parseInt(id), userId: session.user.id },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Production non trouvée' }, { status: 404 })
    }

    // Une collecte dont des œufs sont sortis ne se supprime pas : la base le
    // refuse (clé étrangère des sorties) et la route répondait une erreur 500.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:stock-oeufs:${session!.user.id}`}))`
      // La suppression vaut pour la collecte affichée : corrigée de 8 à 13 œufs au bureau pendant que la
      // question restait ouverte sur le téléphone, elle partait avec ses 13 œufs (fiche du 2026-12-31).
      // Relue sous le verrou du stock ; sans empreinte (ancien écran), comme avant.
      const courante = await tx.productionOeuf.findFirst({ where: { id: existing.id, userId: session!.user.id }, select: { version: true } })
      if (!courante) throw new CollecteDisparueError()
      if (etatVuPerime(request, vueVersion(courante))) throw new CollecteChangeeError()
      const sorties = await tx.mouvementStockOeuf.aggregate({
        where: { productionId: existing.id, userId: session!.user.id },
        _sum: { quantite: true },
        _count: true,
      })
      if (sorties._count > 0) {
        const n = sorties._sum.quantite ?? 0
        // Le conseil suit la nature des sorties : après un don, il n'y a
        // aucune vente à annuler (équipe debug).
        const ventes = await tx.mouvementStockOeuf.count({
          where: { productionId: existing.id, userId: session!.user.id, type: 'vente' },
        })
        const conseil = ventes > 0
          ? "Annulez d'abord les ventes concernées dans Élevage > Ventes."
          : "Ces œufs sont sortis par don, autoconsommation ou perte, pas par une vente : il n'y a pas de vente à annuler et la collecte reste enregistrée."
        throw new CollecteEntameeError(
          `${n} œuf${n > 1 ? 's' : ''} de cette collecte ${n > 1 ? 'sont déjà sortis' : 'est déjà sorti'} du stock : elle ne peut pas être supprimée. ${conseil}`,
        )
      }
      await tx.productionOeuf.delete({ where: { id: existing.id } })
    })

    return NextResponse.json({ success: true })
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    const conflitCaisse = messageConflitStockCaisse(error)
    if (conflitCaisse) return NextResponse.json({ error: conflitCaisse, code: 'CONFLIT_STOCK_CAISSE' }, { status: 409 })
    if (error instanceof CollecteEntameeError) {
      return NextResponse.json({ error: error.message, code: 'STOCK_OEUFS_MOUVEMENTS_EXISTANTS' }, { status: 409 })
    }
    if (error instanceof CollecteChangeeError) return NextResponse.json({ error: messageFicheChangee('Cette collecte'), code: CODE_FICHE_CHANGEE }, { status: 409 })
    if (error instanceof CollecteDisparueError) return NextResponse.json({ error: 'Production non trouvée' }, { status: 404 })
    console.error('DELETE /api/elevage/production-oeufs error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la suppression', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
