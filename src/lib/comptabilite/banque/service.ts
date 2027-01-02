import type { CompteBancaire, OperationBancaire, Prisma } from '@prisma/client'
import type { z } from 'zod'
import prisma from '@/lib/prisma'
import { invalidateKpi } from '@/lib/kpi'
import { rapprochementSchema } from '@/lib/validations/reglements'
import {
  ajouterReglementTx,
  verifierAllocationBancaire,
  verrouillerReglements,
  reglementDTO,
} from '../reglements'
import { payerEcheanceTx } from '../emprunts.server'
import { refuserEnvoiAnnule } from '../envoi-repris'
import { entierCentimes, ErreurReglement, lireMontant } from '../monnaie'
import { lireReleveCsv, verifierDeviseReleve } from './releve'
import { estFamilleVirement, FAMILLE_ESPECES } from './familles-virement'
import { DELAI_GESTE_BANQUE, sansToucherExerciceClos } from './exercices-clos'
import { formatJourPiece } from '@/lib/facture-regles'
export function compteDTO(c: CompteBancaire) {
  return {
    id: c.id,
    nom: c.nom,
    devise: c.devise,
    source: c.connexionStripeId ? 'stripe' : 'releve',
    archive: c.archive,
    solde: c.soldeCentimes == null ? null : entierCentimes(c.soldeCentimes) / 100,
    soldeAu: c.soldeAu,
  }
}
export function operationDTO(
  o: OperationBancaire & {
    reglements: Array<{ id: string; montantCentimes: bigint; partieBancaire: string; dossier?: { libelle: string } }>
    virementsSortants?: Array<{ id: string }>
    virementsEntrants?: Array<{ id: string }>
  },
) {
  const especes = o.famille === FAMILLE_ESPECES
  const virementRapproche = especes || Boolean(o.virementsSortants?.length || o.virementsEntrants?.length)
  const utilise = (partie: string) =>
    o.reglements
      .filter((r) => r.partieBancaire === partie)
      .reduce((n, r) => n + Math.abs(entierCentimes(r.montantCentimes)), 0)
  return {
    id: o.id,
    compteId: o.compteId,
    date: o.date,
    libelle: o.libelle,
    reference: o.referenceExterne,
    montant: entierCentimes(o.montantCentimes) / 100,
    brut: entierCentimes(o.brutCentimes) / 100,
    frais: entierCentimes(o.fraisCentimes) / 100,
    famille: o.famille,
    statut: o.statut,
    aVerifier: o.aVerifier,
    motifExclusion: o.motifExclusion,
    virementRapproche,
    especes,
    reglements: o.reglements.map((r) => ({ id: r.id, libelle: r.dossier?.libelle ?? 'Règlement', montant: entierCentimes(r.montantCentimes) / 100 })),
    virementId: o.virementsSortants?.[0]?.id ?? o.virementsEntrants?.[0]?.id ?? null,
    restePrincipal: virementRapproche
      ? 0
      : Math.max(0, Math.abs(entierCentimes(o.brutCentimes)) - utilise('principal')) / 100,
    resteFrais:
      Math.max(0, Math.abs(entierCentimes(o.fraisCentimes)) - utilise('frais')) / 100,
  }
}
/** Mise en production de la lecture du sens (« Montant ; Sens ») : seules les lignes importées avant peuvent être à l'envers. */
const CORRECTION_DU_SENS = new Date('2026-12-29T00:00:00+01:00')

export async function importerReleve(userId: string, compteId: string, texte: string) {
  const lignes = lireReleveCsv(texte)
  return prisma.$transaction(
    async (db) => {
      await verrouillerReglements(db, userId)
      const compte = await db.compteBancaire.findFirst({
        where: { id: compteId, userId, archive: false },
      })
      if (!compte || compte.connexionStripeId)
        throw new ErreurReglement('Choisissez un compte de relevés actif.', 400)
      verifierDeviseReleve(lignes, compte.devise)
      const existantes = await db.operationBancaire.findMany({
        where: { compteId, userId, referenceExterne: { in: lignes.map((l) => l.reference) } },
      })
      const parRef = new Map(existantes.map((o) => [o.referenceExterne, o]))
      const nouvelles: Prisma.OperationBancaireCreateManyInput[] = []
      // Relevé « Montant ; Sens » importé avant le 2026-12-28 : ses achats étaient
      // entrés en recettes. La même ligne, au montant opposé, est redressée ici
      // si elle est libre ; ajoutée à côté, l'erreur serait restée.
      // Ce redressement ne vaut que pour cet héritage : une ligne importée avant
      // la correction, relue depuis un fichier qui dit le sens dans une colonne.
      // Ailleurs, deux montants opposés du même jour sont deux mouvements : un
      // remboursement de +17,50 € importé à part remplaçait l'achat de −17,50 €
      // (fiche du 2026-12-31). Sous une autre référence, il faut de plus que les
      // deux soient calculées par Gleba (`csv:…`, faute de colonne Référence :
      // elles dépendent du montant, donc de son signe) ; une référence écrite
      // par la banque désigne son mouvement.
      const calculee = (reference: string) => reference.startsWith('csv:')
      const refsDuFichier = new Set(lignes.map((l) => l.reference))
      const inversees = await db.operationBancaire.findMany({
        where: { compteId, userId, famille: 'releve', createdAt: { lt: CORRECTION_DU_SENS }, date: { in: lignes.map((l) => l.date) }, montantCentimes: { in: lignes.map((l) => BigInt(-l.montantCentimes)) } },
        include: { reglements: { where: { userId, annuleLe: null }, select: { id: true } }, virementsSortants: { select: { id: true } }, virementsEntrants: { select: { id: true } } },
      })
      const dejaRedressees = new Set<string>()
      let corrigees = 0
      for (const l of lignes) {
        const ancienne = parRef.get(l.reference)
        const inversee = !l.sensLu ? undefined : inversees.find((o) => !dejaRedressees.has(o.id) && o.montantCentimes === BigInt(-l.montantCentimes) && o.libelle === l.libelle
          && o.date.getTime() === l.date.getTime()
          && (o.referenceExterne === l.reference || (!ancienne && !refsDuFichier.has(o.referenceExterne) && calculee(l.reference) && calculee(o.referenceExterne))))
        if (inversee) {
          if (inversee.reglements.length || inversee.virementsSortants.length || inversee.virementsEntrants.length)
            throw new ErreurReglement(`La ligne « ${l.libelle.slice(0, 80)} » du ${formatJourPiece(l.date)} avait été importée dans l’autre sens et elle est rapprochée. Défaites d’abord ce rapprochement, puis relancez l’import : elle sera redressée.`)
          await db.operationBancaire.update({ where: { id: inversee.id, userId }, data: { montantCentimes: BigInt(l.montantCentimes), brutCentimes: BigInt(l.montantCentimes), referenceExterne: l.reference } })
          dejaRedressees.add(inversee.id)
          corrigees++
        } else if (ancienne) {
          if (
            ancienne.montantCentimes !== BigInt(l.montantCentimes) ||
            ancienne.libelle !== l.libelle ||
            ancienne.date.getTime() !== l.date.getTime()
          )
            throw new ErreurReglement(
              // Même ligne, montant opposé : importée jadis dans l'autre sens, elle ne se redresse que depuis un fichier qui dit le sens.
              ancienne.montantCentimes === BigInt(-l.montantCentimes) && ancienne.libelle === l.libelle && ancienne.date.getTime() === l.date.getTime()
                ? `La ligne « ${l.libelle.slice(0, 80)} » du ${formatJourPiece(l.date)} existe déjà avec le montant opposé. ` + (!l.sensLu && ancienne.createdAt < CORRECTION_DU_SENS
                  // Seule une ligne d'avant la correction du sens, relue depuis un fichier qui dit le sens, se redresse.
                  ? 'Si elle avait été importée dans l’autre sens, réimportez un relevé qui porte une colonne de sens (débit ou crédit) : elle sera redressée. Aucun remplacement automatique.'
                  : 'Vérifiez le sens (débit ou crédit) de cette ligne dans le fichier. Aucun remplacement automatique.')
                : 'Une référence existe avec un autre montant, une autre date ou un autre libellé. Aucun remplacement automatique.',
            )
        } else
          nouvelles.push({
            userId,
            compteId,
            referenceExterne: l.reference,
            date: l.date,
            libelle: l.libelle,
            montantCentimes: BigInt(l.montantCentimes),
            brutCentimes: BigInt(l.montantCentimes),
          })
      }
      const resultat = nouvelles.length
        ? await db.operationBancaire.createMany({ data: nouvelles })
        : { count: 0 }
      return { importees: resultat.count, dejaPresentes: lignes.length - resultat.count - corrigees, corrigees }
    },
    { timeout: 30000 },
  )
}
/**
 * Fiche du 2026-12-27 : un ticket de 12,50 € en espèces, rapproché d'une entrée
 * bancaire de même montant, quittait la caisse pour la banque au FEC. Le dépôt
 * de la recette est un autre mouvement (`noterMouvementEspeces`).
 */
function refuserEspeces(mode: string) {
  if (mode === 'Espèces')
    throw new ErreurReglement(
      'Un règlement en espèces reste en caisse : il ne se rapproche pas d’un mouvement bancaire. Si cette ligne est le dépôt de votre recette, choisissez « Dépôt ou retrait d’espèces ».',
    )
}

/** Un dépôt ou un retrait d'espèces : la caisse et la banque se répondent, sans recette ni dépense. */
export async function noterMouvementEspeces(userId: string, operationId: string, annuler: boolean) {
  await prisma.$transaction(async (db) => {
    await verrouillerReglements(db, userId)
    const op = await db.operationBancaire.findFirst({
      where: { id: operationId, userId },
      include: {
        compte: { select: { connexionStripeId: true } },
        reglements: { where: { userId, annuleLe: null }, select: { id: true } },
        virementsSortants: { select: { id: true } }, virementsEntrants: { select: { id: true } },
      },
    })
    if (!op) throw new ErreurReglement('Opération introuvable.', 404)
    if (annuler) {
      if (op.famille !== FAMILLE_ESPECES) throw new ErreurReglement('Ce mouvement a déjà changé. Actualisez les mouvements.')
      await sansToucherExerciceClos(db, userId, { operations: [op.id] }, () =>
        db.operationBancaire.update({ where: { id: op.id, userId }, data: { famille: 'releve' } }))
      return
    }
    if (op.famille === FAMILLE_ESPECES) return
    if (op.compte.connexionStripeId || op.famille !== 'releve')
      throw new ErreurReglement('Seule une ligne de relevé bancaire peut être un dépôt ou un retrait d’espèces.')
    if (op.statut !== 'comptabilisee' || op.aVerifier || op.reglements.length || op.virementsSortants.length || op.virementsEntrants.length)
      throw new ErreurReglement('Ce mouvement est déjà rapproché, exclu ou à vérifier.')
    await sansToucherExerciceClos(db, userId, { operations: [op.id] }, () =>
      db.operationBancaire.update({ where: { id: op.id, userId }, data: { famille: FAMILLE_ESPECES } }))
  }, DELAI_GESTE_BANQUE)
  invalidateKpi(userId)
}

/**
 * Retire le lien entre un règlement et son opération bancaire. Ni la pièce, ni
 * le montant, ni la date du règlement ne changent ; la note en garde la trace.
 * Fiche du 2026-12-27 : un règlement de caisse, protégé de l'annulation, restait
 * lié à la mauvaise ligne du relevé.
 */
export async function defaireRapprochement(userId: string, reglementId: string, operationId: string) {
  const reglement = await prisma.$transaction(async (db) => {
    await verrouillerReglements(db, userId)
    const r = await db.reglement.findFirst({
      where: { id: reglementId, userId, annuleLe: null, operationBancaireId: operationId },
      include: { operationBancaire: { select: { referenceExterne: true, date: true, libelle: true } } },
    })
    if (!r?.operationBancaire)
      throw new ErreurReglement('Ce rapprochement a déjà changé. Actualisez les mouvements.', 404)
    const trace = `Rapprochement défait le ${formatJourPiece(new Date())} : ligne bancaire « ${r.operationBancaire.libelle.slice(0, 120)} » du ${formatJourPiece(r.operationBancaire.date)}.`
    // La note du règlement passe avant la trace : c'est elle qui se raccourcit.
    const place = 2000 - (r.notes ? r.notes.length + 1 : 0)
    return sansToucherExerciceClos(db, userId, { operations: [operationId], reglements: [r.id], rapprochement: true }, () => db.reglement.update({
      where: { id: r.id, userId },
      data: { operationBancaireId: null, partieBancaire: 'principal', notes: [r.notes, place > 0 ? trace.slice(0, place) : null].filter(Boolean).join('\n') },
    }))
  }, DELAI_GESTE_BANQUE)
  invalidateKpi(userId)
  return reglementDTO(reglement)
}

export async function rapprocherOperation(
  userId: string,
  acteurId: string,
  entree: z.infer<typeof rapprochementSchema>,
) {
  const reglement = await prisma.$transaction(async (db) => {
    await verrouillerReglements(db, userId)
    const objets = { operations: [entree.operationId], reglements: entree.reglementId ? [entree.reglementId] : [], rapprochement: true }
    return sansToucherExerciceClos(db, userId, objets, () => rapprocherTx(db, userId, acteurId, entree))
  }, DELAI_GESTE_BANQUE)
  invalidateKpi(userId)
  return reglementDTO(reglement)
}

async function rapprocherTx(db: Prisma.TransactionClient, userId: string, acteurId: string, entree: z.infer<typeof rapprochementSchema>) {
  const lien = { operationId: entree.operationId, partie: entree.partie }
  if (entree.reglementId) {
    const r = await db.reglement.findFirst({
      where: { id: entree.reglementId, userId, annuleLe: null },
      include: { dossier: true },
    })
    if (!r) throw new ErreurReglement('Règlement introuvable.', 404)
    refuserEspeces(r.modeReglement)
    if (
      r.operationBancaireId &&
      (r.operationBancaireId !== lien.operationId || r.partieBancaire !== lien.partie)
    )
      throw new ErreurReglement('Ce règlement est déjà rapproché avec une autre opération.')
    await verifierAllocationBancaire(
      db,
      userId,
      lien,
      r.dossier.sens,
      entierCentimes(r.montantCentimes),
      r.dossier.devise,
      r.id,
    )
    return db.reglement.update({
      where: { id: r.id, userId },
      data: { operationBancaireId: lien.operationId, partieBancaire: lien.partie },
    })
  }
  const op = await db.operationBancaire.findFirst({
    where: { id: entree.operationId, userId },
    include: { compte: true },
  })
  if (!op || !entree.cible || entree.montant === undefined || !entree.modeReglement)
    throw new ErreurReglement('Opération, pièce ou montant manquant.', 400)
  refuserEspeces(entree.modeReglement)
  await refuserEnvoiAnnule(db, userId, [entree.cleIdempotence])
  // Un seul prélèvement paie le capital, les intérêts et l'assurance.
  if (entree.cible.type === 'EcheanceEmprunt') {
    if (entree.remboursement || entree.partie === 'frais') throw new ErreurReglement('Une échéance de prêt se règle avec le montant prélevé.')
    return payerEcheanceTx(db, userId, acteurId, entree.cible.id, { date: op.date, modeReglement: entree.modeReglement, reference: op.referenceExterne, cleIdempotence: entree.cleIdempotence, montant: lireMontant(entree.montant) / 100 }, lien)
  }
  return ajouterReglementTx(
    db,
    userId,
    acteurId,
    {
      ...entree.cible,
      montant: entree.montant,
      date: op.date,
      modeReglement: entree.modeReglement,
      reference: op.referenceExterne,
      cleIdempotence: entree.cleIdempotence,
      remboursement: entree.remboursement,
    },
    lien,
  )
}

/** Un virement interne déplace la trésorerie, sans créer recette ni dépense. */
export async function rapprocherVirement(
  userId: string,
  acteurId: string,
  sortieId: string,
  entreeId: string,
) {
  return prisma.$transaction(async (db) => {
    await verrouillerReglements(db, userId)
    if (sortieId === entreeId)
      throw new ErreurReglement('Choisissez deux opérations distinctes.', 400)
    const deja = await db.virementBancaire.findFirst({
      where: {
        userId,
        OR: [{ operationSortieId: sortieId }, { operationEntreeId: entreeId }],
      },
    })
    if (deja) {
      if (deja.operationSortieId === sortieId && deja.operationEntreeId === entreeId)
        return { id: deja.id }
      throw new ErreurReglement('Une de ces opérations est déjà liée à un autre virement.')
    }
    const operations = await db.operationBancaire.findMany({
      where: { userId, id: { in: [sortieId, entreeId] } },
      include: {
        compte: { include: { connexionStripe: { select: { modeTest: true } } } },
        reglements: { where: { userId, annuleLe: null, partieBancaire: 'principal' } },
      },
    })
    const sortie = operations.find((o) => o.id === sortieId),
      entree = operations.find((o) => o.id === entreeId)
    if (!sortie || !entree) throw new ErreurReglement('Virement introuvable.', 404)
    if (
      sortie.compteId === entree.compteId ||
      sortie.compte.devise !== entree.compte.devise ||
      sortie.brutCentimes >= BigInt(0) ||
      entree.brutCentimes <= BigInt(0) ||
      sortie.brutCentimes !== -entree.brutCentimes
    )
      throw new ErreurReglement(
        'Le débit et le crédit doivent avoir le même montant, la même devise et deux comptes différents.',
      )
    if (
      [sortie, entree].some(
        (o) =>
          o.aVerifier ||
          !['comptabilisee', 'ignoree'].includes(o.statut) ||
          o.reglements.length ||
          o.famille === FAMILLE_ESPECES ||
          o.compte.connexionStripe?.modeTest,
      )
    )
      throw new ErreurReglement(
        'Ces opérations ne sont pas disponibles pour un virement réel.',
      )
    return sansToucherExerciceClos(db, userId, { operations: [sortie.id, entree.id] }, async () => {
      const v = await db.virementBancaire.create({
        data: { userId, acteurId, operationSortieId: sortie.id, operationEntreeId: entree.id },
      })
      await db.operationBancaire.updateMany({
        where: { userId, id: { in: [sortie.id, entree.id] } },
        // Le motif d'une opération exclue est gardé : défaire le virement la
        // rend à son exclusion (il n'est affiché que sous le statut « ignoree »).
        data: { statut: 'comptabilisee' },
      })
      return { id: v.id }
    })
  }, DELAI_GESTE_BANQUE)
}

/** Défaire une association conserve les deux mouvements et tous les versements. */
export async function defaireVirement(userId: string, virementId: string) {
  return prisma.$transaction(async (db) => {
    await verrouillerReglements(db, userId)
    const virement = await db.virementBancaire.findFirst({ where: { id: virementId, userId } })
    if (!virement)
      throw new ErreurReglement(
        'Ce rapprochement a déjà changé. Actualisez les mouvements.',
        404,
      )
    const operations = [virement.operationSortieId, virement.operationEntreeId]
    await sansToucherExerciceClos(db, userId, { operations }, async () => {
      await db.virementBancaire.delete({ where: { id: virement.id, userId } })
      // Un mouvement exclu avant le virement retrouve son exclusion et son motif.
      await db.operationBancaire.updateMany({
        where: { userId, id: { in: operations }, motifExclusion: { not: null } },
        data: { statut: 'ignoree' },
      })
    })
    return {
      operationSortieId: virement.operationSortieId,
      operationEntreeId: virement.operationEntreeId,
    }
  }, DELAI_GESTE_BANQUE)
}

/** Accepter les données révisées seulement si les liens existants restent cohérents. */
export async function validerOperationRevisee(userId: string, operationId: string) {
  await prisma.$transaction(async (db) => {
    await verrouillerReglements(db, userId)
    const op = await db.operationBancaire.findFirst({
      where: { id: operationId, userId },
      include: {
        compte: true,
        reglements: {
          where: { userId, annuleLe: null },
          include: { dossier: { select: { sens: true, devise: true } } },
        },
      },
    })
    if (!op) throw new ErreurReglement('Opération introuvable.', 404)
    if (!op.aVerifier) return
    if (op.reglements.length && op.statut !== 'comptabilisee') {
      throw new ErreurReglement(
        'Ce mouvement est en attente ou exclu. Conservez-le à vérifier tant que des règlements y sont affectés.',
      )
    }
    if (
      estFamilleVirement(op.famille) &&
      op.reglements.some((r) => r.partieBancaire === 'principal')
    ) {
      throw new ErreurReglement(
        'Ce mouvement est devenu un virement entre comptes. Corrigez d’abord les règlements commerciaux qui lui sont affectés ; les frais peuvent rester liés.',
      )
    }
    for (const partie of ['principal', 'frais']) {
      const budget = entierCentimes(partie === 'frais' ? -op.fraisCentimes : op.brutCentimes)
      const lignes = op.reglements.filter((r) => r.partieBancaire === partie)
      const total = lignes.reduce((n, r) => n + Math.abs(entierCentimes(r.montantCentimes)), 0)
      if (
        total > Math.abs(budget) ||
        lignes.some(
          (r) =>
            r.dossier.devise !== op.compte.devise ||
            Math.sign(
              (r.dossier.sens === 'encaissement' ? 1 : -1) * entierCentimes(r.montantCentimes),
            ) !== Math.sign(budget),
        )
      ) {
        throw new ErreurReglement(
          'Les règlements ne correspondent plus au mouvement révisé. Corrigez d’abord leur journal, puis vérifiez à nouveau ce mouvement.',
        )
      }
    }
    const virement = await db.virementBancaire.findFirst({
      where: { userId, OR: [{ operationSortieId: op.id }, { operationEntreeId: op.id }] },
      include: {
        operationSortie: { include: { compte: true } },
        operationEntree: { include: { compte: true } },
      },
    })
    if (virement) {
      const { operationSortie: sortie, operationEntree: entree } = virement
      if (
        sortie.brutCentimes >= BigInt(0) ||
        entree.brutCentimes <= BigInt(0) ||
        sortie.brutCentimes !== -entree.brutCentimes ||
        sortie.compte.devise !== entree.compte.devise
      )
        throw new ErreurReglement(
          'Défaites d’abord le rapprochement de ce virement : ses deux montants ne correspondent plus.',
        )
    }
    await db.operationBancaire.update({
      where: { id: op.id, userId },
      data: { aVerifier: false },
    })
  })
}
