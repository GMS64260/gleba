/**
 * Tâches du matin et retards annoncés par les notifications, comparés à l'écran
 * des tâches, sur PostgreSQL.
 *
 * Base jetable uniquement : DATABASE_URL = TEST_DATABASE_URL (base
 * `gleba_tests`), sinon la suite est ignorée.
 */
import { randomUUID } from "node:crypto"
import { afterAll, beforeEach, describe, expect, it } from "vitest"

import prisma from "@/lib/prisma"
import { getTachesPotager } from "@/lib/taches-potager"
import { chargerTachesDuJour, detecterTachesEnRetard } from "./queries"

const url = process.env.DATABASE_URL
const active = !!url && url === process.env.TEST_DATABASE_URL && new URL(url).pathname.startsWith("/gleba_tests")

/** Date d'un champ « jour seul » du formulaire : minuit UTC, à n jours d'aujourd'hui. */
function jourSaisi(n: number): Date {
  const d = new Date()
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + n))
}
/** Date écrite par la rotation ou un itinéraire : minuit LOCAL. */
function jourCalcule(n: number): Date {
  const d = new Date()
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
}
const fr = (d: Date) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`

describe.skipIf(!active)("retards et tâches du jour des notifications", () => {
  let userId = ""
  let especeId = ""
  const comptes: string[] = []
  beforeEach(async () => {
    userId = randomUUID()
    comptes.push(userId)
    await prisma.user.create({ data: { id: userId, email: `${userId}@example.invalid` } })
    especeId = (await prisma.espece.create({ data: { userId, nom: "Tomate" } })).id
  })
  // Une « Tomate » laissée ici était prise pour celle du catalogue par une autre suite.
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: comptes } } })
    await prisma.$disconnect()
  })
  const culture = (data: object) => prisma.culture.create({ data: { userId, especeId, annee: new Date().getFullYear(), ...data } })
  const compterEcran = async () => {
    const debut = jourCalcule(0)
    return (await getTachesPotager(userId, { start: debut, end: new Date(debut.getTime() + 6 * 86_400_000), annee: debut.getFullYear() })).stats.enRetard
  }

  it("un plant semé en pépinière dont la plantation est passée est en retard, comme à l'écran", async () => {
    await culture({ dateSemis: jourSaisi(-40), semisFait: true, datePlantation: jourSaisi(-3), dateRecolte: jourSaisi(50) })

    expect(await compterEcran()).toBe(1)
    expect(await detecterTachesEnRetard(userId)).toMatchObject([{ titre: "plantation en retard de 3 jours" }])
  })

  it("une culture plantée dont la récolte est close sans être cochée est en retard ; en pleine récolte, elle ne l'est pas", async () => {
    await culture({ datePlantation: jourSaisi(-90), plantationFaite: true, dateRecolte: jourSaisi(-30), finRecolte: jourSaisi(-2) })
    await culture({ datePlantation: jourSaisi(-90), plantationFaite: true, dateRecolte: jourSaisi(-30), finRecolte: jourSaisi(5) })

    expect(await compterEcran()).toBe(1)
    expect(await detecterTachesEnRetard(userId)).toMatchObject([{ titre: "récolte en retard de 2 jours" }])
  })

  it("une étape faite ou dépassée n'est jamais annoncée en retard", async () => {
    await culture({ dateSemis: jourSaisi(-40), datePlantation: jourSaisi(-10), plantationFaite: true, dateRecolte: jourSaisi(30) })
    await culture({ dateSemis: jourSaisi(-90), datePlantation: jourSaisi(-60), dateRecolte: jourSaisi(-20), recolteFaite: true })

    expect(await compterEcran()).toBe(0)
    expect(await detecterTachesEnRetard(userId)).toEqual([])
  })

  it("la date annoncée est celle de la fiche, même pour une date calculée par la rotation", async () => {
    await culture({ dateSemis: jourCalcule(-3) })

    const [alerte] = await detecterTachesEnRetard(userId)
    expect(alerte.titre).toBe("semis en retard de 3 jours")
    expect(alerte.message).toContain(`prévu le ${fr(jourCalcule(-3))}, pas encore fait.`)
  })

  it("le résumé du matin n'annonce pas les tâches de demain", async () => {
    await culture({ dateSemis: jourSaisi(0) })
    await culture({ dateSemis: jourCalcule(0) })
    await culture({ dateSemis: jourCalcule(1) })
    await culture({ dateSemis: jourSaisi(1) })

    expect(await chargerTachesDuJour(userId)).toHaveLength(2)
  })

  it("le résumé du matin ne demande pas de récolter une culture terminée, comme l'écran", async () => {
    await culture({ dateRecolte: jourSaisi(0), terminee: "x" })
    await culture({ dateRecolte: jourSaisi(0), terminee: "x", recolteFaite: true })

    expect(await chargerTachesDuJour(userId)).toMatchObject([{ type: "recolte", fait: true }])
  })
})
