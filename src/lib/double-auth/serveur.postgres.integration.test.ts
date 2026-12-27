/**
 * Double authentification sur PostgreSQL : du QR code à la connexion. Les
 * garanties testées ici (un code ne sert qu'une fois, même deux fois en même
 * temps) tiennent à la base, pas à un double de Prisma.
 */
import { randomUUID } from "node:crypto"
import bcrypt from "bcryptjs"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import prisma from "@/lib/prisma"
import { authorizeCredentials } from "@/lib/auth"
import { reinitialiserPlafondConnexion } from "@/lib/auth-plafond"
import { REFUS_CONNEXION } from "@/lib/auth-refus"
import {
  DUREE_PREPARATION_MS,
  PLAFOND_CODES,
  activerDoubleAuth,
  controlerSecondFacteur,
  etatDoubleAuth,
  preparerDoubleAuth,
  reinitialiserPlafondCodes,
  renouvelerCodesSecours,
  retirerDoubleAuth,
} from "./serveur"
import { codePour, periodeDe } from "./totp"

// Base locale jetable seulement ; ignoré par la suite ordinaire, qui n'en a pas.
const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname === "/gleba_tests"

const execution = `double-auth-${randomUUID()}`
const email = `${execution}@invalid.example`
const MOT_DE_PASSE = "un-mot-de-passe-de-test"
let compteId: string

beforeAll(async () => {
  vi.stubEnv("AUTH_SECRET", "secret-de-test-assez-long-pour-chiffrer")
  const compte = await prisma.user.create({
    data: { email, emailVerified: true, password: await bcrypt.hash(MOT_DE_PASSE, 4) },
  })
  compteId = compte.id
})
beforeEach(async () => {
  // Horloge arrêtée au milieu d'une période : aucun code n'expire entre son calcul et son contrôle.
  vi.useFakeTimers({ toFake: ["Date"], now: Math.floor(Date.now() / 30_000) * 30_000 + 15_000 })
  reinitialiserPlafondCodes()
  reinitialiserPlafondConnexion()
  await prisma.doubleAuthentification.deleteMany({ where: { userId: compteId } })
})
afterAll(async () => {
  vi.useRealTimers()
  await prisma.user.deleteMany({ where: { id: compteId } })
  vi.unstubAllEnvs()
  await prisma.$disconnect()
})

const code = (cle: string, ecart = 0, t = Date.now()) => codePour(cle, periodeDe(t) + ecart)
const connexion = (codeSaisi?: string) =>
  authorizeCredentials({ email, password: MOT_DE_PASSE, ...(codeSaisi !== undefined && { code: codeSaisi }) })

async function activer() {
  const { cle, codesSecours } = (await preparerDoubleAuth(compteId))!
  // Code de la période précédente : la courante et la suivante restent à utiliser.
  const resultat = await activerDoubleAuth(compteId, await code(cle, -1))
  if (!resultat.ok) throw new Error(resultat.motif)
  return { cle, codesSecours, ...resultat }
}

describe.skipIf(!active)("double authentification sur PostgreSQL", () => {
  it("une préparation ne change rien à la connexion et ne s'active qu'avec le bon code", async () => {
    const { cle, codesSecours } = (await preparerDoubleAuth(compteId))!
    expect(await controlerSecondFacteur(compteId, codesSecours[0])).toBe("inactive")
    await expect(connexion()).resolves.toMatchObject({ id: compteId })
    expect(await activerDoubleAuth(compteId, "000 00")).toEqual({ ok: false, motif: "code_incorrect" })
    expect(await etatDoubleAuth(compteId)).toEqual({ active: false })
    // Une seconde préparation remplace la première : l'ancien QR code ne vaut plus.
    const seconde = (await preparerDoubleAuth(compteId))!.cle
    expect(seconde).not.toBe(cle)
    expect(await activerDoubleAuth(compteId, await code(cle))).toEqual({ ok: false, motif: "code_incorrect" })
    expect((await activerDoubleAuth(compteId, await code(seconde))).ok).toBe(true)
  })

  it("une préparation oubliée expire", async () => {
    const { cle } = (await preparerDoubleAuth(compteId, new Date(Date.now() - DUREE_PREPARATION_MS - 1000)))!
    expect(await activerDoubleAuth(compteId, await code(cle))).toEqual({ ok: false, motif: "expiree" })
  })

  it("active, coupe les autres sessions et ne garde rien en clair", async () => {
    const avant = await prisma.user.findUniqueOrThrow({ where: { id: compteId } })
    const { cle, codesSecours, sessionVersion } = await activer()
    expect(sessionVersion).toBe(avant.sessionVersion + 1)
    expect(codesSecours).toHaveLength(8)
    const ligne = JSON.stringify(await prisma.doubleAuthentification.findUnique({ where: { userId: compteId } }))
    expect(ligne).not.toContain(cle)
    for (const secours of codesSecours) expect(ligne).not.toContain(secours.replace("-", ""))
    // Déjà active : ni nouvelle clé ni seconde activation.
    expect(await preparerDoubleAuth(compteId)).toBeNull()
    expect(await activerDoubleAuth(compteId, await code(cle))).toEqual({ ok: false, motif: "deja_active" })
  })

  it("demande le code après le mot de passe, et une seule fois le même", async () => {
    const { cle } = await activer()
    await expect(connexion()).rejects.toMatchObject({ code: REFUS_CONNEXION.CODE_REQUIS })
    await expect(connexion("  ")).rejects.toMatchObject({ code: REFUS_CONNEXION.CODE_REQUIS })
    await expect(connexion("abcdef")).rejects.toMatchObject({ code: REFUS_CONNEXION.CODE_INCORRECT })
    // Mot de passe faux : rien ne dit que le compte est protégé.
    await expect(
      authorizeCredentials({ email, password: "faux", code: await code(cle) }),
    ).rejects.toMatchObject({ code: REFUS_CONNEXION.IDENTIFIANTS })
    const bon = await code(cle)
    await expect(connexion(bon)).resolves.toMatchObject({ id: compteId })
    await expect(connexion(bon)).rejects.toMatchObject({ code: REFUS_CONNEXION.CODE_INCORRECT })
  })

  it("deux connexions simultanées n'utilisent pas le même code", async () => {
    const { cle, codesSecours } = await activer()
    for (const saisie of [await code(cle), codesSecours[0]]) {
      const essais = await Promise.all(Array.from({ length: 5 }, () => controlerSecondFacteur(compteId, saisie)))
      expect(essais.filter((r) => r === "ok")).toHaveLength(1)
    }
  })

  it("un code de secours fait entrer une fois ; en créer de nouveaux annule les anciens", async () => {
    const { codesSecours } = await activer()
    await expect(connexion(codesSecours[0].toLowerCase())).resolves.toMatchObject({ id: compteId })
    await expect(connexion(codesSecours[0])).rejects.toMatchObject({ code: REFUS_CONNEXION.CODE_INCORRECT })
    expect(await etatDoubleAuth(compteId)).toMatchObject({ active: true, codesRestants: 7 })
    const nouveaux = (await renouvelerCodesSecours(compteId))!
    await expect(connexion(codesSecours[1])).rejects.toMatchObject({ code: REFUS_CONNEXION.CODE_INCORRECT })
    await expect(connexion(nouveaux[0])).resolves.toMatchObject({ id: compteId })
  })

  it("après cinq codes faux, le formulaire le dit, sans accuser le mot de passe", async () => {
    const { cle } = await activer()
    await expect(connexion()).rejects.toMatchObject({ code: REFUS_CONNEXION.CODE_REQUIS })
    for (let i = 0; i < PLAFOND_CODES.MAX; i++) {
      await expect(connexion("000")).rejects.toMatchObject({ code: REFUS_CONNEXION.CODE_INCORRECT })
    }
    // Aussi souvent qu'on revienne : le plafond des mots de passe ne prend pas le relais.
    for (let i = 0; i < 12; i++) {
      await expect(connexion()).rejects.toMatchObject({ code: REFUS_CONNEXION.CODE_TROP_ESSAIS })
      await expect(connexion(await code(cle))).rejects.toMatchObject({ code: REFUS_CONNEXION.CODE_TROP_ESSAIS })
    }
  })

  it("après trop de codes faux, même le bon attend un quart d'heure", async () => {
    const { cle } = await activer()
    const t = Date.now()
    for (let i = 0; i < PLAFOND_CODES.MAX; i++) {
      expect(await controlerSecondFacteur(compteId, "abcdef", t)).toBe("code_incorrect")
    }
    expect(await controlerSecondFacteur(compteId, await code(cle, 0, t), t)).toBe("trop_essais")
    const apres = t + PLAFOND_CODES.FENETRE_MS
    expect(await controlerSecondFacteur(compteId, await code(cle, 0, apres), apres)).toBe("ok")
  })

  it("une clé devenue illisible refuse l'entrée, un retrait la rouvre", async () => {
    const { cle } = await activer()
    await prisma.doubleAuthentification.update({ where: { userId: compteId }, data: { cleChiffree: "v1:illisible" } })
    await expect(connexion(await code(cle))).rejects.toThrow()
    expect(await retirerDoubleAuth(compteId)).toBe(true)
    expect(await retirerDoubleAuth(compteId)).toBe(false)
    await expect(connexion()).resolves.toMatchObject({ id: compteId })
    expect(await renouvelerCodesSecours(compteId)).toBeNull()
  })

  it("part avec le compte supprimé", async () => {
    const autre = await prisma.user.create({ data: { email: `autre-${email}` } })
    await preparerDoubleAuth(autre.id)
    await prisma.user.delete({ where: { id: autre.id } })
    expect(await prisma.doubleAuthentification.count({ where: { userId: autre.id } })).toBe(0)
  })
})
