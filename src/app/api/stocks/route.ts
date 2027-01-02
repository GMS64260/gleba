/**
 * API Route pour la gestion des stocks (multi-tenancy via UserStock*)
 * PATCH /api/stocks - Met a jour un stock per-user
 * GET /api/stocks - Recupere tous les stocks per-user
 */

import type { Prisma } from '@prisma/client'
import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { calculerStocksNet } from '@/lib/stocks-helpers'
import { estVisibleReferentiel, visibiliteReferentiel } from '@/lib/referentiel-communaute'
import { masquerFournisseurPrive } from '@/lib/comptabilite/fournisseur-public'
import { datesDeComptage, dernierComptage, enregistrerSeuilGraines, enregistrerStockVariete, seuilGrainesSchema, SELECT_COMPTAGES, stockFertilisantSchema, stockVarieteSchema } from '@/lib/stocks/stock-variete'
import { enregistrerInventaireEspece, inventaireEspeceSchema, messageAjustementLots } from '@/lib/stocks/inventaire-espece'
import { ESPECE_TYPES_MARAICHAGE, ESPECE_TYPES_VERGER } from '@/lib/validations/espece'
import { refusExerciceClos } from '@/lib/comptabilite/exercice-clos'
import { ficheFertilisant, whereFertilisantAccessible } from '@/lib/fertilisation/fertilisant-accessible'
import { chargerUnitesStock } from '@/lib/stocks/sortie-stock'

// Ticket FB-PMWX8O — le filtre « légumes » énumérait le triplet historique en
// dur : les semences, plants et récoltes d'une espèce de type `fleur` étaient
// donc absents des trois onglets de Stocks. On lit la SSOT des types conduits
// sur planche pour qu'un type ajouté au référentiel n'en soit plus exclu.
const TYPES_MARAICHAGE = [...ESPECE_TYPES_MARAICHAGE]

/**
 * QA 2026-07-30 — L'onglet Stocks > Récoltes n'affichait aucune ligne pour une
 * espèce récoltée le jour même : la liste ne retenait que les espèces
 * `conservation = true` (3 en référentiel) ou déjà inventoriées manuellement.
 * Depuis la refonte stock 2026-07, une récolte n'incrémente plus l'inventaire ;
 * elle n'entrait donc dans aucune des deux conditions. On retient désormais
 * aussi toute espèce ayant au moins une récolte en stock.
 */
const especesAvecStock = (userId: string) => [
  { conservation: true },
  { userStocks: { some: { userId, inventaire: { not: null } } } },
  { recoltes: { some: { userId, statut: 'en_stock' } } },
]

/**
 * Espèces de l'onglet Récoltes : celles qui ont un stock, PARMI les espèces
 * visibles du compte. `{ conservation: true }` s'appliquait à tout le
 * référentiel : l'espèce privée d'un autre compte cochée « se conserve »
 * apparaissait chez tout le monde (revue du 2026-11-04).
 */
/**
 * Fertilisants de l'onglet Stocks : les fiches de la ferme et celles du
 * catalogue Gleba, les siennes d'abord. Une fiche retirée des listes reste
 * visible tant que la ferme en tient un stock.
 */
async function stocksFertilisants(userId: string) {
  const fiches = await prisma.fertilisant.findMany({
    where: {
      AND: [
        whereFertilisantAccessible(userId),
        { OR: [{ actif: true }, { userStocks: { some: { userId, stock: { gt: 0 } } } }] },
      ],
    },
    select: {
      id: true,
      nom: true,
      type: true,
      densite: true,
      userId: true,
      actif: true,
      userStocks: { where: { userId }, select: { stock: true, dateStock: true, prix: true } },
    },
  })
  return fiches
    .map((f) => ({
      id: f.id,
      nom: f.nom,
      type: f.type,
      personnel: f.userId === userId,
      actif: f.actif,
      stock: f.userStocks[0]?.stock ?? null,
      dateStock: f.userStocks[0]?.dateStock ?? null,
      prix: f.userStocks[0]?.prix ?? null,
      densite: f.densite,
    }))
    .sort((a, b) => Number(b.personnel) - Number(a.personnel) || a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' }))
}

const whereEspecesStock = (userId: string) => ({
  AND: [visibiliteReferentiel(userId), { OR: especesAvecStock(userId) }],
})

/**
 * Variétés de l'onglet Semences : celles que le compte voit, espèce comprise
 * (même règle que /api/varietes), les siennes, et celles dont il a une culture ou
 * un stock. Quand leur auteur les retirait du partage, ou partait, la quantité
 * saisie disparaissait de l'écran sans pouvoir être corrigée, et restait comptée
 * en comptabilité (revue du 2026-12-22).
 */
const whereVarietesStock = (userId: string) => {
  const visible = visibiliteReferentiel(userId)
  const duCompte = { some: { userId } }
  return { OR: [{ userId }, { AND: [visible, { espece: visible }] }, { userStocks: duCompte }, { cultures: duCompte }] }
}

const CHAMPS_VARIETE = {
  id: true, nom: true, especeId: true, nbGrainesG: true, fournisseurId: true, userId: true, partageCommunaute: true,
  espece: { select: { nom: true } },
  fournisseur: { select: { nom: true, userId: true } },
} satisfies Prisma.VarieteSelect

/**
 * La même variété dans deux listes : Semences dit quand ses graines ont été pesées ou comptées, Plants quand
 * ses plants l'ont été. `dateStock` est celle de la liste.
 */
function datesAffichees(stock: Parameters<typeof datesDeComptage>[0], liste: 'graines' | 'plants') {
  const dates = datesDeComptage(stock)
  return liste === 'plants' ? { dateStock: dates.plants }
    : { dateStock: dernierComptage(dates.graines, dates.nbGraines), dateStockGraines: dates.graines, dateStockNbGraines: dates.nbGraines }
}

/** Champs affichés d'une variété ; celle que son auteur a retirée ne donne plus que son nom. */
function champsAffiches(v: Prisma.VarieteGetPayload<{ select: typeof CHAMPS_VARIETE }>, userId: string) {
  const visible = estVisibleReferentiel(v, userId)
  const { fournisseurId, fournisseur } = masquerFournisseurPrive(v, userId)
  return {
    id: v.id,
    // Refactor clé technique : id = cuid opaque pour le perso ; on expose le
    // nom lisible pour l'affichage (fallback sur l'id de l'officiel).
    varieteNom: v.nom ?? v.id,
    especeId: v.especeId,
    especeNom: v.espece?.nom ?? v.especeId,
    nbGrainesG: visible ? v.nbGrainesG : null,
    fournisseurId: visible ? fournisseurId : null,
    fournisseurNom: visible ? fournisseur?.nom ?? null : null,
  }
}

/**
 * Un comptage de récolte porte la clé de son envoi (`x-cle-creation`, posée par l'écran et gardée
 * au réessai) : déjà reçu, il est rendu tel qu'il avait été enregistré, sans recompter. Le
 * comptage de 5 kg enregistré, sa réponse perdue, 1,25 kg donné entre-temps : « Réessayer »
 * recomptait 5 kg et recréait en lot d'inventaire le poids sorti (fiche du 2026-12-31).
 * Sans clé (assistant, API, autres cases), rien ne change.
 */
export const PATCH = creationRejouable(modifier)
async function modifier(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session.user.id
    const body = await request.json()
    const { type, id, stock, dateStock } = body

    if (!type || !id) {
      return NextResponse.json(
        { error: 'Type et ID requis' },
        { status: 400 }
      )
    }

    const date = dateStock ? new Date(dateStock) : new Date()

    // Stock de variété (graines, plants, ou les deux en un seul appel atomique) :
    // un seul chemin d'écriture, validé comme le formulaire variété
    // (ticket cmv29j6q7). `variete` reçoit `stockGraines`, `stockNbGraines` et/ou `stockPlants`.
    if (type === 'graines' || type === 'nbGraines' || type === 'plants' || type === 'variete') {
      const saisie = stockVarieteSchema.safeParse(
        type === 'graines'
          ? { stockGraines: stock ?? null, dateStock: date }
          : type === 'nbGraines'
            ? { stockNbGraines: stock ?? null, dateStock: date }
          : type === 'plants'
            ? { stockPlants: stock ?? null, dateStock: date }
            // Sans date fournie, c'est l'écriture qui date ce qui change : des quantités renvoyées à
            // l'identique (fiche d'une variété, onglet d'avant la mise à jour) ne redatent pas l'inventaire.
            : { stockGraines: body.stockGraines, stockNbGraines: body.stockNbGraines, stockPlants: body.stockPlants, ...(dateStock ? { dateStock: date } : {}) },
      )
      if (!saisie.success) {
        const premiere = saisie.error.issues[0]
        return NextResponse.json(
          { error: `Stock invalide — ${premiere?.path.join('.') ?? 'stock'} : ${premiere?.message ?? ''}` },
          { status: 400 },
        )
      }
      const variete = await prisma.variete.findFirst({ where: { AND: [{ id: String(id) }, whereVarietesStock(userId)] }, select: { id: true } })
      if (!variete) return NextResponse.json({ error: 'Variété introuvable' }, { status: 404 })
      const userStock = await enregistrerStockVariete(prisma, userId, variete.id, saisie.data)
      return NextResponse.json({ success: true, data: userStock })
    }

    // Seuil d'alerte en graines : un réglage, pas un comptage, la date du stock ne bouge pas.
    if (type === 'seuilNbGraines') {
      const seuil = seuilGrainesSchema.safeParse(stock ?? null)
      if (!seuil.success) return NextResponse.json({ error: 'Seuil invalide : saisissez un nombre entier de graines, ou videz la case.' }, { status: 400 })
      const variete = await prisma.variete.findFirst({ where: { AND: [{ id: String(id) }, whereVarietesStock(userId)] }, select: { id: true } })
      if (!variete) return NextResponse.json({ error: 'Variété introuvable' }, { status: 404 })
      return NextResponse.json({ success: true, data: await enregistrerSeuilGraines(prisma, userId, variete.id, seuil.data) })
    }

    switch (type) {

      case 'fertilisant': {
        // Une fiche de la ferme ou du catalogue : celle d'un autre compte n'existe pas pour celui-ci.
        const fiche = await ficheFertilisant(prisma, userId, String(id))
        if (!fiche) return NextResponse.json({ error: 'Fertilisant introuvable' }, { status: 404 })
        const saisie = stockFertilisantSchema.safeParse({ stock: stock ?? null, ...(dateStock ? { dateStock } : {}) })
        if (!saisie.success) return NextResponse.json({ error: saisie.error.issues[0].message, champ: saisie.error.issues[0].path.join('.') }, { status: 400 })
        const compte = { stock: saisie.data.stock, dateStock: saisie.data.dateStock ?? date }
        const userStock = await prisma.userStockFertilisant.upsert({
          where: { userId_fertilisantId: { userId, fertilisantId: fiche.id } },
          create: { userId, fertilisantId: fiche.id, ...compte },
          update: compte,
        })
        return NextResponse.json({ success: true, data: userStock })
      }

      // Comptage manuel du stock de récolte d'une espèce (Stocks > Récoltes et
      // carte « Chez moi » de la fiche espèce) : espèce visible du compte,
      // quantité dans l'unité du stock, règle unique dans
      // `enregistrerInventaireEspece` (revue QA du 2026-10-20).
      case 'recolte': {
        const saisie = inventaireEspeceSchema.safeParse({
          stock: stock ?? null,
          ...(dateStock ? { dateStock } : {}),
        })
        if (!saisie.success) {
          const premiere = saisie.error.issues[0]
          return NextResponse.json(
            { error: `Stock invalide — ${premiere?.path.join('.') ?? 'stock'} : ${premiere?.message ?? ''}` },
            { status: 400 },
          )
        }
        const resultat = await enregistrerInventaireEspece(userId, String(id), saisie.data, {
          uniteVue: typeof body.unite === 'string' ? body.unite : undefined, confirmerMisDeCote: body.confirmerMisDeCote === true,
        })
        if (!resultat.ok) {
          return NextResponse.json({ error: resultat.error, ...(resultat.code ? { code: resultat.code } : {}) }, { status: resultat.status })
        }
        return NextResponse.json({
          success: true,
          data: {
            ...resultat.ligne, especeId: resultat.especeId, unite: resultat.unite,
            ajustement: resultat.ajustement,
            message: [
              messageAjustementLots(resultat.ajustement, resultat.unite),
              resultat.caissesARefaire.length ? `Caisse à refaire pour ${resultat.caissesARefaire.join(', ')}.` : null,
            ].filter(Boolean).join(' ') || null,
          },
        })
      }

      default:
        return NextResponse.json(
          { error: 'Type de stock invalide' },
          { status: 400 }
        )
    }
  } catch (error) {
    const clos = refusExerciceClos(error)
    if (clos) return clos
    console.error('PATCH /api/stocks error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la mise à jour du stock', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}

/**
 * GET /api/stocks - Recupere tous les stocks per-user
 * Query params:
 *   - type: 'graines' | 'plants' | 'fertilisants' | 'recoltes' (filtre par type de stock)
 *   - especeType: 'arbres' | 'legumes' (filtre les varietes par type d'espece)
 */
export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const userId = session.user.id
    const { searchParams } = new URL(request.url)
    const type = searchParams.get('type')
    const especeType = searchParams.get('especeType')

    // Construire le filtre par type d'espece
    let especeTypeFilter: { in: string[] } | undefined
    if (especeType === 'arbres') {
      especeTypeFilter = { in: [...ESPECE_TYPES_VERGER] }
    } else if (especeType === 'legumes') {
      especeTypeFilter = { in: TYPES_MARAICHAGE }
    }

    // Helper: récupérer les stocks varietes per-user jointés avec la variete de reference
    const getVarieteStocks = async (liste: 'graines' | 'plants') => {
      const userStocks = await prisma.userStockVariete.findMany({
        where: { userId, ...(especeTypeFilter ? { variete: { espece: { type: especeTypeFilter } } } : {}) },
        include: { variete: { select: CHAMPS_VARIETE } },
        orderBy: { variete: { especeId: 'asc' } },
      })

      return userStocks.map(us => ({
        ...champsAffiches(us.variete, userId),
        stockGraines: us.stockGraines,
        stockNbGraines: us.stockNbGraines,
        stockMinNbGraines: us.stockMinNbGraines,
        stockPlants: us.stockPlants,
        ...datesAffichees(us, liste),
      }))
    }

    // Aussi inclure les varietes sans stock per-user (pour l'affichage complet)
    const getAllVarietes = async (): Promise<Record<'graines' | 'plants', object[]>> => {
      const varietes = await prisma.variete.findMany({
        where: {
          AND: [
            whereVarietesStock(userId),
            ...(especeTypeFilter
              ? [{ espece: { type: especeTypeFilter } }]
              : []),
          ],
        },
        select: {
          ...CHAMPS_VARIETE,
          userStocks: {
            where: { userId },
            select: { ...SELECT_COMPTAGES, stockMinNbGraines: true },
          },
        },
        orderBy: { especeId: 'asc' },
      })

      const lister = (liste: 'graines' | 'plants') => varietes.map(v => ({
        ...champsAffiches(v, userId),
        stockGraines: v.userStocks[0]?.stockGraines ?? null,
        stockNbGraines: v.userStocks[0]?.stockNbGraines ?? null,
        stockMinNbGraines: v.userStocks[0]?.stockMinNbGraines ?? null,
        stockPlants: v.userStocks[0]?.stockPlants ?? null,
        ...datesAffichees(v.userStocks[0], liste),
      }))
      return { graines: lister('graines'), plants: lister('plants') }
    }

    if (type === 'graines' || type === 'plants') {
      const varietes = await getVarieteStocks(type)
      return NextResponse.json({ data: varietes })
    }

    if (type === 'fertilisants') {
      return NextResponse.json({ data: await stocksFertilisants(userId) })
    }

    if (type === 'recoltes') {
      const especes = await prisma.espece.findMany({
        where: {
          ...(especeType === 'arbres'
            ? { type: { in: [...ESPECE_TYPES_VERGER] } }
            : especeType === 'legumes'
            ? { type: { in: TYPES_MARAICHAGE } }
            : {}),
          ...whereEspecesStock(userId),
        },
        select: {
          id: true,
          nom: true,
          familleId: true,
          couleur: true,
          userStocks: {
            where: { userId },
            select: { inventaire: true, dateInventaire: true },
          },
        },
        orderBy: { id: 'asc' },
      })
      // Le stock de l'espèce est la somme des restes de ses lots (modèle de
      // stock unique, L4.2), pas le dernier chiffre compté.
      const nets = await calculerStocksNet(userId)
      // Une espèce sans lot n'est pas dans ce calcul : son unité se lit sur sa fiche, pas « kg » d'office. Le premier
      // comptage du statice se demandait en kilos et s'enregistrait en tiges (fiche du 2027-01-01).
      const unites = await chargerUnitesStock(userId, especes.map(e => e.id))
      return NextResponse.json({
        data: especes.map(e => ({
          id: e.id,
          // Nom affiché : une espèce perso a un cuid pour id (cf. schéma).
          nom: e.nom ?? e.id,
          familleId: e.familleId,
          inventaire: nets[e.id]?.stockNet ?? e.userStocks[0]?.inventaire ?? null,
          // Unité du stock (2026-08-20) : l'écran étiquetait « kg » en dur, ce
          // qui est faux pour une espèce comptée en tiges, pièces ou bottes.
          unite: nets[e.id]?.unite ?? unites.get(e.id) ?? 'kg',
          autresUnites: nets[e.id]?.autresUnites ?? {},
          dateInventaire: e.userStocks[0]?.dateInventaire ?? null,
          couleur: e.couleur,
        })),
      })
    }

    // Retourner tous les types
    const [varietes, fertilisants, especes, netsTousTypes] = await Promise.all([
      getAllVarietes(),
      stocksFertilisants(userId),
      prisma.espece.findMany({
        where: {
          AND: [
            whereEspecesStock(userId),
            especeType === 'arbres'
              ? { type: { in: [...ESPECE_TYPES_VERGER] } }
              : especeType === 'legumes'
              ? { type: { in: TYPES_MARAICHAGE } }
              : {},
          ],
        },
        select: {
          id: true,
          nom: true,
          familleId: true,
          couleur: true,
          userStocks: {
            where: { userId },
            select: { inventaire: true, dateInventaire: true },
          },
        },
        orderBy: { id: 'asc' },
      }),
      // Même stock net que la branche `type === 'recoltes'` : l'onglet Récoltes
      // consomme cette réponse agrégée et affichait donc « - » là où la vue
      // dédiée affichait la bonne quantité.
      calculerStocksNet(userId),
    ])

    const unitesEspeces = await chargerUnitesStock(userId, especes.map(e => e.id))
    return NextResponse.json({
      graines: varietes.graines,
      plants: varietes.plants,
      fertilisants,
      recoltes: especes.map(e => ({
        id: e.id,
        nom: e.nom ?? e.id,
        familleId: e.familleId,
        inventaire: netsTousTypes[e.id]?.stockNet ?? e.userStocks[0]?.inventaire ?? null,
        unite: netsTousTypes[e.id]?.unite ?? unitesEspeces.get(e.id) ?? 'kg',
        autresUnites: netsTousTypes[e.id]?.autresUnites ?? {},
        dateInventaire: e.userStocks[0]?.dateInventaire ?? null,
        couleur: e.couleur,
      })),
    })
  } catch (error) {
    console.error('GET /api/stocks error:', error)
    return NextResponse.json(
      { error: 'Erreur lors de la récupération des stocks', details: "Erreur interne du serveur" },
      { status: 500 }
    )
  }
}
