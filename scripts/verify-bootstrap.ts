import { PrismaClient } from "@prisma/client"

import { CHEPTEL_ONBOARDING } from "../src/lib/onboarding-config"

const prisma = new PrismaClient()

async function main() {
  const adminEmail = (process.env.ADMIN_EMAIL || "admin@gleba.local").trim().toLowerCase()
  const expected = [adminEmail, "demo@gleba.fr"]
  const users = await prisma.user.findMany({
    where: { email: { in: expected } },
    select: { email: true, active: true, emailVerified: true },
  })

  for (const email of expected) {
    const user = users.find((candidate) => candidate.email === email)
    if (!user) {
      throw new Error(`Compte bootstrap absent : ${email}`)
    }
    if (!user.active || !user.emailVerified) {
      throw new Error(`Compte bootstrap inutilisable : ${email}`)
    }
  }

  console.log("✓ Comptes admin et démo actifs, emails vérifiés")

  // FB-3XVMZ7 : la première configuration ne propose que des espèces du
  // catalogue officiel. Une seule manque, et la création du cheptel échoue.
  const proposees = CHEPTEL_ONBOARDING.map((c) => c.especeAnimaleId)
  const presentes = await prisma.especeAnimale.findMany({
    where: { id: { in: [...proposees] }, userId: null },
    select: { id: true },
  })
  const absentes = proposees.filter((id) => !presentes.some((e) => e.id === id))
  if (absentes.length > 0) {
    throw new Error(`Espèces proposées à la première connexion absentes du catalogue : ${absentes.join(", ")}`)
  }
  console.log(`✓ ${proposees.length} espèces de la première configuration présentes au catalogue`)

  // Races rattachées à la mauvaise catégorie : un lapin proposait Sussex et Marans.
  const racesLapin = await prisma.raceAnimale.findMany({ where: { especeAnimaleId: "lapin_chair", userId: null }, select: { nom: true } })
  if (!racesLapin.length || racesLapin.some((r) => r.nom === "Sussex")) {
    throw new Error(`Races du lapin de chair inattendues : ${racesLapin.map((r) => r.nom).join(", ") || "aucune"}`)
  }
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
