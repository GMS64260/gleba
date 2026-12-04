/**
 * API Préférences utilisateur
 * GET /api/user/preferences - Récupère toutes les préférences du user
 * PUT /api/user/preferences - Met à jour une ou plusieurs préférences (body: { key: value, ... })
 *
 * Bug feedback testeur 2026-05-25 (cmplk8yoz) — Le toggle "Modules actifs"
 * revenait à ON après reload. Le PUT persistait bien, mais le GET suivant
 * renvoyait l'ancien état (réponse mise en cache navigateur/CDN). On force
 * le mode dynamique + `Cache-Control: no-store` pour garantir la lecture
 * temps réel.
 */

import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuthApi } from "@/lib/auth-utils"
import { getActeurId } from "@/lib/exploitation/garde-session"
import { MESSAGES_REFUS_DEMO, refusSiCompteDemo } from "@/lib/demo-garde"
import { refusReglagesPlan } from "@/lib/jardin/reglages-plan"

export const dynamic = "force-dynamic"
export const revalidate = 0

const NO_STORE = { "Cache-Control": "no-store, no-cache, must-revalidate" }

export async function GET() {
  const { error, session } = await requireAuthApi()
  if (error) return error

  const prefs = await prisma.userPreference.findMany({
    // Préférences de la PERSONNE (thème, notifications, modules visibles) :
    // un membre ne lit ni n'écrase celles du propriétaire.
    where: { userId: getActeurId(session) },
  })

  // Sérialise en objet { key: value, ... }
  const result: Record<string, unknown> = {}
  for (const p of prefs) {
    try {
      result[p.key] = JSON.parse(p.value)
    } catch {
      result[p.key] = p.value
    }
  }
  // Modules ouverts par l'adhésion (`null` = aucune restriction), relus en
  // base par `requireAuthApi` : le menu masque les modules fermés au membre.
  // Ce n'est pas une préférence (non modifiable par PUT) : posé en dernier,
  // il écrase toute clé homonyme. L'autorisation reste celle des routes.
  result.restrictionModules = session.user.modulesExploitation ?? null

  return NextResponse.json(result, { headers: NO_STORE })
}

export async function PUT(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error

  const userId = getActeurId(session)

  // Le compte de démonstration est PARTAGÉ : ses réglages sont figés
  // (2026-09-09). Constat : un visiteur a activé le briefing automatique le
  // 06/09 à 11:36:00 — un briefing généré à chaque visite ensuite, pour des
  // prospects qui n'avaient rien demandé —, un autre a changé `modulesActifs`
  // le 05/09, et `notifPrefs` s'est retrouvé tout à `true`, ce qui a mis les
  // 7 parcelles de la démo dans le scan météo périodique et pesé sur Open-Meteo.
  // Le réglage d'un visiteur devenait le décor du suivant, donc la démo ne
  // montrait plus la même chose à tout le monde. Vérifié en base plutôt que
  // depuis la session : `session.user` ne porte que id, role et impersonatedBy,
  // et c'est déjà par l'id que `linkAccount` (auth.ts) protège ce compte.
  // Garde partagée avec les autres gestes de niveau compte (`demo-garde.ts`).
  const refusDemo = await refusSiCompteDemo(userId, MESSAGES_REFUS_DEMO.preferences, NO_STORE)
  if (refusDemo) return refusDemo

  const body = await request.json()

  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Corps invalide" }, { status: 400 })
  }

  // Réglages du plan du jardin : bornes vérifiées ici aussi, rien n'est écrit
  // si l'un d'eux est hors bornes (D344).
  if ("gardenSettings" in body) {
    let reglages: unknown = (body as Record<string, unknown>).gardenSettings
    if (typeof reglages === "string") {
      try {
        reglages = JSON.parse(reglages)
      } catch {
        reglages = null
      }
    }
    const refus = refusReglagesPlan(reglages)
    if (refus) return NextResponse.json({ error: refus }, { status: 400, headers: NO_STORE })
  }

  // Upsert chaque préférence
  await prisma.$transaction(
    Object.entries(body).map(([key, value]) =>
      prisma.userPreference.upsert({
        where: { userId_key: { userId, key } },
        update: { value: typeof value === "string" ? value : JSON.stringify(value) },
        create: { userId, key, value: typeof value === "string" ? value : JSON.stringify(value) },
      })
    )
  )

  // Retourne les prefs mises à jour
  const prefs = await prisma.userPreference.findMany({ where: { userId } })
  const result: Record<string, unknown> = {}
  for (const p of prefs) {
    try {
      result[p.key] = JSON.parse(p.value)
    } catch {
      result[p.key] = p.value
    }
  }
  return NextResponse.json(result, { headers: NO_STORE })
}
