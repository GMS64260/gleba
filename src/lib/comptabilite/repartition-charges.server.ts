/** Clés de partage des charges communes (E65) : lecture pour les rapports, saisie et historique. */
import type { Prisma } from '@prisma/client'
import { CODE_FICHE_CHANGEE } from '@/lib/api/etat-vu'
import prisma from '@/lib/prisma'
import { arrondiEuros } from './arrondi'
import { deviseCouranteExploitation } from './devise-reglement'
import { bucketModuleCompta } from './modules'
import { ErreurReglement } from './monnaie'
import { decimalesMontant } from './prix-unitaire'
import { AUCUN_PARTAGE, lireCle, repartirCharge, type CleRepartition, type RepartitionDemandee } from './repartition-charges'

type Db = Prisma.TransactionClient

/** Clé en vigueur de chaque dépense partagée du compte. */
export async function chargerCles(userId: string, db: Db = prisma): Promise<Map<number, CleRepartition>> {
  const lues = await db.repartitionCharge.findMany({ where: { userId, remplaceeLe: null }, select: { depenseId: true, base: true, parts: true } })
  return new Map(lues.flatMap((r) => { const cle = lireCle(r); return cle ? [[r.depenseId, cle] as const] : [] }))
}

const jourDe = (d: Date) => d.toISOString().slice(0, 10)

async function lireDepense(db: Db, userId: string, id: number) {
  const depense = await db.depenseManuelle.findFirst({ where: { id, userId }, select: { id: true, description: true, date: true, montant: true, module: true, auto: true, comptable: true } })
  if (!depense) throw new ErreurReglement('Dépense introuvable.', 404)
  return depense
}

/** Ce que Gleba a noté sur la période, pour proposer des parts. `null` : rien de noté, à saisir. */
async function mesures(userId: string, du: string, au: string) {
  const date = { gte: new Date(du), lt: new Date(Date.parse(au) + 86_400_000) }
  const [interventions, operations, planches, parcelles] = await Promise.all([
    prisma.intervention.findMany({ where: { userId, fait: true, date }, select: { dureeMinutes: true, nbPersonnes: true, arbreId: true } }),
    prisma.operationArbre.findMany({ where: { userId, fait: true, date }, select: { tempsHeures: true, dureeMinutes: true, nbPersonnes: true } }),
    prisma.planche.aggregate({ where: { userId }, _sum: { surface: true } }),
    prisma.parcelleGeo.findMany({ where: { userId }, select: { surface: true, couches: true } }),
  ])
  const heures = (minutes: number) => (minutes > 0 ? Math.round(minutes / 6) / 10 : null)
  const minutes = (t: { dureeMinutes: number | null; nbPersonnes: number | null }) => (t.dureeMinutes ?? 0) * (t.nbPersonnes ?? 1)
  const somme = <T,>(l: T[], f: (x: T) => number) => l.reduce((s, x) => s + f(x), 0)
  // Une parcelle qui porte deux ateliers ne dit pas combien va à chacun : elle ne compte pour aucun.
  const parcellesDe = (...couches: string[]) => { const m2 = somme(parcelles.filter((p) => p.couches.length > 0 && p.couches.every((c) => couches.includes(c))), (p) => (p.surface ?? 0) * 10_000); return m2 > 0 ? Math.round(m2) : null }
  return {
    heures: {
      potager: heures(somme(interventions.filter((i) => i.arbreId === null), minutes)),
      verger: heures(somme(operations, (o) => (o.tempsHeures != null ? o.tempsHeures * 60 : minutes(o))) + somme(interventions.filter((i) => i.arbreId !== null), minutes)),
      elevage: null,
    },
    surface: { potager: planches._sum.surface ? Math.round(planches._sum.surface) : null, verger: parcellesDe('VERGER'), elevage: parcellesDe('ELEVAGE', 'PATURAGE') },
  }
}

export async function lireRepartition(userId: string, depenseId: number, periode?: { du: string; au: string }) {
  const [depense, cles, exploitation] = await Promise.all([
    lireDepense(prisma, userId, depenseId),
    prisma.repartitionCharge.findMany({ where: { userId, depenseId }, orderBy: { createdAt: 'desc' } }),
    prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }),
  ])
  const annee = depense.date.getUTCFullYear(), devise = deviseCouranteExploitation(exploitation), decimales = decimalesMontant(devise)
  const vues = cles.flatMap((c) => {
    const cle = lireCle(c)
    return cle ? [{ id: c.id, ...cle, ...repartirCharge(depense.montant, cle, decimales), du: jourDe(c.du), au: jourDe(c.au), auteur: c.auteur, creeeLe: c.createdAt.toISOString(), remplaceeLe: c.remplaceeLe?.toISOString() ?? null, remplaceePar: c.remplaceePar, remplaceeMotif: c.remplaceeMotif }] : []
  })
  const active = vues.find((c) => c.remplaceeLe === null) ?? null
  const du = periode?.du ?? active?.du ?? `${annee}-01-01`, au = periode?.au ?? active?.au ?? `${annee}-12-31`
  return {
    depense: { id: depense.id, description: depense.description, date: jourDe(depense.date), montant: depense.montant, atelier: bucketModuleCompta(depense.module) }, devise,
    active, historique: vues.filter((c) => c.remplaceeLe !== null), periode: { du, au }, mesures: await mesures(userId, du, au),
  }
}

/** Le partage en vigueur n'est plus celui que la fenêtre montrait : rien n'est remplacé ni retiré. */
export class RepartitionChangee extends ErreurReglement {
  readonly code = CODE_FICHE_CHANGEE
  constructor() { super('Le partage de cette dépense a été modifié ailleurs depuis l’ouverture de la fenêtre : rien n’a été changé. Vérifiez celui du moment avant de recommencer.', 409) }
}

/**
 * Remplace la clé en vigueur (ou la retire). Elle reste lisible, avec qui l'a changée et pourquoi.
 *
 * `vue` : identifiant du partage que l'écran montrait, « aucun » s'il n'y en avait pas ; absent (`null`), rien n'est
 * comparé. Retirer un partage à 60 / 40 resté ouvert supprimait à la place celui à 25 / 75 fait entre-temps
 * (fiche du 2027-01-01).
 */
export async function enregistrerRepartition(userId: string, auteur: string | null, depenseId: number, demande: RepartitionDemandee | null, motif: string | null, vue: string | null = null): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM depenses_manuelles WHERE id = ${depenseId} AND user_id = ${userId} FOR UPDATE`
    const depense = await lireDepense(tx, userId, depenseId)
    if (depense.auto) throw new ErreurReglement('Cette dépense est générée par un autre écran : elle suit l’atelier de sa source.', 409)
    if (!depense.comptable) throw new ErreurReglement('Ce coût interne n’est pas une charge comptable : il ne se partage pas.', 409)
    const active = await tx.repartitionCharge.findFirst({ where: { userId, depenseId, remplaceeLe: null } })
    if (vue !== null && vue !== (active?.id ?? AUCUN_PARTAGE)) throw new RepartitionChangee()
    if (!demande && !active) throw new ErreurReglement('Cette dépense n’est pas partagée. Rechargez la page.', 409)
    if (active && !motif) throw new ErreurReglement('Indiquez pourquoi la répartition change.', 400)
    const total = demande?.parts.reduce((s, p) => s + p.valeur, 0) ?? 0
    if (demande?.base === 'montant' && total > arrondiEuros(Math.abs(depense.montant)) + 0.004) throw new ErreurReglement('Les parts dépassent le montant de la dépense.', 400)
    if (active) await tx.repartitionCharge.update({ where: { id: active.id }, data: { remplaceeLe: new Date(), remplaceePar: auteur, remplaceeMotif: motif } })
    if (demande) await tx.repartitionCharge.create({ data: { userId, depenseId, base: demande.base, parts: demande.parts.filter((p) => p.valeur > 0), du: new Date(demande.du), au: new Date(demande.au), auteur } })
  })
}
