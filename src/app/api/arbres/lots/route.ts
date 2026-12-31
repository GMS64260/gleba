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
import { bilanLot } from "@/lib/verger/mouvements-lot"
import { momentDeCloture, ROUVERTURE_IMPOSSIBLE } from "@/lib/verger/mouvements-lot.server"
import { INCREMENT_VERSION } from "@/lib/api/version-fiche"
import { jourCivilStocke, jourLocalISO } from "@/lib/jour-civil"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"
import { figerIdentiteDesRecoltes } from "@/lib/verger/identite-fruit.server"

const include = { parcelleGeo: { select: { id: true, nom: true, usage: true, couches: true } } } as const

const refusVerger = (err: unknown) => {
  const clos = refusExerciceClos(err)
  if (clos) return clos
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
  const lots = await prisma.lotArbres.findMany({
    where: { userId },
    include: { ...include, mouvements: { select: { type: true, quantite: true, date: true } }, _count: { select: { arbresIssus: true } } },
    orderBy: { nom: "asc" },
  })
  // Comme GET /api/arbres : le formulaire de récolte prévient hors saison avec
  // la période de la variété, la même règle que la route.
  const periodes = await chargerPeriodesRecolteVarietes(prisma, userId, lots)
  return NextResponse.json(lots.map((lot) => {
    const { mouvements, _count, ...fiche } = lot
    // Journal daté : le formulaire de récolte en déduit l'effectif d'un jour passé.
    return { ...fiche, mouvements, bilan: bilanLot(lot.effectif, mouvements), arbresIssus: _count.arbresIssus, periodeRecolteVariete: periodes.get(lot) ?? null }
  }))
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
    // Une perte ou un passage en fiches noté pendant que la fenêtre était ouverte : son ancien effectif ne l'efface pas.
    if (body.effectifVu !== undefined && Number(body.effectifVu) !== existing.effectif) {
      return NextResponse.json({ error: `Ce lot compte maintenant ${existing.effectif} arbres, et non ${Number(body.effectifVu)} : rien n’a été enregistré. Rouvrez-le pour partir de l’effectif à jour.`, champ: "effectif" }, { status: 409 })
    }
    const merged = { ...existing, ...body }
    const cloture = lireClotureLot(body.closLe)
    const closLe = cloture === undefined ? existing.closLe : cloture
    const validation = validerLotArbres(merged, { clos: closLe !== null })
    if (validation) {
      return NextResponse.json({ error: existing.effectif === 0 && !closLe
        ? "Ce lot est vide : pour le rouvrir, indiquez combien d’arbres y sont en place, ou annulez le mouvement qui l’a vidé."
        : validation, champ: "effectif" }, { status: 400 })
    }
    const parcelleGeoId = String(merged.parcelleGeoId)
    const espece = String(merged.espece).trim()
    // Sa propre parcelle, déclassée après l'arrachage, n'empêche ni de le clore ni de le rouvrir.
    if (parcelleGeoId !== existing.parcelleGeoId && !await parcelleVerger(tx, userId, parcelleGeoId)) return NextResponse.json({ error: "Parcelle verger invalide" }, { status: 400 })
    // Clos, il ne suit plus rien : la parcelle peut avoir été replantée arbre par arbre.
    // Un double suivi déjà en place (« Pêcher » et « Pecher », accepté avant le 2026-12-28)
    // ne bloque pas la correction du reste : seul un changement de parcelle ou d'espèce se contrôle.
    const rattachementChange = parcelleGeoId !== existing.parcelleGeoId || normalizeReferentielKey(espece) !== normalizeReferentielKey(existing.espece)
    const suivi = !closLe && (rattachementChange || existing.closLe) ? await suiviIndividuelExiste(tx, userId, parcelleGeoId, espece, id, rattachementChange ? undefined : await momentDeCloture(tx, userId, existing)) : null
    if (suivi) {
      return NextResponse.json({ error: existing.closLe
        ? ROUVERTURE_IMPOSSIBLE(suivi)
        : SUIVI_DEJA_INDIVIDUEL(suivi) }, { status: 409 })
    }
    const datePlantation = merged.datePlantation ? new Date(merged.datePlantation) : null
    await exigerPlantationAvantRecoltes(tx, userId, [existing], datePlantation, 'lot')
    // Les mouvements d'effectif ne se relisent que si la clôture ou la plantation change de jour.
    const bornesChangees = jourCivilStocke(closLe) !== jourCivilStocke(existing.closLe) || jourCivilStocke(datePlantation) !== jourCivilStocke(existing.datePlantation)
    if (closLe) await exigerClotureCoherente(tx, userId, { id, datePlantation }, closLe, { mouvements: bornesChangees })
    const effectif = Number(merged.effectif)
    // L'effectif corrigé garde sa trace, comme une perte : datée d'aujourd'hui, ou de la clôture.
    if (effectif !== existing.effectif) {
      const jour = [jourLocalISO(new Date()), ...(closLe ? [jourCivilStocke(closLe)!] : [])].sort()[0]
      await tx.mouvementLotArbres.create({ data: { userId, lotArbresId: id, date: new Date(`${jour}T00:00:00.000Z`), type: "correction", quantite: effectif - existing.effectif, effectifApres: effectif } })
    }
    // Espèce ou variété corrigée : les anciennes récoltes du rang gardent ce que sa fiche disait.
    await figerIdentiteDesRecoltes(tx, userId, { lotArbresId: id }, existing, { espece, variete: merged.variete?.trim() || null })
    return NextResponse.json(await tx.lotArbres.update({ where: { id, userId }, data: {
      nom: String(merged.nom).trim(), espece, effectif, parcelleGeoId,
      variete: merged.variete?.trim() || null, datePlantation, closLe,
      notes: merged.notes?.trim() || null, ...INCREMENT_VERSION,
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
    const [recoltes, operations, observations, bois, mouvements, fiches] = await Promise.all([
      tx.recolteArbre.count({ where }), tx.operationArbre.count({ where }), tx.observationSante.count({ where }), tx.productionBois.count({ where }),
      tx.mouvementLotArbres.count({ where: { ...where, type: { not: "correction" } } }), tx.arbre.count({ where: { userId, lotOrigineId: id } }),
    ])
    const porte = ([[recoltes, "récolte"], [operations, "intervention"], [observations, "observation"], [bois, "production"], [mouvements, "mouvement"], [fiches, "arbre"]] as const)
      .flatMap(([n, nom]) => (n ? [`${n} ${nom}${n > 1 ? "s" : ""}${{ production: " de bois", mouvement: " d’effectif", arbre: " passé en fiche" }[nom as string] ?? ""}`] : []))
    if (porte.length) {
      return NextResponse.json({ error: `Ce lot porte ${porte.join(", ")}. Il est conservé avec leur historique : s’il n’est plus en place, clôturez-le.` }, { status: 409 })
    }
    await tx.lotArbres.delete({ where: { id, userId } })
    return NextResponse.json({ ok: true })
  })
}
