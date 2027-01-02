import { estFamilleVirement } from './banque/familles-virement'
import type { Prisma, Reglement } from '@prisma/client'
import prisma from '@/lib/prisma'
import type { z } from 'zod'
import type { CibleDeReglement, corrigerReglementSchema, nouveauReglementSchema } from '@/lib/validations/reglements'
import { jourCivilStocke } from '@/lib/jour-civil'
import { invalidateKpi } from '@/lib/kpi'
import { finDuJourEnCours } from '@/lib/commercial/dates-stock'
import {
  resoudreCibleReglement,
  montantRegleDossier,
  projeterEtatReglement,
  rendrePointage,
  type DbReglement,
  type CibleResolue,
} from './cibles-reglement'
import { nomDevise } from './devise-reglement'
import { CODE_FICHE_CHANGEE, empreinteVue } from '@/lib/api/etat-vu'
import { entierCentimes, ErreurReglement, lireMontant, soldeReglement } from './monnaie'
import { refusDejaEnregistre, refuserEnvoiAnnule } from './envoi-repris'
import { formatMontantDevise } from '@/lib/format-utils'
import { controlerAnnulationDemandee, type DemandeAnnulation } from './annulation-reglement'

type EntreeReglement = z.infer<typeof nouveauReglementSchema>
export type LienBancaire = { operationId: string; partie: 'principal' | 'frais' }
import { verrouillerReglements } from './verrou-reglements'
import { jourDecouvert } from './couverture-remboursement'
import { lireVersementsActifs } from './versement-qui-solde'
import { formatJourPiece } from '@/lib/facture-regles'
export { verrouillerReglements } from './verrou-reglements'

const enDevise = (centimes: number, devise: string) =>
  devise === 'EUR' || devise === 'XPF' ? formatMontantDevise(centimes / 100, devise) : `${(centimes / 100).toFixed(2).replace('.', ',')} ${devise}`

function metadataDossier(cible: CibleResolue) {
  return {
    sens: cible.sens,
    devise: cible.devise,
    libelle: cible.libelle,
    tiers: cible.tiers,
    referencePiece: cible.piece,
    datePiece: cible.date,
    montantReferenceCentimes: BigInt(cible.total),
  }
}
export async function chercherDossier(db: DbReglement, userId: string, cible: CibleResolue) {
  return db.dossierReglement.findFirst({
    where: { userId, cibles: { some: { userId, cle: { in: cible.cles } } } },
  })
}
/**
 * Journal tenu dans une autre devise que sa pièce (FB-UNVER4) : ses versements
 * s'annulent d'abord. Vide, il est détaché avec ses saisies annulées, et la
 * pièce en ouvre un neuf dans sa devise.
 */
async function detacherAutreDevise(db: DbReglement, userId: string, cible: CibleResolue, dossier: { id: string; devise: string }) {
  const attendue = nomDevise(cible.devise)
  if (await db.reglement.count({ where: { userId, dossierId: dossier.id, annuleLe: null } }))
    throw new ErreurReglement(
      `Cette pièce est en ${attendue}, ses règlements sont enregistrés en ${nomDevise(dossier.devise)}. Annulez ces saisies, puis enregistrez les sommes reçues en ${attendue}.`,
    )
  await db.cibleReglement.deleteMany({ where: { userId, dossierId: dossier.id } })
}
export async function assurerDossier(db: DbReglement, userId: string, cible: CibleResolue) {
  const existant = await chercherDossier(db, userId, cible)
  if (existant && existant.devise !== cible.devise) await detacherAutreDevise(db, userId, cible, existant)
  else if (existant) {
    if (existant.sens !== cible.sens)
      throw new ErreurReglement('Le sens de cette pièce a changé. Régularisez son journal de règlements.')
    return db.dossierReglement.update({
      where: { id: existant.id, userId },
      data: metadataDossier(cible),
    })
  }
  return db.dossierReglement.create({
    data: {
      userId,
      historiqueDeclarePaye: cible.historiquePaye,
      // Rendus à la pièce si tout son détail est annulé (FB-URVLQZ) : le mode
      // prévu d'une pièce due compris (FB-2XUJ87).
      modePaiementDeclare: cible.pointage.mode,
      ...(cible.historiquePaye ? { datePaiementDeclaree: cible.pointage.date } : {}),
      ...metadataDossier(cible),
      cibles: { create: { cle: cible.cle, type: cible.type, reference: String(cible.id) } },
    },
  })
}
export function reglementDTO(r: Reglement) {
  return {
    id: r.id,
    dossierId: r.dossierId,
    montant: entierCentimes(r.montantCentimes) / 100,
    date: r.date,
    modeReglement: r.modeReglement,
    reference: r.reference,
    notes: r.notes,
    operationBancaireId: r.operationBancaireId,
    partieBancaire: r.partieBancaire,
    annuleLe: r.annuleLe,
    motifAnnulation: r.motifAnnulation,
  }
}
/**
 * La pièce telle que la fenêtre « Règlements » la montre. Sa réponse la renvoie : 26,85 € préparés sur une
 * facture déclarée payée devenaient un virement sur la même ligne, corrigée entre-temps en 36,85 € à payer
 * sous une autre référence (fiche du 2027-01-02).
 */
const vuePiece = (cible: CibleResolue, regle: number) =>
  empreinteVue({ piece: cible.piece, libelle: cible.libelle, tiers: cible.tiers, sens: cible.sens, total: cible.total, brut: cible.brut, devise: cible.devise, paye: cible.historiquePaye, regle })

export async function lireReglements(
  userId: string,
  demande: CibleDeReglement,
  db: DbReglement = prisma,
) {
  const cible = await resoudreCibleReglement(db, userId, demande)
  const dossier = await chercherDossier(db, userId, cible)
  const reglements = dossier
    ? await db.reglement.findMany({
        where: { userId, dossierId: dossier.id },
        orderBy: [{ date: 'desc' }, { id: 'desc' }],
      })
    : []
  const regle = reglements
    .filter((r) => !r.annuleLe)
    .reduce((n, r) => entierCentimes(n + entierCentimes(r.montantCentimes)), 0)
  return {
    cible: { type: cible.type, id: cible.id },
    dossierId: dossier?.id ?? null,
    // Le journal a sa devise ; vide, la pièce reprend la sienne (`assurerDossier`).
    devise: dossier && reglements.some((r) => !r.annuleLe) ? dossier.devise : cible.devise,
    libelle: cible.libelle,
    piece: cible.piece,
    tiers: cible.tiers,
    etatPiece: vuePiece(cible, regle),
    montantPieceAvantAvoirs: cible.brut / 100,
    historiqueDeclarePaye: dossier?.historiqueDeclarePaye ?? cible.historiquePaye,
    historiquePaye: cible.historiquePaye,
    ...soldeReglement(cible.total, regle, cible.historiquePaye, Boolean(dossier)),
    reglements: reglements.map(reglementDTO),
  }
}

export async function verifierAllocationBancaire(
  db: DbReglement,
  userId: string,
  lien: LienBancaire,
  sens: string,
  montant: number,
  devise: string,
  reglementId?: string,
) {
  await db.$queryRaw`SELECT id FROM operations_bancaires WHERE id = ${lien.operationId} AND user_id = ${userId} FOR UPDATE`
  const op = await db.operationBancaire.findFirst({
    where: { id: lien.operationId, userId },
    include: {
      compte: { include: { connexionStripe: { select: { modeTest: true, actif: true } } } },
      reglements: {
        where: { userId, annuleLe: null },
        select: { id: true, montantCentimes: true, partieBancaire: true },
      },
    },
  })
  if (!op) throw new ErreurReglement('Opération bancaire introuvable.', 404)
  if (op.compte.connexionStripe?.modeTest)
    throw new ErreurReglement(
      'Les opérations Stripe de test ne peuvent pas régler des pièces réelles.',
    )
  if (op.compte.connexionStripe && !op.compte.connexionStripe.actif)
    throw new ErreurReglement('Cette connexion Stripe est désactivée.')
  if (
    lien.partie === 'principal' &&
    estFamilleVirement(op.famille)
  )
    throw new ErreurReglement(
      'Ce mouvement est un virement entre comptes, pas une recette ou une charge. Rapprochez-le avec le mouvement correspondant de votre banque.',
    )
  if (
    lien.partie === 'principal' &&
    (await db.virementBancaire.count({
      where: { userId, OR: [{ operationSortieId: op.id }, { operationEntreeId: op.id }] },
    }))
  )
    throw new ErreurReglement('Ce mouvement est déjà rapproché comme virement entre comptes.')
  if (op.statut !== 'comptabilisee' || op.aVerifier)
    throw new ErreurReglement('Cette opération est en attente, exclue ou à vérifier.')
  if (op.compte.devise !== devise)
    throw new ErreurReglement(
      `Cette pièce est en ${nomDevise(devise)} et ce compte bancaire en ${nomDevise(op.compte.devise)} : ils ne se rapprochent pas. Le règlement se saisit depuis la pièce, en ${nomDevise(devise)}.`,
    )
  const budgetSigne = entierCentimes(lien.partie === 'frais' ? -op.fraisCentimes : op.brutCentimes)
  const flux = sens === 'encaissement' ? montant : -montant
  if (!budgetSigne || Math.sign(flux) !== Math.sign(budgetSigne))
    throw new ErreurReglement('Le sens du règlement ne correspond pas à cette opération bancaire.')
  const utilise = op.reglements
    .filter((r) => r.id !== reglementId && r.partieBancaire === lien.partie)
    .reduce((n, r) => n + Math.abs(entierCentimes(r.montantCentimes)), 0)
  if (utilise + Math.abs(montant) > Math.abs(budgetSigne))
    throw new ErreurReglement('Le montant dépasse le solde à rapprocher de cette opération.')
  return op
}

/** Appelé dans la transaction de rapprochement ou depuis le formulaire manuel. */
export async function ajouterReglementTx(
  db: DbReglement,
  userId: string,
  acteurId: string,
  entree: EntreeReglement,
  lien?: LienBancaire,
) {
  const montantSaisi = lireMontant(entree.montant)
  if (montantSaisi <= 0) throw new ErreurReglement('Le montant doit être strictement positif.', 400)
  if (!Number.isFinite(entree.date.getTime()) || entree.date > finDuJourEnCours())
    throw new ErreurReglement('Un encaissement ne peut pas être daté dans le futur.', 400)
  const montant = entree.remboursement ? -montantSaisi : montantSaisi
  const cible = await resoudreCibleReglement(db, userId, entree, true)
  const dossier = await assurerDossier(db, userId, cible)
  if (entree.devise && entree.devise !== dossier.devise)
    throw new ErreurReglement(
      `Cette pièce se règle en ${nomDevise(dossier.devise)}, pas en ${nomDevise(entree.devise)}. Rouvrez la fenêtre Règlements avant de saisir le montant.`,
    )
  const precedent = await db.reglement.findUnique({
    where: { userId_cleIdempotence: { userId, cleIdempotence: entree.cleIdempotence } },
    include: { dossier: { select: { libelle: true, devise: true } } },
  })
  if (precedent) {
    const centimes = entierCentimes(precedent.montantCentimes)
    if (
      precedent.dossierId !== dossier.id ||
      centimes !== montant ||
      precedent.modeReglement !== entree.modeReglement ||
      precedent.date.getTime() !== entree.date.getTime() ||
      // Saisi à la main puis rapproché depuis, c'est toujours le même versement.
      (lien && (precedent.operationBancaireId !== lien.operationId || precedent.partieBancaire !== lien.partie)) ||
      precedent.reference !== (entree.reference || null) ||
      precedent.notes !== (entree.notes || null)
    )
      throw refusDejaEnregistre(`${centimes < 0 ? 'remboursement de ' : ''}${enDevise(Math.abs(centimes), precedent.dossier.devise)} le ${formatJourPiece(precedent.date)}, par ${precedent.modeReglement.toLowerCase()}, sur « ${precedent.dossier.libelle} »`)
    return precedent
  }
  const dejaRegle = await montantRegleDossier(db, userId, dossier.id)
  // Après la reprise d'un envoi déjà enregistré, qui a lui-même changé la pièce.
  if (entree.etatVu !== undefined && entree.etatVu !== vuePiece(cible, dejaRegle))
    throw new ErreurReglement('Cette pièce a changé depuis l’ouverture de la fenêtre : rien n’a été enregistré. Vérifiez sa référence, son montant et ce qui reste à payer, puis recommencez.', 409, CODE_FICHE_CHANGEE)
  const plafond =
    entree.regularisationHistorique && dossier.historiqueDeclarePaye ? cible.brut : cible.total
  if (montant > 0 && cible.pasAvant && jourCivilStocke(entree.date)! < cible.pasAvant.jour) throw new ErreurReglement(cible.pasAvant.refus, 422)
  if (montant > 0 && dejaRegle + montant > plafond)
    throw new ErreurReglement(`Le règlement dépasse le reste à payer, qui est de ${enDevise(Math.max(0, plafond - dejaRegle), cible.devise)}.`)
  if (montant < 0 && dejaRegle + montant < 0)
    throw new ErreurReglement('Le remboursement dépasse les règlements enregistrés.')
  // Le franc Pacifique n'a pas de centimes : 0,50 F s'enregistrait et s'affichait 1 F (FB-GVJI13).
  // Une pièce d'avant la règle, qui en porte, se solde encore exactement.
  if (cible.devise === 'XPF' && montant % 100 && (montant > 0 ? plafond - dejaRegle : dejaRegle) % 100 === 0)
    throw new ErreurReglement('En francs Pacifique, un règlement se saisit sans centimes.', 400)
  if (montant < 0) {
    const actifs = await lireVersementsActifs(db, userId, dossier.id)
    const jour = jourDecouvert([...actifs, { date: entree.date, montantCentimes: montant }], entree.date)
    if (jour) throw new ErreurReglement(`Au ${formatJourPiece(new Date(jour))}, cette pièce n'avait pas encore reçu l'argent à rendre. Datez le remboursement après le paiement, ou corrigez d'abord la date du paiement.`)
  }
  if (lien) await verifierAllocationBancaire(db, userId, lien, cible.sens, montant, cible.devise)
  const cree = await db.reglement.create({
    data: {
      userId,
      dossierId: dossier.id,
      montantCentimes: BigInt(montant),
      date: entree.date,
      modeReglement: entree.modeReglement,
      reference: entree.reference || null,
      notes: entree.notes || null,
      acteurId,
      cleIdempotence: entree.cleIdempotence,
      operationBancaireId: lien?.operationId,
      partieBancaire: lien?.partie ?? 'principal',
    },
  })
  await projeterEtatReglement(db, userId, cible, dossier.id)
  return cree
}
export async function enregistrerReglement(
  userId: string,
  acteurId: string,
  entree: EntreeReglement,
) {
  if (entree.type === 'EcheanceEmprunt') throw new ErreurReglement('Une échéance se paie en une fois, capital et intérêts, depuis Comptabilité > Emprunts.')
  const r = await prisma.$transaction(async (db) => {
    await verrouillerReglements(db, userId)
    await refuserEnvoiAnnule(db, userId, [entree.cleIdempotence])
    return ajouterReglementTx(db, userId, acteurId, entree)
  })
  invalidateKpi(userId)
  return reglementDTO(r)
}

export async function annulerReglement(
  userId: string,
  acteurId: string,
  id: string,
  motif: string,
  /** Une erreur de saisie ne compte à aucune date pour la TVA ; un paiement rejeté en sort au jour du rejet (revue du 2026-12-28). */
  nature: 'erreur' | 'rejet' = 'erreur',
  /** Demande d'un écran : ce qu'il montrait du versement (`controlerAnnulationDemandee`). */
  demande?: Pick<DemandeAnnulation, 'referenceLue' | 'notesLue'>,
) {
  await prisma.$transaction(async (db) => {
    await verrouillerReglements(db, userId)
    await annulerReglementTx(db, userId, acteurId, id, motif, nature, demande)
  })
  invalidateKpi(userId)
}

/** Annulation dans une transaction qui tient déjà le verrou des règlements. */
export async function annulerReglementTx(db: DbReglement, userId: string, acteurId: string, id: string, motif: string, nature: 'erreur' | 'rejet' = 'erreur', demande?: Pick<DemandeAnnulation, 'referenceLue' | 'notesLue'>) {
  const r = await db.reglement.findFirst({
    where: { id, userId },
    include: { dossier: { include: { cibles: true } } },
  })
  if (!r) throw new ErreurReglement('Règlement introuvable.', 404)
  // Demande d'un écran : le versement relu sous le verrou doit être celui que la fenêtre montrait, et une
  // annulation déjà enregistrée autrement n'est pas annoncée réussie. Un appel interne (prêt) garde la
  // répétition silencieuse.
  if (demande ? controlerAnnulationDemandee(r, { motif, nature, ...demande }) : r.annuleLe) return
  const candidats = r.dossier.cibles.sort(
    (a, b) => Number(b.type === 'Facture') - Number(a.type === 'Facture'),
  )
  let cible: CibleResolue | undefined
  for (const c of candidats) {
    try {
      let idSource = Number(c.reference)
      // Les miroirs automatiques sont régénérés : leur PK change, leur clé
      // métier reste stable. Retrouver la pièce actuelle pour la correction.
      if (['VenteManuelle', 'DepenseManuelle'].includes(c.type) && c.cle.startsWith('[')) {
        const [nature, sourceType, mode, reference] = JSON.parse(c.cle) as string[]
        const where = {
          userId,
          auto: true,
          sourceType,
          ...(mode === 'ref' ? { sourceRef: reference } : { sourceId: Number(reference) }),
        }
        const miroir =
          nature === 'vente'
            ? await db.venteManuelle.findFirst({ where, select: { id: true } })
            : await db.depenseManuelle.findFirst({ where, select: { id: true } })
        if (miroir) idSource = miroir.id
      }
      cible = await resoudreCibleReglement(
        db,
        userId,
        { type: c.type as CibleDeReglement['type'], id: idSource },
        true,
      )
      break
    } catch (e) {
      if (!(e instanceof ErreurReglement) || e.status !== 404) throw e
    }
  }
  if (!cible)
    throw new ErreurReglement('La pièce d’origine doit être régularisée avant son règlement.')
  const apres =
    (await montantRegleDossier(db, userId, r.dossierId)) - entierCentimes(r.montantCentimes)
  if (apres < 0)
    throw new ErreurReglement('Annulez d’abord le remboursement associé à ce règlement.')
  // Sans ce remboursement, la pièce serait réglée au-delà de son montant : un versement l'a suivi (C19).
  if (r.montantCentimes < BigInt(0) && apres > cible.brut)
    throw new ErreurReglement('Cette pièce a été réglée de nouveau après ce remboursement : l’annuler la ferait payer deux fois. Annulez d’abord le dernier versement.')
  const restants = (await db.reglement.findMany({ where: { userId, dossierId: r.dossierId, annuleLe: null, id: { not: r.id } }, select: { date: true, montantCentimes: true } }))
  if (r.montantCentimes > BigInt(0) && jourDecouvert(restants, r.date))
    throw new ErreurReglement('Un remboursement de cette pièce a été fait avec cet argent. Annulez d’abord ce remboursement.')
  await db.reglement.update({
    where: { id, userId },
    data: { annuleLe: new Date(), annulePar: acteurId, motifAnnulation: motif, natureAnnulation: nature },
  })
  // Le dossier ne servait qu'à détailler un paiement déjà déclaré payé : sans
  // saisie active, la pièce retrouve son état d'avant (« payée sans détail »,
  // à son jour et dans son mode) au lieu de redevenir due. Le dossier est
  // alors détaché de la pièce, une fois pour toutes : elle se lit partout
  // comme une pièce sans dossier (listes, modification, FEC), et une nouvelle
  // saisie ouvrira un dossier neuf, jugé sur l'état de la pièce à ce
  // moment-là. Les saisies annulées restent en base, hors journal
  // (`chargerFecReglements`).
  // Un paiement rejeté dément le pointage : l'argent est venu puis reparti, la
  // pièce est due de nouveau et garde son dossier, versement et rejet compris.
  const actifsRestants = await db.reglement.count({
    where: { userId, dossierId: r.dossierId, annuleLe: null },
  })
  if (r.dossier.historiqueDeclarePaye && nature === 'rejet') {
    await db.dossierReglement.update({ where: { id: r.dossierId, userId }, data: { historiqueDeclarePaye: false, datePaiementDeclaree: null, modePaiementDeclare: null } })
    await projeterEtatReglement(db, userId, cible, r.dossierId)
  } else if (r.dossier.historiqueDeclarePaye && actifsRestants === 0) {
    await rendrePointage(db, userId, cible, r.dossier)
    await db.cibleReglement.deleteMany({ where: { userId, dossierId: r.dossierId } })
  } else await projeterEtatReglement(db, userId, cible, r.dossierId, r.dossier.modePaiementDeclare)
}

/**
 * Corrige en place la référence et la note d'un règlement. Ni l'une ni
 * l'autre ne change le montant, la date ou le compte de l'écriture : passer
 * par « Annuler la saisie » puis ressaisir créait, pour un règlement d'un
 * exercice passé, une contre-écriture datée du jour et doublait la sortie de
 * banque de l'exercice d'origine au FEC.
 */
export async function corrigerReglementSansEffet(
  userId: string,
  entree: z.infer<typeof corrigerReglementSchema>,
) {
  const corrige = await prisma.$transaction(async (db) => {
    await verrouillerReglements(db, userId)
    const courant = await db.reglement.findFirst({ where: { id: entree.id, userId } })
    if (!courant) throw new ErreurReglement('Règlement introuvable.', 404)
    if (courant.annuleLe)
      throw new ErreurReglement('Cette saisie est annulée : elle ne se corrige plus. Saisissez un nouveau règlement.')
    // Le règlement n'a pas de numéro de version : la référence et la note que
    // l'écran avait lues sont comparées sous le verrou.
    if ((courant.reference ?? null) !== (entree.referenceLue || null) || (courant.notes ?? null) !== (entree.notesLue || null))
      throw new ErreurReglement('Ce règlement a été modifié depuis son ouverture. Actualisez puis réessayez.')
    return db.reglement.update({
      where: { id: courant.id, userId },
      data: { reference: entree.reference || null, notes: entree.notes || null },
    })
  })
  return reglementDTO(corrige)
}

export { chargerSoldesReglements } from './lecture-reglements'
export type ReglementTx = Prisma.TransactionClient
