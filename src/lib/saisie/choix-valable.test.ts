import { describe, expect, it } from "vitest"
import { choixValable } from "./choix-valable"

describe("choixValable", () => {
  it("garde un choix proposé, oublie celui qui est sorti de la liste", () => {
    expect(choixValable([{ id: 4 }, { id: 7 }], "7")).toBe("7")
    expect(choixValable([{ id: 4 }], "7")).toBe("")
    expect(choixValable([{ id: "m106" }], "m106")).toBe("m106")
    expect(choixValable([], "7")).toBe("")
    expect(choixValable([{ id: 4 }], "")).toBe("")
  })
})
