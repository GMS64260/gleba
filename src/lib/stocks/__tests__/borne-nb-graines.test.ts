import { describe, expect, it } from "vitest"
import { stockVarieteSchema } from "../stock-variete"
import { createVarieteSchema, updateVarieteSchema } from "@/lib/validations/variete"

const MESSAGE = "Le nombre de graines ne peut pas dépasser 2 147 483 647"

describe("borne haute du nombre de graines (colonne INTEGER)", () => {
  it.each([
    ["stock", stockVarieteSchema],
    ["création de variété", createVarieteSchema.pick({ stockNbGraines: true })],
    ["mise à jour de variété", updateVarieteSchema.pick({ stockNbGraines: true })],
  ])("%s : 2147483647 accepté, 2147483648 refusé en français", (_nom, schema) => {
    expect(schema.safeParse({ stockNbGraines: 2147483647 }).success).toBe(true)
    const refus = schema.safeParse({ stockNbGraines: 2147483648 })
    expect(refus.success).toBe(false)
    expect(refus.error?.issues[0]?.message).toBe(MESSAGE)
  })
})
