import { describe, expect, it } from "vitest"
import {
  adresseConfiguration,
  codePour,
  decoderBase32,
  encoderBase32,
  genererCle,
  lireCodeApplication,
  periodeDe,
  periodeDuCode,
} from "./totp"

/** Clé des vecteurs de la RFC 6238 (annexe B), SHA-1. */
const CLE_RFC = encoderBase32(new TextEncoder().encode("12345678901234567890"))

describe("codes de l'application d'authentification", () => {
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"],
  ])("suit les vecteurs de la RFC 6238 (t = %i s)", async (secondes, attendu) => {
    expect(await codePour(CLE_RFC, periodeDe(secondes * 1000))).toBe(attendu)
  })

  it("écrit la clé en base32 et la relit", () => {
    expect(CLE_RFC).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ")
    const cle = genererCle()
    expect(cle).toMatch(/^[A-Z2-7]{32}$/)
    expect(encoderBase32(decoderBase32(cle))).toBe(cle)
    expect(genererCle()).not.toBe(cle)
  })

  it("accepte la période voisine, pas au-delà", async () => {
    const t = 1_800_000_000_000
    const courante = periodeDe(t)
    for (const ecart of [-1, 0, 1]) {
      expect(await periodeDuCode(CLE_RFC, await codePour(CLE_RFC, courante + ecart), 0, t)).toBe(courante + ecart)
    }
    for (const ecart of [-2, 2]) {
      expect(await periodeDuCode(CLE_RFC, await codePour(CLE_RFC, courante + ecart), 0, t)).toBeNull()
    }
  })

  it("refuse un code déjà accepté, ou plus ancien que le dernier accepté", async () => {
    const t = 1_800_000_000_000
    const courante = periodeDe(t)
    expect(await periodeDuCode(CLE_RFC, await codePour(CLE_RFC, courante), courante, t)).toBeNull()
    expect(await periodeDuCode(CLE_RFC, await codePour(CLE_RFC, courante - 1), courante, t)).toBeNull()
    expect(await periodeDuCode(CLE_RFC, await codePour(CLE_RFC, courante + 1), courante, t)).toBe(courante + 1)
  })

  it("lit six chiffres, avec ou sans espace, et rien d'autre", () => {
    expect(lireCodeApplication(" 123 456 ")).toBe("123456")
    for (const saisie of ["12345", "1234567", "12345a", "", "１２３４５６"]) expect(lireCodeApplication(saisie)).toBeNull()
  })

  it("compose l'adresse du QR code", () => {
    expect(adresseConfiguration("ABC", "a+b@example.com")).toBe(
      "otpauth://totp/Gleba:a%2Bb%40example.com?secret=ABC&issuer=Gleba&algorithm=SHA1&digits=6&period=30",
    )
  })
})
