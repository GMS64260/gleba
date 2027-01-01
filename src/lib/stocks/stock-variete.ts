/**
 * Stock de semences et de plants d'une variété : TOUJOURS par utilisateur
 * (`UserStockVariete`), jamais sur la variété elle-même.
 *
 * Ticket cmv29j6q7 (QA 2026-10-10) — la fiche d'espèce lisait et écrivait les
 * colonnes historiques `Variete.stockGraines` / `stockPlants` / `dateStock`,
 * partagées par tous les comptes (une variété du catalogue est commune),
 * pendant que Planification > Stocks lisait `UserStockVariete` : « 80 g » d'un
 * côté, « Cliquer pour ajouter » de l'autre. Ces colonnes ne sont plus ni lues,
 * ni écrites, ni exposées par l'application (leur reprise vers
 * `UserStockVariete` relevait d'un script ponctuel, retiré du dépôt). Un seul
 * chemin d'écriture :
 * `enregistrerStockVariete`, appelé par `/api/stocks`, `/api/varietes` et
 * l'import.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { dateReelle } from '@/lib/validations/jour-reel'
import { apresDemain, MESSAGE_COMPTAGE_FUTUR } from '@/lib/interventions/date-realisee'

/** Quantités reçues d'un client : nombre positif, entier pour les plants. */
/** Jour d'un comptage : aujourd'hui au plus tard. Même champ pour les semences, les plants et les fertilisants. */
export const jourDeComptage = () => dateReelle().refine((d) => !(d instanceof Date) || !apresDemain(d), MESSAGE_COMPTAGE_FUTUR)

/** Comptage d'un fertilisant : zéro se compte, vide efface le relevé. */
export const stockFertilisantSchema = z.object({
  stock: z.number({ error: 'Indiquez une quantité en kilos.' }).finite().min(0, 'Une quantité comptée ne peut pas être négative.').nullable(),
  dateStock: jourDeComptage().optional(),
})

export const stockVarieteSchema = z.object({
  stockGraines: z.number().min(0).nullable().optional(),
  // Nombre de graines comptées : entier, indépendant du poids en grammes.
  stockNbGraines: z.number().int().min(0).max(2147483647, 'Le nombre de graines ne peut pas dépasser 2 147 483 647').nullable().optional(),
  stockPlants: z.number().int().min(0).nullable().optional(),
  dateStock: jourDeComptage().nullable().optional(),
})

export type StockVarieteSaisi = z.infer<typeof stockVarieteSchema>

type Db = PrismaClient | Prisma.TransactionClient

/** Vrai si l'appelant a fourni une quantité (même `null`) ou une date. */
export function porteUnStockVariete(saisie: StockVarieteSaisi): boolean {
  return (
    saisie.stockGraines !== undefined ||
    saisie.stockNbGraines !== undefined ||
    saisie.stockPlants !== undefined ||
    (saisie.dateStock !== undefined && saisie.dateStock !== null)
  )
}

/**
 * Sépare, dans un corps de requête variété, ce qui appartient au catalogue
 * (`catalogue`) de ce qui appartient au stock de l'utilisateur (`stock`).
 */
export function separerStockVariete<T extends StockVarieteSaisi>(
  donnees: T,
): { catalogue: Omit<T, 'stockGraines' | 'stockNbGraines' | 'stockPlants' | 'dateStock'>; stock: StockVarieteSaisi } {
  const { stockGraines, stockNbGraines, stockPlants, dateStock, ...catalogue } = donnees
  return { catalogue, stock: { stockGraines, stockNbGraines, stockPlants, dateStock } }
}

/**
 * Écrit le stock de l'utilisateur pour la variété et rend la ligne, ou la ligne
 * existante quand rien n'était à écrire.
 *
 * - une quantité absente de la saisie est laissée telle quelle ; `null` la vide ;
 * - deux quantités vides sans ligne existante n'en créent pas (le formulaire de
 *   la fiche envoie `null`/`null` dès que ses champs sont vides : sans cette
 *   garde, chaque variété éditée recevait une ligne vide datée du jour) ;
 * - une date seule met à jour la date d'une ligne existante.
 */
export async function enregistrerStockVariete(
  db: Db,
  userId: string,
  varieteId: string,
  saisie: StockVarieteSaisi,
) {
  const where = { userId_varieteId: { userId, varieteId } }
  const existant = await db.userStockVariete.findUnique({ where })
  if (!porteUnStockVariete(saisie)) return existant
  const graines = saisie.stockGraines
  const nbGraines = saisie.stockNbGraines
  const plants = saisie.stockPlants
  const toutVide =
    (graines ?? null) === null && (nbGraines ?? null) === null && (plants ?? null) === null
  if (!existant) {
    if (toutVide) return null
    return db.userStockVariete.create({
      data: {
        userId,
        varieteId,
        stockGraines: graines ?? null,
        stockNbGraines: nbGraines ?? null,
        stockPlants: plants ?? null,
        dateStock: saisie.dateStock ?? new Date(),
      },
    })
  }
  // Aucune quantité ne change et aucune date n'est donnée : ce n'est pas un comptage. Une correction de
  // texte renvoyait les mêmes 5 g et redatait l'inventaire à aujourd'hui, l'alerte de stock ancien
  // disparaissait sans que rien n'ait été recompté (fiche du 2026-12-31). Un recomptage passe par
  // Stocks, qui date son envoi : même à quantité égale, lui actualise la date.
  const inchange = (graines === undefined || graines === existant.stockGraines)
    && (nbGraines === undefined || nbGraines === existant.stockNbGraines)
    && (plants === undefined || plants === existant.stockPlants)
  if (inchange && saisie.dateStock === undefined) return existant
  return db.userStockVariete.update({
    where,
    data: {
      ...(graines !== undefined ? { stockGraines: graines } : {}),
      ...(nbGraines !== undefined ? { stockNbGraines: nbGraines } : {}),
      ...(plants !== undefined ? { stockPlants: plants } : {}),
      dateStock: saisie.dateStock ?? new Date(),
    },
  })
}

/** Seuil d'alerte en nombre de graines, facultatif, sans lien avec le poids. Zéro ou vide : pas d'alerte. */
export const seuilGrainesSchema = z.number().int().min(0).max(2147483647).nullable()

/** Écrit le seuil sans toucher aux quantités ni à leur date de comptage. */
export async function enregistrerSeuilGraines(db: Db, userId: string, varieteId: string, seuil: number | null) {
  const where = { userId_varieteId: { userId, varieteId } }
  const stockMinNbGraines = seuil || null
  if (stockMinNbGraines === null && !(await db.userStockVariete.findUnique({ where, select: { id: true } }))) return null
  return db.userStockVariete.upsert({ where, create: { userId, varieteId, stockMinNbGraines }, update: { stockMinNbGraines } })
}

type ColonnesStockHistoriques = {
  stockGraines?: number | null
  stockNbGraines?: number | null
  stockPlants?: number | null
  dateStock?: Date | null
}

type StockUtilisateur = {
  stockGraines: number | null
  stockNbGraines: number | null
  stockPlants: number | null
  dateStock: Date | null
} | null | undefined

/**
 * Forme d'une variété rendue par l'API : les colonnes de stock historiques de
 * la variété sont retirées, le stock de l'appelant est exposé en `userStock*`.
 * Un seul sérialiseur pour GET, POST et PUT.
 */
export function serialiserVariete<T extends ColonnesStockHistoriques>(
  variete: T,
  userStock: StockUtilisateur,
): Omit<T, keyof ColonnesStockHistoriques> & {
  userStockGraines: number | null
  userStockNbGraines: number | null
  userStockPlants: number | null
  userStockDate: Date | null
} {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- omission des colonnes historiques
  const { stockGraines, stockNbGraines, stockPlants, dateStock, ...reste } = variete
  return {
    ...reste,
    userStockGraines: userStock?.stockGraines ?? null,
    userStockNbGraines: userStock?.stockNbGraines ?? null,
    userStockPlants: userStock?.stockPlants ?? null,
    userStockDate: userStock?.dateStock ?? null,
  }
}
