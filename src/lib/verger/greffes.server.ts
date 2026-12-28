/**
 * Écriture des greffes : une fiche par tentative. Le travail du jour est une
 * opération « greffe » réalisée, la même que celle du calendrier si elle était
 * prévue ; les greffons pris en réserve en sortent, et y reviennent si la fiche
 * est supprimée.
 */
import type { Greffe, Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { apresDemain } from '@/lib/interventions/date-realisee'
import { jourCivilStocke } from '@/lib/jour-civil'
import { formatJourPiece } from '@/lib/facture-regles'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { lireEntierPositif, lireJour, lireJourFait, lireTexte } from './dates-verger'
import { ErreurVerger } from './erreur'
import { estArchive } from './calendrier-arbre'
import { estResultatGreffe } from './greffes'
import { ajouterMouvement, materielSousVerrou } from './materiel-vegetal.server'

type Tx = Prisma.TransactionClient
type Corps = Record<string, unknown>

/** Travail créé avec la fiche : supprimé avec elle, tant que rien n'y a été ajouté. */
export const NOTE_OPERATION_GREFFE = 'auto:greffe'

export const INCLUDE_GREFFE = {
  arbre: { select: { id: true, nom: true, espece: true, variete: true, parcelleGeo: { select: { nom: true } } } },
  materiel: { select: { id: true, nom: true } },
} satisfies Prisma.GreffeInclude

const descriptionGreffe = (g: { varieteGreffon: string; emplacement?: string | null; methode?: string | null }) =>
  [`Greffe de ${g.varieteGreffon}`, [g.methode, g.emplacement].filter(Boolean).join(', ')].filter(Boolean).join(' — ')

export async function creerGreffe(userId: string, corps: Corps) {
  const arbreId = Number(corps.arbreId)
  if (!Number.isInteger(arbreId) || arbreId <= 0) throw new ErreurVerger('Choisissez l’arbre greffé.', 400, 'arbreId')
  return prisma.$transaction(async (tx) => {
    await verrouillerReglements(tx, userId)
    await tx.$queryRaw`SELECT id FROM arbres WHERE id = ${arbreId} AND user_id = ${userId} FOR UPDATE`
    const arbre = await tx.arbre.findFirst({ where: { id: arbreId, userId }, select: { id: true, nom: true, etat: true, dateSuppression: true, datePlantation: true } })
    if (!arbre) throw new ErreurVerger('Arbre introuvable.', 404, 'arbreId')
    if (estArchive(arbre)) throw new ErreurVerger(`« ${arbre.nom} » est classé mort : changez son état dans sa fiche avant d’y noter une greffe.`, 409, 'arbreId')
    const date = lireJourFait(corps.date, 'date', { date: arbre.datePlantation, refus: (j) => `Cet arbre a été planté le ${j}. Une greffe faite avant sa plantation se note dans « Date de greffe », sur sa fiche.` })
    const materiel = corps.materielId ? await materielSousVerrou(tx, userId, Number(corps.materielId)) : null
    if (materiel && materiel.nature !== 'greffon') throw new ErreurVerger('Choisissez un lot de greffons.', 400, 'materielId')
    if (materiel?.closLe) throw new ErreurVerger(`Le lot « ${materiel.nom} » est terminé.`, 409, 'materielId')
    const varieteGreffon = lireTexte(corps.varieteGreffon, 'varieteGreffon', 80) ?? materiel?.variete ?? null
    if (!varieteGreffon) throw new ErreurVerger('Indiquez la variété du greffon.', 400, 'varieteGreffon')
    const nombreGreffons = corps.nombreGreffons === undefined || corps.nombreGreffons === '' ? 1 : lireEntierPositif(corps.nombreGreffons, 'nombreGreffons', 'Nombre de greffons', 100)
    const methode = lireTexte(corps.methode, 'methode', 80) ?? null
    const emplacement = lireTexte(corps.emplacement, 'emplacement', 120) ?? null
    const prochainControle = lireJour(corps.prochainControle, 'prochainControle') ?? null
    if (prochainControle && prochainControle < date) throw new ErreurVerger('Le contrôle vient après la greffe.', 400, 'prochainControle')

    let precedente: Greffe | null = null
    if (corps.precedenteId) {
      precedente = await tx.greffe.findFirst({ where: { id: Number(corps.precedenteId), userId, arbreId } })
      if (!precedente) throw new ErreurVerger('La tentative précédente est introuvable sur cet arbre.', 404, 'precedenteId')
      if (jourCivilStocke(precedente.date)! > jourCivilStocke(date)!) throw new ErreurVerger(`La tentative précédente est du ${formatJourPiece(precedente.date)} : celle-ci vient après.`, 400, 'date')
    }

    // Le travail du jour : celui du calendrier s'il était prévu, sinon un nouveau.
    const description = descriptionGreffe({ varieteGreffon, methode, emplacement })
    let operationArbreId: number
    if (corps.operationArbreId) {
      const prevue = await tx.operationArbre.findFirst({ where: { id: Number(corps.operationArbreId), userId, arbreId, type: 'greffe' }, select: { id: true, fait: true, abandonneeLe: true, greffes: { select: { id: true } } } })
      if (!prevue) throw new ErreurVerger('Ce travail de greffe est introuvable sur cet arbre.', 404, 'operationArbreId')
      if (!prevue.fait) await tx.operationArbre.update({ where: { id: prevue.id, userId }, data: { fait: true, aConfirmer: false, abandonneeLe: null, date } })
      operationArbreId = prevue.id
    } else {
      operationArbreId = (await tx.operationArbre.create({ data: { userId, arbreId, type: 'greffe', fait: true, date, description, notes: NOTE_OPERATION_GREFFE }, select: { id: true } })).id
    }

    const greffe = await tx.greffe.create({
      data: {
        userId, arbreId, date, varieteGreffon, methode, emplacement, nombreGreffons, prochainControle, operationArbreId,
        provenance: lireTexte(corps.provenance, 'provenance') ?? (materiel ? materiel.provenance : null), materielId: materiel?.id ?? null,
        notes: lireTexte(corps.notes, 'notes', 2000) ?? null, precedenteId: precedente?.id ?? null,
      },
      include: INCLUDE_GREFFE,
    })
    if (materiel) await ajouterMouvement(tx, userId, materiel, { type: 'utilisation', quantite: nombreGreffons, date, motif: `Greffe sur « ${arbre.nom} »`, greffeId: greffe.id })
    return greffe
  })
}

async function greffeSousVerrou(tx: Tx, userId: string, id: number) {
  if (!Number.isInteger(id) || id <= 0) throw new ErreurVerger('Greffe invalide.', 400)
  await tx.$queryRaw`SELECT id FROM greffes WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
  const greffe = await tx.greffe.findFirst({ where: { id, userId }, include: { arbre: { select: { datePlantation: true } } } })
  if (!greffe) throw new ErreurVerger('Cette greffe n’existe plus. Relisez la fiche.', 404)
  return greffe
}

/** Résultat du contrôle et corrections de saisie. Le nombre de greffons pris en réserve se corrige avec la réserve. */
export async function modifierGreffe(userId: string, id: number, corps: Corps) {
  return prisma.$transaction(async (tx) => {
    await verrouillerReglements(tx, userId)
    const greffe = await greffeSousVerrou(tx, userId, id)
    const date = corps.date === undefined ? greffe.date : lireJourFait(corps.date, 'date', { date: greffe.arbre.datePlantation, refus: (j) => `Cet arbre a été planté le ${j}.` })
    const data: Prisma.GreffeUpdateInput = {
      methode: lireTexte(corps.methode, 'methode', 80), emplacement: lireTexte(corps.emplacement, 'emplacement', 120), provenance: lireTexte(corps.provenance, 'provenance'),
      notes: lireTexte(corps.notes, 'notes', 2000), prochainControle: lireJour(corps.prochainControle, 'prochainControle'),
    }
    const variete = lireTexte(corps.varieteGreffon, 'varieteGreffon', 80)
    if (variete === null) throw new ErreurVerger('Indiquez la variété du greffon.', 400, 'varieteGreffon')
    if (variete) data.varieteGreffon = variete
    if (corps.resultat !== undefined) {
      if (!estResultatGreffe(corps.resultat)) throw new ErreurVerger('Résultat inconnu.', 400, 'resultat')
      data.resultat = corps.resultat
      if (corps.resultat === 'a_controler') data.dateResultat = null
      else {
        data.dateResultat = lireJourFait(corps.dateResultat ?? jourCivilStocke(new Date()), 'dateResultat', { date, refus: (j) => `La greffe est du ${j} : son contrôle vient après.` })
        // Contrôlée : le rappel n'a plus lieu d'être, sauf nouveau rendez-vous donné ici.
        if (corps.prochainControle === undefined) data.prochainControle = null
      }
    }
    if (jourCivilStocke(date) !== jourCivilStocke(greffe.date)) {
      if (greffe.materielId) {
        // La sortie de réserve suit la date de la greffe, sans jamais précéder le prélèvement.
        const lot = await materielSousVerrou(tx, userId, greffe.materielId)
        const sortie = lot.mouvements.find((m) => m.greffeId === greffe.id)
        if (sortie) {
          await tx.mouvementMateriel.delete({ where: { id: sortie.id, userId } })
          if (jourCivilStocke(date)! < jourCivilStocke(lot.datePrelevement)!) throw new ErreurVerger(`Ces greffons ont été prélevés le ${formatJourPiece(lot.datePrelevement)}.`, 400, 'date')
          await ajouterMouvement(tx, userId, { ...lot, mouvements: lot.mouvements.filter((m) => m.id !== sortie.id) }, { type: 'utilisation', quantite: sortie.quantite, date, motif: sortie.motif, greffeId: greffe.id })
        }
      }
      data.date = date
      if (greffe.operationArbreId) await tx.operationArbre.updateMany({ where: { id: greffe.operationArbreId, userId, notes: NOTE_OPERATION_GREFFE }, data: { date } })
    }
    const maj = await tx.greffe.update({ where: { id, userId }, data, include: INCLUDE_GREFFE })
    if (greffe.operationArbreId) await tx.operationArbre.updateMany({ where: { id: greffe.operationArbreId, userId, notes: NOTE_OPERATION_GREFFE }, data: { description: descriptionGreffe(maj) } })
    return maj
  })
}

export async function supprimerGreffe(userId: string, id: number): Promise<{ greffonsRendus: number }> {
  return prisma.$transaction(async (tx) => {
    await verrouillerReglements(tx, userId)
    const greffe = await greffeSousVerrou(tx, userId, id)
    const suivante = await tx.greffe.findFirst({ where: { userId, precedenteId: id }, select: { date: true } })
    if (suivante) throw new ErreurVerger(`Une nouvelle tentative du ${formatJourPiece(suivante.date)} suit celle-ci : supprimez-la d’abord.`, 409)
    if (greffe.materielId) await materielSousVerrou(tx, userId, greffe.materielId)
    const rendus = await tx.mouvementMateriel.findMany({ where: { userId, greffeId: id }, select: { quantite: true } })
    await tx.mouvementMateriel.deleteMany({ where: { userId, greffeId: id } })
    await tx.greffe.delete({ where: { id, userId } })
    if (greffe.operationArbreId) {
      const operation = await tx.operationArbre.findFirst({ where: { id: greffe.operationArbreId, userId }, select: { id: true, notes: true, cout: true, dureeMinutes: true, tempsHeures: true, datePrevue: true } })
      const rienDePlus = operation && !operation.cout && !operation.dureeMinutes && !operation.tempsHeures
      if (rienDePlus && operation.notes === NOTE_OPERATION_GREFFE) await tx.operationArbre.delete({ where: { id: operation.id, userId } })
      // Prévue au calendrier : elle redevient à faire.
      else if (rienDePlus && operation.notes === 'auto:calendrier' && operation.datePrevue) await tx.operationArbre.update({ where: { id: operation.id, userId }, data: { fait: false, date: operation.datePrevue } })
    }
    return { greffonsRendus: rendus.reduce((s, m) => s + m.quantite, 0) }
  })
}

export interface ControleVerger { genre: 'greffe' | 'materiel'; id: number; titre: string; detail: string | null; date: Date; href: string; enRetard: boolean }

/** Contrôles de greffes et de lots en pépinière attendus au plus tard à `fin`. */
export async function controlesVerger(userId: string, fin: Date, maintenant: Date = new Date(), db: Pick<Tx, 'greffe' | 'materielVegetal'> = prisma): Promise<ControleVerger[]> {
  const [greffes, lots] = await Promise.all([
    db.greffe.findMany({ where: { userId, resultat: 'a_controler', prochainControle: { lte: fin }, arbre: { dateSuppression: null, OR: [{ etat: null }, { etat: { not: 'mort' } }] } }, select: { id: true, arbreId: true, varieteGreffon: true, emplacement: true, prochainControle: true, arbre: { select: { nom: true } } }, orderBy: { prochainControle: 'asc' }, take: 50 }),
    db.materielVegetal.findMany({ where: { userId, closLe: null, prochainControle: { lte: fin } }, select: { id: true, nom: true, nature: true, emplacement: true, prochainControle: true }, orderBy: { prochainControle: 'asc' }, take: 50 }),
  ])
  const enRetard = (d: Date) => !apresDemain(d) && jourCivilStocke(d)! < jourCivilStocke(maintenant)!
  return [
    ...greffes.map((g) => ({ genre: 'greffe' as const, id: g.id, titre: `Contrôler la greffe de ${g.varieteGreffon} sur « ${g.arbre.nom} »`, detail: g.emplacement, date: g.prochainControle!, href: `/verger/${g.arbreId}#greffes`, enRetard: enRetard(g.prochainControle!) })),
    ...lots.map((l) => ({ genre: 'materiel' as const, id: l.id, titre: `Contrôler ${l.nature === 'bouture' ? 'les boutures' : 'le lot'} « ${l.nom} »`, detail: l.emplacement, date: l.prochainControle!, href: `/verger?tab=plantations#materiel-${l.id}`, enRetard: enRetard(l.prochainControle!) })),
  ].sort((a, b) => a.date.getTime() - b.date.getTime())
}
