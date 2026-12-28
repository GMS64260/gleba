import { normalizeReferentielKey } from "@/lib/normalize"
import type { Prisma } from "@prisma/client"
import { verrouillerStockCommercial } from "@/lib/stocks/verrou-commercial"
import { NextRequest, NextResponse } from "next/server"
import { creationRejouable } from "@/lib/api/creation-rejouable"
import { requireAuthApi } from "@/lib/auth-utils"
import prisma from "@/lib/prisma"
import { parcelleCompatibleVerger, validerLotArbres } from "@/lib/verger/lot-arbres"
import { suiviIndividuelExiste } from "@/lib/verger/suivi-individuel"
import { exigerPlantationAvantRecoltes } from "@/lib/verger/date-recolte-arbre"
import { ErreurVerger } from "@/lib/verger/erreur"
import { exigerClotureCoherente, lireClotureLot } from "@/lib/verger/cloture-lot"
import { chargerPeriodesRecolteVarietes } from "@/lib/verger/saison-recolte-arbre"

const include = { parcelleGeo: { select: { id: true, nom: true, usage: true, couches: true } } } as const

const refusVerger = (err: unknown) => {
  if (err instanceof ErreurVerger) return NextResponse.json({ error: err.message, champ: err.champ }, { status: err.status })
  throw err
}

async function parcelleVerger(tx: Prisma.TransactionClient, userId: string, id: string) {
  const parcelle = await tx.parcelleGeo.findFirst({
    where: { id, userId },
    select: { id: true, usage: true, couches: true },
  })
  return parcelle && parcelleCompatibleVerger({ ...parcelle, couches: parcelle.couches.map(String) }) ? parcelle : null
}

const SUIVI_DEJA_INDIVIDUEL = (arbre: { nom: string; espece: string }) =>
  `Des arbres de cette espèce ont déjà leur propre fiche sur cette parcelle (« ${arbre.nom} », ${arbre.espece}) ; choisissez un seul mode de suivi.`

export async function GET() {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const userId = session!.user.id
  const lots = await prisma.lotArbres.findMany({ where: { userId }, include, orderBy: { nom: "asc" } })
  // Comme GET /api/arbres : le formulaire de récolte prévient hors saison avec
  // la période de la variété, la même règle que la route.
  const periodes = await chargerPeriodesRecolteVarietes(prisma, userId, lots)
  return NextResponse.json(lots.map((lot) => ({ ...lot, periodeRecolteVariete: periodes.get(lot) ?? null })))
}

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const body = await request.json()
  const validation = validerLotArbres(body)
  if (validation) return NextResponse.json({ error: validation }, { status: 400 })
  const userId = session!.user.id
  const nom = body.nom.trim()
  const espece = body.espece.trim()
  const effectif = Number(body.effectif)
  return prisma.$transaction(async (tx) => {
    // Même verrou que les créations/déplacements d'arbres individuels :
    // la garde et l'écriture du lot ne doivent pas s'entrelacer avec eux.
    await verrouillerStockCommercial(tx, userId)
    if (!await parcelleVerger(tx, userId, body.parcelleGeoId)) {
      return NextResponse.json({ error: "La parcelle doit vous appartenir et être catégorisée verger" }, { status: 400 })
    }
    const suivi = await suiviIndividuelExiste(tx, userId, body.parcelleGeoId, espece)
    if (suivi) return NextResponse.json({ error: SUIVI_DEJA_INDIVIDUEL(suivi) }, { status: 409 })
    const lot = await tx.lotArbres.create({ data: {
      userId, nom, espece, effectif, parcelleGeoId: body.parcelleGeoId,
      variete: body.variete?.trim() || null,
      datePlantation: body.datePlantation ? new Date(body.datePlantation) : null,
      notes: body.notes?.trim() || null,
    }, include })
    return NextResponse.json(lot, { status: 201 })
  })
}

export async function PATCH(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const body = await request.json()
  const id = Number(body.id)
  if (!Number.isInteger(id)) return NextResponse.json({ error: "ID invalide" }, { status: 400 })
  const userId = session!.user.id
  return prisma.$transaction(async (tx) => {
    await verrouillerStockCommercial(tx, userId)
    // Relire également les champs conservés sous verrou pour ne pas écraser
    // la modification concurrente d'un lot avec un instantané antérieur.
    const existing = await tx.lotArbres.findFirst({ where: { id, userId } })
    if (!existing) return NextResponse.json({ error: "Lot introuvable" }, { status: 404 })
    const merged = { ...existing, ...body }
    const validation = validerLotArbres(merged)
    if (validation) return NextResponse.json({ error: validation }, { status: 400 })
    const parcelleGeoId = String(merged.parcelleGeoId)
    const espece = String(merged.espece).trim()
    // Sa propre parcelle, déclassée après l'arrachage, n'empêche ni de le clore ni de le rouvrir.
    if (parcelleGeoId !== existing.parcelleGeoId && !await parcelleVerger(tx, userId, parcelleGeoId)) return NextResponse.json({ error: "Parcelle verger invalide" }, { status: 400 })
    const cloture = lireClotureLot(body.closLe)
    const closLe = cloture === undefined ? existing.closLe : cloture
    // Clos, il ne suit plus rien : la parcelle peut avoir été replantée arbre par arbre.
    // Un double suivi déjà en place (« Pêcher » et « Pecher », accepté avant le 2026-12-28)
    // ne bloque pas la correction du reste : seul un changement de parcelle ou d'espèce se contrôle.
    const rattachementChange = parcelleGeoId !== existing.parcelleGeoId || normalizeReferentielKey(espece) !== normalizeReferentielKey(existing.espece)
    const suivi = !closLe && (rattachementChange || existing.closLe) ? await suiviIndividuelExiste(tx, userId, parcelleGeoId, espece) : null
    if (suivi) {
      return NextResponse.json({ error: existing.closLe
        ? `Depuis la clôture de ce lot, des arbres de cette espèce sont suivis un par un sur la parcelle (« ${suivi.nom} », ${suivi.espece}) : il ne peut pas être rouvert.`
        : SUIVI_DEJA_INDIVIDUEL(suivi) }, { status: 409 })
    }
    const datePlantation = merged.datePlantation ? new Date(merged.datePlantation) : null
    await exigerPlantationAvantRecoltes(tx, userId, [existing], datePlantation, 'lot')
    if (closLe) await exigerClotureCoherente(tx, userId, { id, datePlantation }, closLe)
    return NextResponse.json(await tx.lotArbres.update({ where: { id, userId }, data: {
      nom: String(merged.nom).trim(), espece, effectif: Number(merged.effectif), parcelleGeoId,
      variete: merged.variete?.trim() || null, datePlantation, closLe,
      notes: merged.notes?.trim() || null,
    }, include }))
  }).catch(refusVerger)
}

export async function DELETE(request: NextRequest) {
  const { error, session } = await requireAuthApi()
  if (error) return error
  const id = Number(request.nextUrl.searchParams.get("id"))
  const userId = session!.user.id
  return prisma.$transaction(async (tx) => {
    await verrouillerStockCommercial(tx, userId)
    const existing = Number.isInteger(id) && await tx.lotArbres.findFirst({ where: { id, userId }, select: { id: true } })
    if (!existing) return NextResponse.json({ error: "Lot introuvable" }, { status: 404 })
    // Ce qu'il porte n'existe que par lui : on ne l'efface pas avec lui.
    const where = { userId, lotArbresId: id }
    const [recoltes, operations, observations, bois] = await Promise.all([
      tx.recolteArbre.count({ where }), tx.operationArbre.count({ where }), tx.observationSante.count({ where }), tx.productionBois.count({ where }),
    ])
    const porte = ([[recoltes, "récolte"], [operations, "intervention"], [observations, "observation"], [bois, "production"]] as const)
      .flatMap(([n, nom]) => (n ? [`${n} ${nom}${n > 1 ? "s" : ""}${nom === "production" ? " de bois" : ""}`] : []))
    if (porte.length) {
      return NextResponse.json({ error: `Ce lot porte ${porte.join(", ")}. Il est conservé avec leur historique : s’il n’est plus en place, clôturez-le.` }, { status: 409 })
    }
    await tx.lotArbres.delete({ where: { id, userId } })
    return NextResponse.json({ ok: true })
  })
}
