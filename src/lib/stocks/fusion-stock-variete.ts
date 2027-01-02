/**
 * Fusion des lignes de stock d'une variété doublon vers la variété canonique
 * (`scripts/dedupe-varietes.ts`). Imports relatifs ou de types seulement : le
 * script tourne hors de l'alias `@/`.
 */
import type { PrismaClient } from "@prisma/client"

type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw">

interface LigneStock {
  id: number
  user_id: string
  stock_graines: number | null
  stock_nb_graines: number | null
  stock_plants: number | null
  date_stock: Date | null
  date_stock_nb_graines: Date | null
  date_stock_plants: Date | null
}

/** Rend le nombre de lignes réassignées ou fusionnées. */
export async function fusionnerStocksVariete(db: Db, doublonId: string, canoniqueId: string): Promise<number> {
  const stocks = (await db.$queryRaw<LigneStock[]>`
    SELECT id, user_id, stock_graines, stock_nb_graines, stock_plants, date_stock, date_stock_nb_graines, date_stock_plants
    FROM user_stock_varietes
    WHERE variete_id = ${doublonId}
  `) as LigneStock[]

  for (const s of stocks) {
    const cible = (await db.$queryRaw<{ id: number }[]>`
      SELECT id FROM user_stock_varietes
      WHERE user_id = ${s.user_id} AND variete_id = ${canoniqueId}
      LIMIT 1
    `) as { id: number }[]

    if (cible.length > 0) {
      await db.$executeRaw`
        UPDATE user_stock_varietes
        SET stock_graines = COALESCE(stock_graines, 0) + ${s.stock_graines ?? 0},
            stock_plants = COALESCE(stock_plants, 0) + ${s.stock_plants ?? 0},
            -- NULL des deux côtés reste NULL : « non compté » n'est pas « 0 graine ».
            stock_nb_graines = COALESCE(stock_nb_graines + ${s.stock_nb_graines}::int, stock_nb_graines, ${s.stock_nb_graines}::int),
            -- Chaque quantité garde son jour de comptage ; le plus ancien des deux quand elles s'additionnent.
            date_stock = LEAST(date_stock, ${s.stock_graines === null ? null : s.date_stock}::timestamp),
            date_stock_nb_graines = LEAST(date_stock_nb_graines, ${s.stock_nb_graines === null ? null : s.date_stock_nb_graines}::timestamp),
            date_stock_plants = LEAST(date_stock_plants, ${s.stock_plants === null ? null : s.date_stock_plants}::timestamp)
        WHERE id = ${cible[0].id}
      `
      await db.$executeRaw`DELETE FROM user_stock_varietes WHERE id = ${s.id}`
    } else {
      await db.$executeRaw`UPDATE user_stock_varietes SET variete_id = ${canoniqueId} WHERE id = ${s.id}`
    }
  }
  return stocks.length
}
