import { describe, expect, it, vi } from "vitest"
import { fusionnerStocksVariete } from "../fusion-stock-variete"

type Appel = { sql: string; valeurs: unknown[] }

function fausseBase(stocksDoublon: Record<string, unknown>[], cible: { id: number }[]) {
  const ecritures: Appel[] = []
  const lectures: Appel[] = []
  const $queryRaw = vi.fn(async (textes: TemplateStringsArray, ...valeurs: unknown[]) => {
    const sql = textes.join("?")
    lectures.push({ sql, valeurs })
    return sql.includes("user_id = ") ? cible : stocksDoublon
  })
  const $executeRaw = vi.fn(async (textes: TemplateStringsArray, ...valeurs: unknown[]) => {
    ecritures.push({ sql: textes.join("?"), valeurs })
    return 1
  })
  return { db: { $queryRaw, $executeRaw } as never, lectures, ecritures }
}

const doublon = { id: 7, user_id: "u1", stock_graines: 2, stock_nb_graines: 35, stock_plants: null, date_stock: new Date("2026-09-01"), date_stock_nb_graines: new Date("2026-10-01"), date_stock_plants: null }

describe("fusion des stocks d'une variété doublon", () => {
  it("additionne le nombre de graines avant de supprimer la ligne du doublon", async () => {
    const { db, lectures, ecritures } = fausseBase([doublon], [{ id: 3 }])
    expect(await fusionnerStocksVariete(db, "doublon", "canonique")).toBe(1)
    expect(lectures[0].sql).toContain("stock_nb_graines")
    expect(ecritures[0].sql).toContain(
      "stock_nb_graines = COALESCE(stock_nb_graines + ?::int, stock_nb_graines, ?::int)",
    )
    // Chaque quantité apporte son jour de comptage ; des plants jamais comptés n'en ont pas.
    expect(ecritures[0].valeurs).toEqual([2, 0, 35, 35, new Date("2026-09-01"), new Date("2026-10-01"), null, 3])
    expect(ecritures[1].sql).toContain("DELETE FROM user_stock_varietes")
  })
  it("sans ligne canonique, la ligne est réassignée telle quelle", async () => {
    const { db, ecritures } = fausseBase([doublon], [])
    await fusionnerStocksVariete(db, "doublon", "canonique")
    expect(ecritures).toHaveLength(1)
    expect(ecritures[0].valeurs).toEqual(["canonique", 7])
  })
})
