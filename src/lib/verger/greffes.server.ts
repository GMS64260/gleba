/**
 * Écriture des greffes : une fiche par tentative. Le travail du jour est une
 * opération « greffe » réalisée, la même que celle du calendrier si elle était
 * prévue, et sa dépense suit comme si on l'avait cochée ; les greffons pris en
 * réserve en sortent, et y reviennent si la fiche est supprimée.
 */
import type { Greffe, Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { createDepenseFromOperationArbre } from '@/lib/auto-compta'
import { apresDemain } from '@/lib/interventions/date-realisee'
import { jourCivilStocke } from '@/lib/jour-civil'
import { formatJourPiece } from '@/lib/facture-regles'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
import { lireEntierPositif, lireJour, lireJourFait, lireTexte } from './dates-verger'
import { ErreurVerger } from './erreur'
import { exigerCibleEnPlace, SELECT_ARBRE_RETIRABLE } from './lot-clos'
import { estArchive } from './calendrier-arbre'
import { estResultatGreffe } from './greffes'
import { ajouterMouvement, exigerJourDuLot, materielSousVerrou } from './materiel-vegetal.server'
import { MOTIF_GREFFE_SUR_ARBRE } from './materiel-vegetal'

type Tx = Prisma.TransactionClient
type Corps = Record<string, unknown>

/** Travail créé avec la fiche : supprimé avec elle, tant que rien n'y a été ajouté. */
export const NOTE_OPERATION_GREFFE = 'auto:greffe'

export const INCLUDE_GREFFE = {
  arbre: { select: { id: true, nom: true, espece: true, variete: true, parcelleGeo: { select: { nom: true } } } },
  materiel: { select: { id: true, nom: true } },
} satisfies Prisma.GreffeInclude

const SELECT_DEPENSE = { id: true, type: true, description: true, cout: true, date: true, fait: true } satisfies Prisma.OperationArbreSelect

const memeJour = (a: Date, b: Date) => jourCivilStocke(a) === jourCivilStocke(b)

/** Écrit le travail et sa dépense ensemble, comme la case « fait » de la liste. */
async function ecrireTravail(tx: Tx, userId: string, id: number, data: Prisma.OperationArbreUncheckedUpdateInput) {
  await createDepenseFromOperationArbre(userId, await tx.operationArbre.update({ where: { id, userId }, data, select: SELECT_DEPENSE }), tx)
}

/** Refus d'une date qui passerait devant la tentative précédente, ou derrière la suivante. */
function exigerChronologie(date: Date, precedente: { date: Date } | null, suivante: { date: Date } | null) {
  const jour = jourCivilStocke(date)!
  if (precedente && jourCivilStocke(precedente.date)! > jour) throw new ErreurVerger(`La tentative précédente est du ${formatJourPiece(precedente.date)} : celle-ci vient après.`, 400, 'date')
  if (suivante && jourCivilStocke(suivante.date)! < jour) throw new ErreurVerger(`La tentative suivante est du ${formatJourPiece(suivante.date)} : celle-ci vient avant.`, 400, 'date')
}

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
    // Avant tout débit et tout travail : des greffons ne servent pas avant leur prélèvement.
    if (materiel) exigerJourDuLot(materiel, date)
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
      exigerChronologie(date, precedente, null)
    }

    // Le travail du jour : celui du calendrier s'il était prévu, sinon un nouveau.
    const description = descriptionGreffe({ varieteGreffon, methode, emplacement })
    let operationArbreId: number
    if (corps.operationArbreId) {
      const prevue = await tx.operationArbre.findFirst({ where: { id: Number(corps.operationArbreId), userId, arbreId, type: 'greffe' }, select: { id: true, fait: true } })
      if (!prevue) throw new ErreurVerger('Ce travail de greffe est introuvable sur cet arbre.', 404, 'operationArbreId')
      if (!prevue.fait) await ecrireTravail(tx, userId, prevue.id, { fait: true, abandonneeLe: null, date })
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
    if (materiel) await ajouterMouvement(tx, userId, materiel, { type: 'utilisation', quantite: nombreGreffons, date, motif: `${MOTIF_GREFFE_SUR_ARBRE}${arbre.nom} »`, greffeId: greffe.id })
    return greffe
  })
}

async function greffeSousVerrou(tx: Tx, userId: string, id: number) {
  if (!Number.isInteger(id) || id <= 0) throw new ErreurVerger('Greffe invalide.', 400)
  await tx.$queryRaw`SELECT id FROM greffes WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
  const greffe = await tx.greffe.findFirst({ where: { id, userId }, include: {
    arbre: { select: { ...SELECT_ARBRE_RETIRABLE, datePlantation: true } }, precedente: { select: { date: true } },
    suivantes: { select: { date: true }, orderBy: { date: 'asc' }, take: 1 },
    operationArbre: { select: { ...SELECT_DEPENSE, notes: true, dureeMinutes: true, tempsHeures: true, datePrevue: true, greffes: { where: { id: { not: id } }, select: { id: true } } } },
  } })
  if (!greffe) throw new ErreurVerger('Cette greffe n’existe plus. Relisez la fiche.', 404)
  return greffe
}

/** Résultat du contrôle et corrections de saisie. Le nombre de greffons pris en réserve se corrige avec la réserve. */
export async function modifierGreffe(userId: string, id: number, corps: Corps) {
  return prisma.$transaction(async (tx) => {
    await verrouillerReglements(tx, userId)
    const greffe = await greffeSousVerrou(tx, userId, id)
    const date = corps.date === undefined ? greffe.date : lireJourFait(corps.date, 'date', { date: greffe.arbre.datePlantation, refus: (j) => `Cet arbre a été planté le ${j}.` })
    const controle = lireJour(corps.prochainControle, 'prochainControle')
    if (controle && jourCivilStocke(controle)! < jourCivilStocke(date)!) throw new ErreurVerger('Le contrôle vient après la greffe.', 400, 'prochainControle')
    // Ce qui RESTERA sur la fiche : une seule date transmise laissait l'autre incohérente.
    let rappel: Date | null = controle === undefined ? greffe.prochainControle : controle
    let controleeLeFinal: Date | null = greffe.dateResultat
    const data: Prisma.GreffeUpdateInput = {
      methode: lireTexte(corps.methode, 'methode', 80), emplacement: lireTexte(corps.emplacement, 'emplacement', 120), provenance: lireTexte(corps.provenance, 'provenance'),
      notes: lireTexte(corps.notes, 'notes', 2000), prochainControle: controle,
    }
    const variete = lireTexte(corps.varieteGreffon, 'varieteGreffon', 80)
    if (variete === null) throw new ErreurVerger('Indiquez la variété du greffon.', 400, 'varieteGreffon')
    if (variete) data.varieteGreffon = variete
    if (corps.resultat !== undefined) {
      if (!estResultatGreffe(corps.resultat)) throw new ErreurVerger('Résultat inconnu.', 400, 'resultat')
      data.resultat = corps.resultat
      if (corps.resultat === 'a_controler') { data.dateResultat = null; controleeLeFinal = null }
      else {
        const controleeLe = lireJourFait(corps.dateResultat ?? jourCivilStocke(new Date()), 'dateResultat', { date, refus: (j) => `La greffe est du ${j} : son contrôle vient après.` })
        data.dateResultat = controleeLe
        controleeLeFinal = controleeLe
        // Ce contrôle honore le rendez-vous d'avant : seul un jour qui le suit rappelle encore.
        if (controle && jourCivilStocke(controle)! <= jourCivilStocke(controleeLe)! && !(greffe.prochainControle && memeJour(controle, greffe.prochainControle))) {
          throw new ErreurVerger(`Le prochain contrôle vient après celui du ${formatJourPiece(controleeLe)}.`, 400, 'prochainControle')
        }
        if (!controle || jourCivilStocke(controle)! <= jourCivilStocke(controleeLe)!) { data.prochainControle = null; rappel = null }
      }
    } else if (greffe.dateResultat && jourCivilStocke(greffe.dateResultat)! < jourCivilStocke(date)!) {
      throw new ErreurVerger(`Cette greffe a été contrôlée le ${formatJourPiece(greffe.dateResultat)} : elle ne peut pas être faite après.`, 400, 'date')
    }
    if (rappel && (!memeJour(date, greffe.date) || corps.prochainControle !== undefined || corps.resultat !== undefined)) {
      if (jourCivilStocke(rappel)! < jourCivilStocke(date)!) {
        throw new ErreurVerger(`Le prochain contrôle est prévu le ${formatJourPiece(rappel)}, avant la greffe : déplacez-le ou effacez-le.`, 400, 'prochainControle')
      }
      if (controleeLeFinal && jourCivilStocke(rappel)! <= jourCivilStocke(controleeLeFinal)!) {
        throw new ErreurVerger(`Le prochain contrôle vient après celui du ${formatJourPiece(controleeLeFinal)} : déplacez-le ou effacez-le.`, 400, 'prochainControle')
      }
    }
    if (!memeJour(date, greffe.date)) {
      exigerCibleEnPlace(greffe, date)
      exigerChronologie(date, greffe.precedente, greffe.suivantes[0] ?? null)
      if (greffe.materielId) {
        // La sortie de réserve suit la date de la greffe, sans jamais précéder le prélèvement.
        const lot = await materielSousVerrou(tx, userId, greffe.materielId)
        const sortie = lot.mouvements.find((m) => m.greffeId === greffe.id)
        if (sortie) {
          await tx.mouvementMateriel.delete({ where: { id: sortie.id, userId } })
          // `ajouterMouvement` refuse une date avant le prélèvement ou après la clôture du lot.
          await ajouterMouvement(tx, userId, { ...lot, mouvements: lot.mouvements.filter((m) => m.id !== sortie.id) }, { type: 'utilisation', quantite: sortie.quantite, date, motif: sortie.motif, greffeId: greffe.id })
        }
      }
      data.date = date
      // Le travail du jour et sa dépense suivent, sauf s'il porte d'autres greffes.
      const travail = greffe.operationArbre
      if (travail?.fait && travail.greffes.length === 0 && memeJour(travail.date, greffe.date)) await ecrireTravail(tx, userId, travail.id, { date })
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
    const suivante = greffe.suivantes[0]
    if (suivante) throw new ErreurVerger(`Une nouvelle tentative du ${formatJourPiece(suivante.date)} suit celle-ci : supprimez-la d’abord.`, 409)
    if (greffe.materielId) await materielSousVerrou(tx, userId, greffe.materielId)
    const rendus = await tx.mouvementMateriel.findMany({ where: { userId, greffeId: id }, select: { quantite: true } })
    await tx.mouvementMateriel.deleteMany({ where: { userId, greffeId: id } })
    await tx.greffe.delete({ where: { id, userId } })
    const travail = greffe.operationArbre
    // Une durée notée ou une autre greffe du même jour : ce travail a bien eu lieu.
    if (travail?.fait && travail.greffes.length === 0 && !travail.dureeMinutes && !travail.tempsHeures) {
      const creeAvecElle = travail.notes === NOTE_OPERATION_GREFFE
      if (creeAvecElle && !travail.cout) await tx.operationArbre.delete({ where: { id: travail.id, userId } })
      // Prévu d'avance et coché par cette greffe : il redevient à faire, son coût redevient un coût prévu.
      else if (!creeAvecElle && travail.datePrevue && memeJour(travail.date, greffe.date)) await ecrireTravail(tx, userId, travail.id, { fait: false, date: travail.datePrevue })
    }
    return { greffonsRendus: rendus.reduce((s, m) => s + m.quantite, 0) }
  })
}

export interface ControleVerger { genre: 'greffe' | 'materiel'; id: number; titre: string; detail: string | null; date: Date; href: string; enRetard: boolean }

/** Contrôles de greffes et de lots en pépinière attendus au plus tard à `fin`. Une greffe partielle à revoir compte ; une branche regreffée, non. */
export async function controlesVerger(userId: string, fin: Date, maintenant: Date = new Date(), db: Pick<Tx, 'greffe' | 'materielVegetal'> = prisma): Promise<ControleVerger[]> {
  const [greffes, lots] = await Promise.all([
    db.greffe.findMany({ where: { userId, prochainControle: { lte: fin }, suivantes: { none: {} }, arbre: { dateSuppression: null, OR: [{ etat: null }, { etat: { not: 'mort' } }] } }, select: { id: true, arbreId: true, varieteGreffon: true, emplacement: true, prochainControle: true, arbre: { select: { nom: true } } }, orderBy: { prochainControle: 'asc' }, take: 50 }),
    db.materielVegetal.findMany({ where: { userId, closLe: null, prochainControle: { lte: fin } }, select: { id: true, nom: true, nature: true, emplacement: true, prochainControle: true }, orderBy: { prochainControle: 'asc' }, take: 50 }),
  ])
  const enRetard = (d: Date) => !apresDemain(d) && jourCivilStocke(d)! < jourCivilStocke(maintenant)!
  return [
    ...greffes.map((g) => ({ genre: 'greffe' as const, id: g.id, titre: `Contrôler la greffe de ${g.varieteGreffon} sur « ${g.arbre.nom} »`, detail: g.emplacement, date: g.prochainControle!, href: `/verger/${g.arbreId}#greffes`, enRetard: enRetard(g.prochainControle!) })),
    ...lots.map((l) => ({ genre: 'materiel' as const, id: l.id, titre: `Contrôler ${l.nature === 'bouture' ? 'les boutures' : 'le lot'} « ${l.nom} »`, detail: l.emplacement, date: l.prochainControle!, href: `/verger?tab=plantations#materiel-${l.id}`, enRetard: enRetard(l.prochainControle!) })),
  ].sort((a, b) => a.date.getTime() - b.date.getTime())
}
