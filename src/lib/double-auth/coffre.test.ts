import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  ErreurCoffre,
  NOMBRE_CODES_SECOURS,
  chiffrerCle,
  dechiffrerCle,
  empreinteCodeSecours,
  genererCodesSecours,
  lireCodeSecours,
} from "./coffre"

const SECRET = "s".repeat(32)

beforeEach(() => {
  vi.stubEnv("DOUBLE_AUTH_ENCRYPTION_KEY", "")
  vi.stubEnv("AUTH_SECRET", SECRET)
})
afterEach(() => vi.unstubAllEnvs())

describe("coffre de la double authentification", () => {
  it("chiffre la clé et la relit pour le même compte seulement", async () => {
    const chiffre = await chiffrerCle("GEZDGNBV", "u1")
    expect(chiffre).not.toContain("GEZDGNBV")
    expect(await dechiffrerCle(chiffre, "u1")).toBe("GEZDGNBV")
    expect(await chiffrerCle("GEZDGNBV", "u1")).not.toBe(chiffre)
    await expect(dechiffrerCle(chiffre, "u2")).rejects.toBeInstanceOf(ErreurCoffre)
  })

  it("refuse une clé altérée ou chiffrée avec un autre secret", async () => {
    const chiffre = await chiffrerCle("GEZDGNBV", "u1")
    const altere = chiffre.slice(0, -1) + (chiffre.endsWith("0") ? "1" : "0")
    await expect(dechiffrerCle(altere, "u1")).rejects.toBeInstanceOf(ErreurCoffre)
    await expect(dechiffrerCle("", "u1")).rejects.toBeInstanceOf(ErreurCoffre)
    vi.stubEnv("AUTH_SECRET", "t".repeat(32))
    await expect(dechiffrerCle(chiffre, "u1")).rejects.toBeInstanceOf(ErreurCoffre)
  })

  it("préfère sa clé dédiée, et s'arrête sans secret assez long", async () => {
    vi.stubEnv("DOUBLE_AUTH_ENCRYPTION_KEY", "d".repeat(32))
    const chiffre = await chiffrerCle("GEZDGNBV", "u1")
    vi.stubEnv("AUTH_SECRET", "autre-secret-de-session-renouvele!")
    expect(await dechiffrerCle(chiffre, "u1")).toBe("GEZDGNBV")
    vi.stubEnv("DOUBLE_AUTH_ENCRYPTION_KEY", "")
    vi.stubEnv("NEXTAUTH_SECRET", "")
    vi.stubEnv("AUTH_SECRET", "court")
    await expect(chiffrerCle("GEZDGNBV", "u1")).rejects.toBeInstanceOf(ErreurCoffre)
  })

  it("donne huit codes de secours distincts, relus malgré la casse et les espaces", async () => {
    const codes = genererCodesSecours()
    expect(new Set(codes).size).toBe(NOMBRE_CODES_SECOURS)
    for (const code of codes) expect(code).toMatch(/^[2-9A-HJKMNP-TV-Z]{5}-[2-9A-HJKMNP-TV-Z]{5}$/)
    const [code] = codes
    expect(lireCodeSecours(` ${code.toLowerCase().replace("-", " ")} `)).toBe(code.replace("-", ""))
    expect(lireCodeSecours("123456")).toBeNull()
    expect(await empreinteCodeSecours(code.toLowerCase(), "u1")).toBe(await empreinteCodeSecours(code, "u1"))
    expect(await empreinteCodeSecours(code, "u2")).not.toBe(await empreinteCodeSecours(code, "u1"))
  })
})
