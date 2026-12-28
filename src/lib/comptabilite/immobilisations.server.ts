/** Biens durables (évolution E66) : lecture, saisie, et ce qu'ils pèsent dans les comptes. Règles : `amortissements.ts`. */
import type { Immobilisation, Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { jourCivilStocke } from '@/lib/jour-civil'
import {
  amortiAu, dotation, lirePartsAteliers, MOTIFS_SORTIE, natureImmobilisation, planAmortissement, presentAu, resultatSortie,
  type AnneeAmortie, type BienDurable, type ImmobilisationDemandee, type MotifSortie, type NatureImmobilisation, type PartsAteliers, type SortieDemandee,
} from './amortissements'
import { deviseCouranteExploitation } from './devise-reglement'
import { comptesDeLAchat, type ComptesAchat, type MouvementsBiens } from './ecritures-biens'
import { bucketModuleCompta } from './modules'
import { enCentimes, entierCentimes, ErreurReglement } from './monnaie'
import { estMaterielImmobilise } from './plan-comptable-agricole'
import { chargerHistoriqueRegimeTva, collecteTvaAu } from './regime-tva-historique'
import { chargerCles } from './repartition-charges.server'
import { lignesParAtelier } from './repartition-charges'

type Db = Prisma.TransactionClient | typeof prisma
/** Seule catégorie de dépense portée au bilan (`estMaterielImmobilise`). */
const CATEGORIE_IMMOBILISEE = 'materiel'
export const jourSql = (d: Date) => d.toISOString().slice(0, 10)
const versDate = (jour: string) => new Date(`${jour}T00:00:00.000Z`)

export type BienLu = BienDurable & { id: number; libelle: string; nature: NatureImmobilisation; depenseId: number | null; acquisLe: string; ateliers: PartsAteliers; motif: MotifSortie | null; venteId: number | null; devise: string }
export const lireBien = (i: Immobilisation): BienLu => ({
  id: i.id, libelle: i.libelle, nature: natureImmobilisation(i.nature), depenseId: i.depenseId, devise: i.devise,
  base: entierCentimes(i.montantCentimes), acquisLe: jourSql(i.dateAcquisition), miseEnService: jourSql(i.miseEnService), dureeMois: i.dureeMois,
  reprise: i.repriseAu && i.repriseAmortiCentimes !== null ? { au: jourSql(i.repriseAu), amorti: entierCentimes(i.repriseAmortiCentimes) } : null,
  ateliers: lirePartsAteliers(i.ateliers), cedeLe: i.cedeLe ? jourSql(i.cedeLe) : null, motif: i.motifSortie && Object.hasOwn(MOTIFS_SORTIE, i.motifSortie) ? (i.motifSortie as MotifSortie) : null, venteId: i.venteId,
})
export const chargerBiens = async (userId: string, db: Db = prisma): Promise<BienLu[]> => (await db.immobilisation.findMany({ where: { userId }, orderBy: [{ dateAcquisition: 'desc' }, { id: 'desc' }] })).map(lireBien)

/** Montant qu'un achat porte au bilan : hors taxe quand la ferme récupère la TVA, sinon tout le prix payé. */
export async function montantRetenu(db: Db, userId: string, d: { date: Date; montant: number; montantHT: number | null; tauxTVA: number }, historique?: Awaited<ReturnType<typeof chargerHistoriqueRegimeTva>>, regime?: string | null): Promise<number> {
  const h = historique ?? await chargerHistoriqueRegimeTva(db as Prisma.TransactionClient, userId)
  const actuel = regime !== undefined ? regime : (await db.exploitation.findUnique({ where: { userId }, select: { regimeTva: true } }))?.regimeTva
  return enCentimes(collecteTvaAu(h, d.date, actuel) ? d.montantHT ?? d.montant / (1 + d.tauxTVA / 100) : d.montant)
}

export interface AchatSansFiche { id: number; date: string; description: string; fournisseur: string | null; montant: number; montantRetenu: number; ateliers: PartsAteliers }
export interface FicheBien extends Omit<BienLu, 'base' | 'reprise'> {
  montant: number; reprise: { au: string; amorti: number } | null; notes: string | null; version: number; auteur: string | null; creeLe: string
  plan: AnneeAmortie[]; amorti: number; net: number; dotationAnnee: number
  achat: { id: number; description: string; date: string; montant: number; numeroPiece: string | null; pjUrl: string | null } | null
  sortie: { net: number; prix: number; ecart: number; vente: { id: number; description: string; date: string } | null } | null
  emprunts: { id: number; libelle: string }[]
  /** Ce qui ne va pas : achat supprimé ou changé depuis. */
  alerte: string | null
  historique: { le: string; par: string | null; quoi: string }[]
}

/** Prix de sortie hors taxe : celui de la vente reliée. */
const prixVente = (v: { montant: number; montantHT: number | null } | null | undefined) => (v ? enCentimes(v.montantHT ?? v.montant) : 0)

export async function lireImmobilisations(userId: string, jour: string): Promise<{ biens: FicheBien[]; aCompleter: AchatSansFiche[]; ventes: { id: number; date: string; description: string; montant: number }[]; devise: string; totaux: { brut: number; amorti: number; net: number; dotation: number } }> {
  const annee = Number(jour.slice(0, 4))
  const [lues, exploitation, historiqueTva, achats, cles] = await Promise.all([
    prisma.immobilisation.findMany({ where: { userId }, orderBy: [{ dateAcquisition: 'desc' }, { id: 'desc' }], include: { depense: true, vente: true, emprunts: { select: { id: true, libelle: true } } } }),
    prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true, regimeTva: true } }),
    chargerHistoriqueRegimeTva(prisma, userId),
    prisma.depenseManuelle.findMany({ where: { userId, comptable: true, categorie: CATEGORIE_IMMOBILISEE, date: { lte: new Date(`${jour}T23:59:59.999Z`) } }, include: { immobilisations: { select: { montantCentimes: true } } }, orderBy: { date: 'desc' } }),
    chargerCles(userId),
  ])
  const retenu = (d: { date: Date; montant: number; montantHT: number | null; tauxTVA: number }) => montantRetenu(prisma, userId, d, historiqueTva, exploitation?.regimeTva ?? null)
  const parAchat = new Map<number, number>()
  for (const i of lues) if (i.depenseId) parAchat.set(i.depenseId, (parAchat.get(i.depenseId) ?? 0) + entierCentimes(i.montantCentimes))
  const biens = await Promise.all(lues.map(async (i): Promise<FicheBien> => {
    const b = lireBien(i), amorti = amortiAu(b, jour), present = presentAu(b, jour)
    const plafond = i.depense ? await retenu(i.depense) : null
    const { base, ...reste } = b
    return {
      ...reste, montant: base / 100, reprise: b.reprise && { au: b.reprise.au, amorti: b.reprise.amorti / 100 }, notes: i.notes, version: i.version, auteur: i.auteur, creeLe: i.createdAt.toISOString(),
      plan: planAmortissement(b).map((a) => ({ annee: a.annee, dotation: a.dotation / 100, amorti: a.amorti / 100, net: a.net / 100 })),
      amorti: amorti / 100, net: present ? (base - amorti) / 100 : 0, dotationAnnee: dotation(b, annee, jour) / 100,
      achat: i.depense && { id: i.depense.id, description: i.depense.description, date: jourCivilStocke(i.depense.date)!, montant: i.depense.montant, numeroPiece: i.depense.numeroPiece, pjUrl: i.depense.pjUrl },
      sortie: b.cedeLe ? (() => { const prix = prixVente(i.vente), r = resultatSortie(b, prix); return { net: r.net / 100, prix: prix / 100, ecart: r.ecart / 100, vente: i.vente && { id: i.vente.id, description: i.vente.description, date: jourCivilStocke(i.vente.date)! } } })() : null,
      emprunts: i.emprunts,
      alerte: plafond !== null && parAchat.get(i.depenseId!)! > plafond ? 'L’achat vaut maintenant moins que le montant retenu. Vérifiez l’un des deux.'
        : b.motif === 'vente' && !i.vente ? 'La vente de ce bien n’est pas reliée : son prix compte pour zéro.' : null,
      historique: (Array.isArray(i.historique) ? i.historique : []) as FicheBien['historique'],
    }
  }))
  const aCompleter: AchatSansFiche[] = []
  for (const d of achats) if (d.immobilisations.length === 0) {
    const montant = await retenu(d)
    if (montant > 0) aCompleter.push({ id: d.id, date: jourCivilStocke(d.date)!, description: d.description, fournisseur: d.fournisseurNom, montant: d.montant, montantRetenu: montant / 100, ateliers: partsDeLAchat(d, cles.get(d.id)) })
  }
  const presents = lues.map(lireBien).filter((b) => presentAu(b, jour)), brut = presents.reduce((s, b) => s + b.base, 0), amorti = presents.reduce((s, b) => s + amortiAu(b, jour), 0)
  const dejaReliees = new Set(lues.flatMap((i) => (i.venteId ? [i.venteId] : [])))
  const ventes = (await prisma.venteManuelle.findMany({ where: { userId, auto: false, montant: { gt: 0 }, date: { gte: versDate(`${annee - 1}-01-01`) } }, select: { id: true, date: true, description: true, montant: true, montantHT: true, categorie: true }, orderBy: { date: 'desc' }, take: 300 }))
    .filter((v) => !dejaReliees.has(v.id)).sort((a, b) => Number(b.categorie === 'cession_materiel') - Number(a.categorie === 'cession_materiel'))
    .map((v) => ({ id: v.id, date: jourCivilStocke(v.date)!, description: v.description, montant: prixVente(v) / 100 }))
  return { biens, aCompleter, ventes, devise: deviseCouranteExploitation(exploitation), totaux: { brut: brut / 100, amorti: amorti / 100, net: (brut - amorti) / 100, dotation: lues.map(lireBien).reduce((s, b) => s + dotation(b, annee, jour), 0) / 100 } }
}

/** Ateliers de l'achat : sa clé de partage s'il en a une, sinon le sien. */
function partsDeLAchat(d: { montant: number; module: string | null }, cle: Parameters<typeof lignesParAtelier>[2]): PartsAteliers {
  const parts = lignesParAtelier({ montant: d.montant }, bucketModuleCompta(d.module), cle, 2).filter((p) => p.montant > 0)
  const total = parts.reduce((s, p) => s + p.montant, 0)
  if (parts.length < 2 || total <= 0) return [{ atelier: parts[0]?.atelier ?? 'autre', part: 100 }]
  const pourcents = parts.map((p) => Math.round((p.montant / total) * 10_000) / 100)
  pourcents[0] = Math.round((100 - pourcents.slice(1).reduce((s, p) => s + p, 0)) * 100) / 100
  return parts.map((p, i) => ({ atelier: p.atelier, part: pourcents[i] }))
}

const noter = (ancien: Prisma.JsonValue, par: string | null, quoi: string): Prisma.InputJsonValue => [...(Array.isArray(ancien) ? ancien : []), { le: new Date().toISOString(), par, quoi }].slice(-50) as Prisma.InputJsonValue

export async function enregistrerImmobilisation(userId: string, auteur: string | null, id: number | null, d: ImmobilisationDemandee, versionLue?: number): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const ancienne = id === null ? null : await verrouiller(tx, userId, id, versionLue)
    if (d.depenseId !== null) {
      await tx.$queryRaw`SELECT id FROM depenses_manuelles WHERE id = ${d.depenseId} AND user_id = ${userId} FOR UPDATE`
      const achat = await tx.depenseManuelle.findFirst({ where: { id: d.depenseId, userId, comptable: true }, include: { immobilisations: { select: { id: true, montantCentimes: true } } } })
      if (!achat) throw new ErreurReglement('Cet achat n’existe plus. Rechargez la page.', 409)
      // La TVA et le bilan d'un bien durable suivent la catégorie de son achat.
      if (!estMaterielImmobilise(achat.categorie)) throw new ErreurReglement('Rangez d’abord cet achat dans « Matériel agricole » (Comptabilité > Transactions).', 409)
      if (jourCivilStocke(achat.date) !== d.dateAcquisition) throw new ErreurReglement('La date d’achat est celle de la facture. Rechargez la page.', 409)
      if (d.reprise) throw new ErreurReglement('Un achat noté dans Gleba n’est pas une reprise : ses amortissements se calculent depuis la mise en service.', 400)
      const plafond = await montantRetenu(tx, userId, achat), ailleurs = achat.immobilisations.filter((i) => i.id !== id).reduce((s, i) => s + entierCentimes(i.montantCentimes), 0)
      if (ailleurs + enCentimes(d.montant) > plafond) throw new ErreurReglement(ailleurs > 0 ? 'Avec les autres biens de cette facture, le montant dépasse l’achat.' : 'Le montant dépasse celui de l’achat, hors taxe récupérée.', 400)
    }
    if (ancienne?.cedeLe && (jourSql(ancienne.cedeLe) < d.miseEnService || (d.reprise && jourSql(ancienne.cedeLe) <= d.reprise.au))) throw new ErreurReglement('Ce bien est sorti avant cette date. Annulez d’abord sa sortie.', 409)
    const exploitation = await tx.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } })
    const data = {
      libelle: d.libelle, nature: d.nature, depenseId: d.depenseId, montantCentimes: BigInt(enCentimes(d.montant)), dateAcquisition: versDate(d.dateAcquisition), miseEnService: versDate(d.miseEnService), dureeMois: d.dureeMois,
      repriseAu: d.reprise ? versDate(d.reprise.au) : null, repriseAmortiCentimes: d.reprise ? BigInt(enCentimes(d.reprise.amorti)) : null, ateliers: d.ateliers, notes: d.notes || null,
    }
    if (!ancienne) return (await tx.immobilisation.create({ data: { ...data, userId, auteur, devise: deviseCouranteExploitation(exploitation) } })).id
    const avant = lireBien(ancienne), apres = { base: enCentimes(d.montant), mise: d.miseEnService, duree: d.dureeMois, reprise: d.reprise ? `${enCentimes(d.reprise.amorti)}@${d.reprise.au}` : null }
    // Ce qui change les comptes laisse une trace lisible : le montant, la mise en service, la durée, la reprise.
    const quoi = [
      avant.base !== apres.base && `montant ${(avant.base / 100).toFixed(2).replace('.', ',')}`, avant.miseEnService !== apres.mise && `mise en service le ${avant.miseEnService.split('-').reverse().join('/')}`,
      avant.dureeMois !== apres.duree && `durée de ${avant.dureeMois ?? 0} mois`, (avant.reprise ? `${avant.reprise.amorti}@${avant.reprise.au}` : null) !== apres.reprise && `reprise ${avant.reprise ? `de ${(avant.reprise.amorti / 100).toFixed(2).replace('.', ',')} amortis` : 'absente'}`,
    ].filter(Boolean)
    await tx.immobilisation.update({ where: { id: ancienne.id }, data: { ...data, ...INCREMENT_VERSION, ...(quoi.length ? { historique: noter(ancienne.historique, auteur, `Avant : ${quoi.join(', ')}.`) } : {}) } })
    return ancienne.id
  })
}

async function verrouiller(tx: Prisma.TransactionClient, userId: string, id: number, versionLue?: number) {
  await tx.$queryRaw`SELECT id FROM immobilisations WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
  const i = await tx.immobilisation.findFirst({ where: { id, userId } })
  if (!i) throw new ErreurReglement('Ce bien n’existe plus. Rechargez la page.', 404)
  if (versionLue !== undefined && versionLue !== i.version) throw new FicheModifieeAilleurs(i.libelle, i.version)
  return i
}

/** Sortie du bien (vente, rebut, sinistre) ; `null` l'annule. */
export async function sortirImmobilisation(userId: string, auteur: string | null, id: number, demande: SortieDemandee | null, versionLue?: number): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const i = await verrouiller(tx, userId, id, versionLue)
    if (!demande) {
      if (!i.cedeLe) throw new ErreurReglement('Ce bien n’est pas sorti. Rechargez la page.', 409)
      await tx.immobilisation.update({ where: { id }, data: { cedeLe: null, motifSortie: null, venteId: null, ...INCREMENT_VERSION, historique: noter(i.historique, auteur, `Sortie du ${jourSql(i.cedeLe).split('-').reverse().join('/')} annulée.`) } })
      return
    }
    if (i.cedeLe) throw new ErreurReglement('Ce bien est déjà sorti. Annulez d’abord cette sortie.', 409)
    if (demande.cedeLe < jourSql(i.dateAcquisition) || (i.repriseAu && demande.cedeLe <= jourSql(i.repriseAu))) throw new ErreurReglement(i.repriseAu ? 'La sortie doit suivre la reprise de ce bien.' : 'La sortie ne peut pas précéder l’achat.', 400)
    if (demande.cedeLe > jourCivilStocke(new Date())!) throw new ErreurReglement('La sortie ne peut pas être datée dans le futur.', 400)
    if (demande.venteId !== null) {
      const vente = await tx.venteManuelle.findFirst({ where: { id: demande.venteId, userId, auto: false }, include: { biensCedes: { select: { id: true } } } })
      if (!vente || vente.biensCedes.length) throw new ErreurReglement('Cette vente n’est plus disponible. Rechargez la page.', 409)
    }
    await tx.immobilisation.update({ where: { id }, data: { cedeLe: versDate(demande.cedeLe), motifSortie: demande.motif, venteId: demande.venteId, ...INCREMENT_VERSION, historique: noter(i.historique, auteur, `${MOTIFS_SORTIE[demande.motif]} le ${demande.cedeLe.split('-').reverse().join('/')}.`) } })
  })
}

export async function supprimerImmobilisation(userId: string, id: number): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const i = await verrouiller(tx, userId, id)
    if (i.cedeLe) throw new ErreurReglement('Ce bien est sorti : ses comptes en dépendent. Annulez d’abord sa sortie.', 409)
    await tx.immobilisation.delete({ where: { id } })
  })
}

/** Refus de supprimer une pièce dont dépend la fiche d'un bien. */
export async function refuserSiBienLie(db: Prisma.TransactionClient, userId: string, lien: { depenseId: number } | { venteId: number }): Promise<void> {
  const i = await db.immobilisation.findFirst({ where: { userId, ...lien }, select: { libelle: true } })
  if (i) throw new ErreurReglement('depenseId' in lien ? `Cet achat porte la fiche du bien « ${i.libelle} ». Supprimez d’abord la fiche dans Comptabilité > Investissements.` : `Cette vente est celle du bien « ${i.libelle} ». Annulez d’abord sa sortie dans Comptabilité > Investissements.`, 409)
}

/**
 * Un achat relié à une fiche garde sa catégorie (elle décide de sa TVA et de son
 * compte) ; sa date reste celle du bien. À appeler avant d'écrire la dépense.
 */
export async function suivreAchatDuBien(db: Prisma.TransactionClient, userId: string, depenseId: number, change: { categorie?: string; date?: Date }): Promise<void> {
  if (change.categorie === undefined && change.date === undefined) return
  const biens = await db.immobilisation.findMany({ where: { userId, depenseId } })
  if (!biens.length) return
  if (change.categorie !== undefined && !estMaterielImmobilise(change.categorie)) throw new ErreurReglement(`Cet achat porte la fiche du bien « ${biens[0].libelle} » : il reste dans « Matériel agricole ». Supprimez d’abord la fiche dans Comptabilité > Investissements.`, 409)
  const jour = change.date && jourCivilStocke(change.date)!
  if (!jour || biens.every((b) => jourSql(b.dateAcquisition) === jour)) return
  if (biens.some((b) => jourSql(b.miseEnService) < jour || (b.cedeLe && jourSql(b.cedeLe) < jour))) throw new ErreurReglement(`Le bien « ${biens[0].libelle} » a servi avant cette date. Corrigez d’abord sa mise en service dans Comptabilité > Investissements.`, 409)
  await db.immobilisation.updateMany({ where: { userId, depenseId }, data: { dateAcquisition: versDate(jour), ...INCREMENT_VERSION } })
}

/**
 * Ce que les biens font aux comptes d'une année, à la date de ces comptes.
 * `parAchat` : centimes portés au bilan pour chaque dépense ; un achat de
 * matériel sans fiche y reste en entier, comme avant.
 */
export async function situationBiens(userId: string, annee: number, au: string, db: Db = prisma): Promise<MouvementsBiens & SituationBiens> {
  const biens = await chargerBiens(userId, db), presents = biens.filter((b) => presentAu(b, au))
  const parAchat = new Map<number, number>(), comptesAchat = new Map<number, ComptesAchat>()
  for (const b of biens) if (b.depenseId) {
    parAchat.set(b.depenseId, (parAchat.get(b.depenseId) ?? 0) + b.base)
    comptesAchat.set(b.depenseId, comptesDeLAchat(biens.filter((x) => x.depenseId === b.depenseId)))
  }
  const debut = `${annee}-01-01`, sortis = biens.filter((b) => b.cedeLe && b.cedeLe >= debut && b.cedeLe <= au)
  return {
    biens, parAchat, comptesAchat,
    brut: presents.reduce((s, b) => s + b.base, 0), amorti: presents.reduce((s, b) => s + amortiAu(b, au), 0),
    dotations: biens.map((b) => ({ bien: b, montant: dotation(b, annee, au) })).filter((d) => d.montant > 0),
    /** Ce que valaient encore les biens sortis dans l'année : une charge, en face du prix de vente. */
    sorties: sortis.map((b) => ({ bien: b, net: b.base - amortiAu(b, b.cedeLe!), amorti: amortiAu(b, b.cedeLe!) })),
  }
}

export interface SituationBiens {
  biens: BienLu[]; parAchat: Map<number, number>; comptesAchat: Map<number, ComptesAchat>
  brut: number; amorti: number
  dotations: { bien: BienLu; montant: number }[]; sorties: { bien: BienLu; net: number; amorti: number }[]
}

/** Part de chaque achat de l'exercice que ses fiches portent, de 0 à 1 : ce qui n'est plus une charge de l'année. */
export async function achatsImmobilises(userId: string, debut: Date, fin: Date, parAchat: ReadonlyMap<number, number>, db: Db = prisma): Promise<Map<number, number>> {
  const achats = parAchat.size ? await db.depenseManuelle.findMany({ where: { userId, id: { in: [...parAchat.keys()] }, comptable: true, date: { gte: debut, lte: fin } } }) : []
  if (!achats.length) return new Map()
  const historique = await chargerHistoriqueRegimeTva(db as Prisma.TransactionClient, userId), regime = (await db.exploitation.findUnique({ where: { userId }, select: { regimeTva: true } }))?.regimeTva ?? null
  return new Map(await Promise.all(achats.map(async (a): Promise<[number, number]> => { const retenu = await montantRetenu(db, userId, a, historique, regime); return [a.id, retenu > 0 ? Math.min(1, parAchat.get(a.id)! / retenu) : 0] })))
}

/**
 * Achats de l'exercice dont une fiche existe : ce qu'ils auraient porté au bilan
 * en entier, et ce que leurs fiches y portent. L'écart reste en charge.
 */
export async function achatsAvecFiche(userId: string, debut: Date, fin: Date, parAchat: ReadonlyMap<number, number>, db: Db = prisma): Promise<{ retenu: number; fiches: number }> {
  const achats = parAchat.size ? await db.depenseManuelle.findMany({ where: { userId, id: { in: [...parAchat.keys()] }, comptable: true, date: { gte: debut, lte: fin } } }) : []
  if (!achats.length) return { retenu: 0, fiches: 0 }
  const historique = await chargerHistoriqueRegimeTva(db as Prisma.TransactionClient, userId), regime = (await db.exploitation.findUnique({ where: { userId }, select: { regimeTva: true } }))?.regimeTva ?? null
  const total = { retenu: 0, fiches: 0 }
  for (const a of achats) { total.retenu += await montantRetenu(db, userId, a, historique, regime); total.fiches += parAchat.get(a.id)! }
  return total
}
