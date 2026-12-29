/**
 * Clôture d'un exercice (évolution E63) : verrou, états figés, à-nouveaux, réouverture.
 *
 * Clore pose d'abord le verrou (`en_cours`) puis calcule les états : aucune écriture ne
 * peut se glisser entre les deux. Le verrou lui-même est tenu par la base
 * (`gleba_empreinte_exercice`, déclencheurs `exercice_clos`), pour toutes les routes,
 * les tâches planifiées et les écrans à venir.
 */
import { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { jourCivilStocke } from '@/lib/jour-civil'
import { anneesAClore, type BilanLu, type Controle, type ResumeCloture, type SoldeCompte, type StatutCloture } from './cloture'
import type { TvaPeriode } from '@/lib/kpi/tva'
import { premiereAnneeEcrite } from './amortissements'
import { FAMILLE_ESPECES } from './banque/familles-virement'
import { chargerBiens } from './immobilisations.server'
import { ErreurReglement } from './monnaie'

type Tx = Prisma.TransactionClient
/** Une clôture interrompue (arrêt du serveur) cesse de verrouiller passé ce délai ; la migration porte le même. */
const ABANDON_MS = 10 * 60_000
export const anneeCourante = () => Number(jourCivilStocke(new Date())!.slice(0, 4))
const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

/** États gardés à la clôture : la réponse des routes, telle que l'écran la lit. */
export type EtatFige = 'bilan' | 'stats' | 'tva' | 'tva:1' | 'tva:2' | 'tva:3' | 'tva:4' | 'fec'
export interface Instantane { etats: Partial<Record<EtatFige, unknown>>; controles: Controle[]; fecAbsent?: string }

const LISTE = { id: true, annee: true, edition: true, statut: true, debut: true, closLe: true, auteur: true, note: true, rouverteLe: true, rouvertePar: true, rouverteMotif: true, fecNom: true, instantane: true } as const
type LigneListe = Prisma.ClotureExerciceGetPayload<{ select: typeof LISTE }>
function resumer(c: LigneListe): ResumeCloture {
  const bilan = (c.instantane as unknown as Instantane).etats?.bilan as BilanLu | undefined
  return {
    id: c.id, annee: c.annee, edition: c.edition, statut: c.statut as StatutCloture, premiere: c.debut === null,
    closLe: c.closLe.toISOString(), auteur: c.auteur, note: c.note, rouverteLe: c.rouverteLe?.toISOString() ?? null, rouvertePar: c.rouvertePar, rouverteMotif: c.rouverteMotif,
    resultat: bilan?.passif.resultatExercice ?? null, totalBilan: bilan?.totalActif ?? null, fec: !!c.fecNom,
  }
}

/** Mouvements de banque écrits sans pièce : versements Stripe réels, dépôts et retraits d'espèces, virements entre comptes. */
const MOUVEMENTS_SANS_PIECE: Prisma.OperationBancaireWhereInput[] = [
  { famille: { in: ['payout', 'payout_cancel', 'payout_failure'] }, compte: { connexionStripe: { modeTest: false } } },
  { famille: FAMILLE_ESPECES }, { virementsSortants: { some: {} } }, { virementsEntrants: { some: {} } },
]

/**
 * Premier exercice qui porte une écriture : une pièce, un règlement, mais aussi l'usure d'un bien,
 * un prêt, une variation de stock ou un mouvement de banque, qui entrent seuls au fichier des
 * écritures. Sans eux, une année sans vente ni achat ne se proposait pas à la clôture (FB-65RVWU).
 * Un bien compte à sa première usure ou à sa sortie : un terrain gardé, ou une machine pas
 * encore en service, n'écrit rien. Un prêt repris compte dès le lendemain de sa reprise ; le premier
 * inventaire sert d'ouverture, la variation naît du deuxième.
 */
async function premiereAnnee(userId: string): Promise<number> {
  const [vente, depense, facture, reglement, operation, biens, pret, pretRepris, inventaire] = await Promise.all([
    prisma.venteManuelle.aggregate({ where: { userId }, _min: { date: true } }),
    prisma.depenseManuelle.aggregate({ where: { userId, comptable: true }, _min: { date: true } }),
    prisma.facture.aggregate({ where: { userId, statut: { in: ['emise', 'payee'] } }, _min: { date: true } }),
    prisma.reglement.aggregate({ where: { userId, annuleLe: null }, _min: { date: true } }),
    prisma.operationBancaire.aggregate({ where: { userId, statut: 'comptabilisee', OR: MOUVEMENTS_SANS_PIECE }, _min: { date: true } }),
    chargerBiens(userId),
    prisma.emprunt.aggregate({ where: { userId, repriseAu: null }, _min: { dateDeblocage: true } }),
    prisma.emprunt.aggregate({ where: { userId }, _min: { repriseAu: true } }),
    prisma.inventaireStock.findFirst({ where: { userId, statut: 'valide' }, orderBy: { date: 'asc' }, skip: 1, select: { date: true } }),
  ])
  const lendemain = (d: Date | null) => d && new Date(d.getTime() + 86_400_000)
  const dates = [vente._min.date, depense._min.date, facture._min.date, reglement._min.date, operation._min.date,
    pret._min.dateDeblocage, lendemain(pretRepris._min.repriseAu), inventaire?.date ?? null].filter((d) => d !== null)
  const annees = [...dates.map((d) => Number(jourCivilStocke(d)!.slice(0, 4))), ...biens.map(premiereAnneeEcrite).filter((a) => a !== null)]
  return annees.length ? Math.max(2000, Math.min(...annees)) : anneeCourante()
}

export async function lireClotures(userId: string): Promise<{ clotures: ResumeCloture[]; aClore: number[] }> {
  const lignes = await prisma.clotureExercice.findMany({ where: { userId, statut: { not: 'en_cours' } }, select: LISTE, orderBy: [{ annee: 'desc' }, { edition: 'desc' }] })
  const closes = lignes.filter((c) => c.statut === 'close').map((c) => c.annee)
  return { clotures: lignes.map(resumer), aClore: anneesAClore(closes, closes.length ? 0 : await premiereAnnee(userId), anneeCourante()) }
}

/** Dernière année close : une reprise de bien ou de prêt ne peut se dater qu'après elle. */
export const dernierExerciceClos = async (userId: string) => (await prisma.clotureExercice.aggregate({ where: { userId, statut: 'close' }, _max: { annee: true } }))._max.annee

export async function lireEdition(userId: string, id: number) {
  const c = await prisma.clotureExercice.findFirst({ where: { id, userId, statut: { not: 'en_cours' } }, select: { ...LISTE, soldes: true } })
  if (!c) return null
  const autres = await prisma.clotureExercice.findMany({ where: { userId, annee: c.annee, statut: { not: 'en_cours' }, id: { not: id } }, select: LISTE, orderBy: { edition: 'desc' } })
  const enVigueur = await prisma.clotureExercice.findFirst({ where: { userId, statut: 'close' }, select: { id: true }, orderBy: { annee: 'desc' } })
  const { etats, controles, fecAbsent } = c.instantane as unknown as Instantane
  return { ...resumer(c), derniere: enVigueur?.id === id, soldes: c.soldes as unknown as SoldeCompte[], etats: { bilan: etats.bilan, tva: etats.tva, trimestres: [1, 2, 3, 4].map((t) => etats[`tva:${t}` as EtatFige]) }, controles, fecAbsent: fecAbsent ?? null,
    precedentes: autres.map(resumer), etatsPrecedents: (() => { const p = autres.find((a) => a.edition < c.edition); return p ? { edition: p.edition, bilan: (p.instantane as unknown as Instantane).etats.bilan } : null })() }
}

export const lireFecFige = (userId: string, id: number) => prisma.clotureExercice.findFirst({ where: { id, userId, statut: { not: 'en_cours' }, fec: { not: null } }, select: { fec: true, fecNom: true, edition: true } })

export interface Cadre { figee: { id: number; edition: number; closLe: Date } | null; ouverture: { id: number } | null }
/** Ce que l'exercice doit à ses clôtures : la sienne, et celle de l'année d'avant pour son ouverture. */
export async function cadreExercice(userId: string, annee: number): Promise<Cadre> {
  const lignes = await prisma.clotureExercice.findMany({ where: { userId, annee: { in: [annee, annee - 1] }, statut: 'close' }, select: { id: true, annee: true, edition: true, closLe: true } })
  return { figee: lignes.find((c) => c.annee === annee) ?? null, ouverture: lignes.find((c) => c.annee === annee - 1) ?? null }
}
export async function etatFige(id: number, cle: EtatFige): Promise<unknown> {
  const c = await prisma.clotureExercice.findUniqueOrThrow({ where: { id }, select: { instantane: true } })
  return (c.instantane as unknown as Instantane).etats[cle]
}
/** TVA gardée d'un exercice clos, pour l'aide à la déclaration ; `null` tant qu'il est ouvert. */
export async function tvaFigee(userId: string, annee: number, trimestre: string): Promise<TvaPeriode | null> {
  const { figee } = await cadreExercice(userId, annee)
  return figee ? (((await etatFige(figee.id, (trimestre ? `tva:${trimestre}` : 'tva') as EtatFige)) ?? null) as TvaPeriode | null) : null
}
export async function soldesDeCloture(id: number): Promise<SoldeCompte[]> {
  return (await prisma.clotureExercice.findUniqueOrThrow({ where: { id }, select: { soldes: true } })).soldes as unknown as SoldeCompte[]
}

/** Attend les écritures en cours et retient les suivantes : elles verront la clôture. */
const verrouExclusif = (tx: Tx, userId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'gleba:cloture:' + userId}))`

/** Pose le verrou, daté par la base qui le tient. Les états se calculent ensuite, sur des écritures qui ne bougent plus. */
export async function verrouillerExercice(userId: string, annee: number, auteur: string | null, note: string | null): Promise<number> {
  const premiere = await premiereAnnee(userId)
  return prisma.$transaction(async (tx) => {
    await verrouExclusif(tx, userId)
    await tx.clotureExercice.deleteMany({ where: { userId, statut: 'en_cours', closLe: { lt: new Date(Date.now() - ABANDON_MS) } } })
    const vigueur = await tx.clotureExercice.findMany({ where: { userId, statut: { not: 'rouverte' } }, select: { annee: true, statut: true } })
    if (vigueur.some((c) => c.statut === 'en_cours')) throw new ErreurReglement('Une clôture est déjà en cours. Patientez une minute, puis rechargez la page.')
    if (vigueur.some((c) => c.annee === annee)) throw new ErreurReglement(`L’exercice ${annee} est déjà clos.`)
    const possibles = anneesAClore(vigueur.map((c) => c.annee), premiere, anneeCourante())
    if (!possibles.includes(annee)) throw new ErreurReglement(annee >= anneeCourante() ? `L’exercice ${annee} n’est pas terminé : il pourra se clore à partir du 1er janvier ${annee + 1}.` : possibles.length ? `Les exercices se closent dans l’ordre : ${possibles.length === 1 ? `le prochain est ${possibles[0]}` : 'choisissez-en un de la liste'}.` : 'Il n’y a aucun exercice à clore.')
    const edition = ((await tx.clotureExercice.aggregate({ where: { userId, annee }, _max: { edition: true } }))._max.edition ?? 0) + 1
    const { id } = await tx.clotureExercice.create({ data: { userId, annee, edition, debut: vigueur.length ? jour(`${annee}-01-01`) : null, fin: jour(`${annee}-12-31`), auteur, note }, select: { id: true } })
    await tx.$executeRaw`UPDATE clotures_exercices SET empreinte = gleba_empreinte_exercice(user_id, debut, fin) WHERE id = ${id}`
    return id
  }, { timeout: 60_000, maxWait: 10_000 })
}

export const abandonnerCloture = (userId: string, id: number) => prisma.clotureExercice.deleteMany({ where: { id, userId, statut: 'en_cours' } })

export async function acheverCloture(userId: string, id: number, etats: Instantane, fec: { nom: string; texte: string } | null, soldes: SoldeCompte[]): Promise<void> {
  // Passé le délai, le verrou ne tenait plus : des écritures ont pu changer sous les états calculés.
  const { count } = await prisma.clotureExercice.updateMany({ where: { id, userId, statut: 'en_cours', closLe: { gt: new Date(Date.now() - ABANDON_MS + 30_000) } }, data: { statut: 'close', closLe: new Date(), instantane: etats as unknown as Prisma.InputJsonValue, soldes: soldes as unknown as Prisma.InputJsonValue, fecNom: fec?.nom ?? null, fec: fec?.texte ?? null } })
  if (!count) throw new ErreurReglement('La clôture a été interrompue. Recommencez.')
}

/** Lève le verrou du dernier exercice clos. Son édition reste lisible, avec l'auteur et le motif. */
export async function rouvrirExercice(userId: string, id: number, auteur: string | null, motif: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
    await verrouExclusif(tx, userId)
    const [derniere] = await tx.clotureExercice.findMany({ where: { userId, statut: { not: 'rouverte' } }, select: { id: true, annee: true, statut: true }, orderBy: { annee: 'desc' }, take: 1 })
    const c = await tx.clotureExercice.findFirst({ where: { id, userId }, select: { annee: true, statut: true } })
    if (!c) throw new ErreurReglement('Clôture introuvable. Rechargez la page.', 404)
    if (c.statut === 'rouverte') throw new ErreurReglement(`L’exercice ${c.annee} est déjà rouvert.`)
    if (derniere?.id !== id || c.statut !== 'close') throw new ErreurReglement(`Rouvrez d’abord l’exercice ${derniere?.annee} : il reprend les soldes de ${c.annee}.`)
    await tx.clotureExercice.update({ where: { id }, data: { statut: 'rouverte', rouverteLe: new Date(), rouvertePar: auteur, rouverteMotif: motif } })
    return c.annee
  })
}

/** Faits de l'année que les états ne disent pas. */
export async function faitsDeLAnnee(userId: string, annee: number) {
  const periode = { gte: new Date(annee, 0, 1), lte: new Date(annee, 11, 31, 23, 59, 59, 999) }
  const [brouillons, relevesATraiter] = await Promise.all([
    prisma.facture.count({ where: { userId, statut: 'brouillon', date: periode } }),
    prisma.operationBancaire.count({ where: { userId, statut: 'comptabilisee', famille: 'releve', date: periode, reglements: { none: { annuleLe: null } }, virementsSortants: { none: {} }, virementsEntrants: { none: {} } } }),
  ])
  return { brouillons, relevesATraiter }
}
