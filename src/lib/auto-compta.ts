import { prixDuJourAliment } from '@/lib/elevage/cout-consommation'
import { chargerHistoriqueRegimeTva, collecteTvaAu, datePaieLait } from '@/lib/comptabilite/regime-tva-historique'
import { clientExonereDeLaVente, tauxFruitsVerger, tauxTvaVente } from '@/lib/comptabilite/tva-vente'
import { arrondiEuros, prixUnitaireDuMontant } from '@/lib/comptabilite/arrondi'
import { accorderCredit } from '@/lib/comptabilite/encaissement-vente'
import { ventilerTTC } from '@/lib/comptabilite/ventilation-ttc'
import { montantsPaieTtc } from '@/lib/elevage/paie-lait'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
import { verrouillerReglements } from '@/lib/comptabilite/verrou-reglements'
/**
 * Auto-Comptabilite - Generation automatique d'ecritures comptables
 *
 * Ce module cree/supprime automatiquement des VenteManuelle et DepenseManuelle
 * lorsque des operations (recoltes, ventes produits, abattages, interventions)
 * sont enregistrees dans les autres modules.
 *
 * Les ecritures auto sont identifiees par : auto=true, sourceType, sourceId
 */

import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { libelleUniteQuantite, type UniteQuantite } from '@/lib/recolte/projection'
import { formatQuantite } from '@/lib/recolte/quantites'
import { selectSuiviConserve, suiviConserve, type SuiviVente } from '@/lib/comptabilite/ecriture-derivee'
import { libellesVenteBois } from '@/lib/verger/production-bois'
import { montantVenteFruit } from '@/lib/verger/montant-vente'
import { TAUX_TVA_BOIS_PAR_DEFAUT } from '@/lib/verger/tva-bois'
import { cleSourceReglement } from '@/lib/comptabilite/cle-reglement'
import { suiviReglementActif, synchroniserReglementSource, verifierSuppressionSourceReglee, rattacherReglementsFacture } from '@/lib/comptabilite/suivi-reglement-source'
import { selectPrixFertilisant, valeurFertilisation } from '@/lib/comptabilite/valorisation-fertilisation'
import { depensesIntervention, libelleDepenseIntervention, SOURCES_DEPENSE_INTERVENTION, type CoutsIntervention, type DepenseIntervention } from '@/lib/interventions/couts'
import { formatNombre } from '@/lib/format-utils'
import { identiteFruit } from '@/lib/verger/identite-fruit'

// ============================================================
// HELPERS
// ============================================================

type AutoComptaTx = Prisma.TransactionClient

/**
 * Tous les miroirs de dépense naissent payés : « payé » n'y apprend rien
 * (opérations d'arbre et campagnes de plantation alignées le 2026-10-30). La
 * garde du 2026-10-28, qui refusait de corriger le coût d'un miroir payé sans
 * versement détaillé, bloquait donc toute modification de la source
 * (régression P1, revue du 2026-10-29) : une correction garde le pointage
 * existant ; un journal de versements détaillés reste géré par
 * `synchroniserReglementSource`.
 */
async function suiviDuMiroirDepense(db: AutoComptaTx, where: { userId: string; sourceType: string; sourceId: number; auto: true }, montant?: number) {
  await verrouillerReglements(db, where.userId)
  await db.$queryRaw`SELECT id FROM depenses_manuelles WHERE user_id = ${where.userId} AND source_type = ${where.sourceType} AND source_id = ${where.sourceId} AND auto = true FOR UPDATE`
  const ancienne = await db.depenseManuelle.findFirst({
    where,
    select: { paye: true, modeReglement: true, numeroPiece: true, journal: true, pjUrl: true, notes: true, refFacture: true, dateEcheance: true },
  })
  const cle = cleSourceReglement('depense', where.sourceType, where.sourceId)
  const reglement = montant !== undefined ? await synchroniserReglementSource(db, where.userId, cle, montant) : {}
  // Le montant appartient à la source ; seul le suivi est reporté.
  const suivi = ancienne ? { paye: ancienne.paye, modeReglement: ancienne.modeReglement, numeroPiece: ancienne.numeroPiece,
    journal: ancienne.journal, pjUrl: ancienne.pjUrl, notes: ancienne.notes, refFacture: ancienne.refFacture, dateEcheance: ancienne.dateEcheance } : {}
  return { ...suivi, ...reglement }
}

/**
 * Date d'un miroir dont la source n'a pas de date : celle du miroir existant,
 * figée à sa première création ; aujourd'hui seulement s'il n'existe pas encore.
 * Le miroir est supprimé puis recréé à chaque modification de la source : daté
 * `new Date()` à chaque fois, l'achat d'un lot sans date d'arrivée quittait son
 * exercice (parfois clos) dès qu'on changeait une note ou une parcelle.
 */
async function dateMiroirDepenseSansSource(db: AutoComptaTx, where: Prisma.DepenseManuelleWhereInput): Promise<Date> {
  const ancienne = await db.depenseManuelle.findFirst({ where, select: { date: true } })
  return ancienne?.date ?? new Date()
}

function inAutoComptaTransaction<T>(
  tx: AutoComptaTx | undefined,
  operation: (db: AutoComptaTx) => Promise<T>,
): Promise<T> {
  return tx ? operation(tx) : prisma.$transaction(operation)
}

/**
 * Suivi (règlement, pièce, journal, justificatif, notes) saisi sur le miroir
 * qu'une source va régénérer, à reporter sur le nouveau (ticket cmvgdzsf7,
 * 2026-10-20). Les fonctions ci-dessous suppriment puis recréent le miroir à
 * chaque modification de la source : la pièce saisie dans Comptabilité >
 * Transactions aurait disparu à la modification suivante de la vente.
 */
async function suiviDuMiroirVente(
  db: AutoComptaTx,
  where: Prisma.VenteManuelleWhereInput,
  montant?: number,
  conserverPointage = false,
): Promise<SuiviVente & { paye?: boolean }> {
  if (typeof where.userId === 'string') await verrouillerReglements(db, where.userId)
  const ancienne = await db.venteManuelle.findFirst({
    where,
    select: { ...selectSuiviConserve(), ...(conserverPointage ? { paye: true } : {}) } as Prisma.VenteManuelleSelect,
  })
  const identite = typeof where.userId === 'string' && typeof where.sourceType === 'string' && (typeof where.sourceId === 'number' || typeof where.sourceRef === 'string')
  const reglement = montant !== undefined && identite ? await synchroniserReglementSource(db, where.userId as string, cleSourceReglement('vente', where.sourceType as string, (where.sourceId ?? where.sourceRef) as number | string, where.sourceId == null), montant) : {}
  return { ...suiviConserve(ancienne), ...(conserverPointage && ancienne ? { paye: ancienne.paye } : {}), ...reglement }
}

/**
 * Supprime une ecriture auto lorsque la source est supprimee/modifiee
 */
export async function deleteAutoEntry(
  sourceType: string,
  sourceId: number,
  table: 'vente' | 'depense',
  // Review caprin 2026-07-21 — `userId` OBLIGATOIRE quand `sourceId` n'est pas
  // une PK globalement unique. Les sources historiques passent une PK
  // auto-incrémentée (unique tous tenants confondus) → `userId` optionnel y est
  // sans effet. Mais `paie_lait` utilise un sourceId synthétique (annee*100+mois)
  // COMMUN à tous les utilisateurs : sans `userId`, le deleteMany effacerait les
  // écritures des autres fermes (perte silencieuse de CA). Toujours scoper.
  userId?: string,
  tx?: AutoComptaTx,
  options?: { remboursementConfirme?: boolean },
) {
  return inAutoComptaTransaction(tx, async (db) => {
    const where = { sourceType, sourceId, auto: true, ...(userId ? { userId } : {}) }
    const proprietaires = userId ? [userId] : (table === 'vente'
      ? await db.venteManuelle.findMany({ where, select: { userId: true } })
      : await db.depenseManuelle.findMany({ where, select: { userId: true } })).map((l) => l.userId)
    for (const proprietaire of [...new Set(proprietaires)].sort()) {
      await verrouillerReglements(db, proprietaire)
      await verifierSuppressionSourceReglee(db, proprietaire, cleSourceReglement(table, sourceType, sourceId), options)
    }
    return table === 'vente' ? db.venteManuelle.deleteMany({ where }) : db.depenseManuelle.deleteMany({ where })
  })
}

/**
 * HT et TVA d'une écriture automatique, au centime : la ventilation de sa
 * facture, de l'aide CA3 et du FEC (FB-E1G6DS). Son TTC est arrondi une fois,
 * dans chaque fonction ci-dessous (FB-88N2JL).
 */
const calculTVA = ventilerTTC

// ============================================================
// VENTES AUTOMATIQUES
// ============================================================

/**
 * Cree une VenteManuelle quand une Recolte (potager) est marquee "vendu"
 * Utilise une transaction pour eviter les doublons en cas d'appels concurrents
 */
export async function createVenteFromRecolte(
  userId: string,
  recolte: {
    id: number
    especeId: string
    quantite: number
    /**
     * Unité de la récolte vendue (2026-08-20). L'écriture portait `unite: 'kg'`
     * en dur : une vente de 300 tiges de dahlia partait en comptabilité comme
     * 300 kg, et `prixUnitaire` était lu comme un prix au kilo. Le montant, lui,
     * était juste — `prixKg` est un prix PAR UNITÉ — c'est le libellé et la
     * colonne `unite` qui mentaient.
     */
    unite?: string | null
    prixKg?: number | null
    prixTotal?: number | null
    clientNom?: string | null
    clientId?: number | null
    dateVente?: Date | string | null
    factureId?: number | null
  },
  tx?: AutoComptaTx,
) {
  // Contrat anti-double-comptage (cf. kpi/compta.ts) : une vente facturée est
  // comptée via sa Facture — pas d'écriture auto en plus.
  if (recolte.factureId) {
    return inAutoComptaTransaction(tx, async (db) => {
      await rattacherReglementsFacture(db, userId, 'vente', 'recolte', recolte.id, recolte.factureId!)
      await deleteAutoEntry('recolte', recolte.id, 'vente', userId, db)
      return null
    })
  }

  // D394 — recette au centime : 2,5 kg à 4,27 € s'écrivaient 10,675 €.
  const montantTTC = arrondiEuros(recolte.prixTotal ?? (recolte.quantite * (recolte.prixKg || 0)))
  if (montantTTC <= 0) { await deleteAutoEntry('recolte', recolte.id, 'vente', userId, tx); return null }

  const uniteVente = (recolte.unite ?? 'kg') as UniteQuantite
  const date = recolte.dateVente ? new Date(recolte.dateVente) : new Date()

  // Transaction atomique : supprimer l'ancien + creer le nouveau
  return inAutoComptaTransaction(tx, async (tx) => {
    // Scopé au compte, comme la lecture du suivi (revue du 2026-10-20).
    const miroir = { userId, sourceType: 'recolte', sourceId: recolte.id, auto: true }
    // La récolte ne porte pas son paiement : le miroir le porte. Une
    // régénération garde le pointage (une vente dépointée restait sinon
    // repassée payée), comme les ventes du verger (2026-10-30).
    const suivi = await suiviDuMiroirVente(tx, miroir, montantTTC, true)
    const clientExonere = await clientExonereDeLaVente(tx, userId, 'recolte', recolte.id, recolte.clientId)
    const tauxTVA = await tauxTvaVente(tx, userId, { date, taux: 5.5, clientExonere })
    const { montantHT, montantTVA } = calculTVA(montantTTC, tauxTVA)
    await tx.venteManuelle.deleteMany({ where: miroir })

    return tx.venteManuelle.create({
      data: {
        userId,
        date,
        categorie: 'legumes',
        description: `Vente ${recolte.especeId} - ${formatQuantite(recolte.quantite, uniteVente)}`,
        quantite: recolte.quantite,
        unite: libelleUniteQuantite(uniteVente, 1),
        prixUnitaire: recolte.prixKg || null,
        tauxTVA,
        montantHT,
        montantTVA,
        montant: montantTTC,
        clientExonere,
        clientId: recolte.clientId || null,
        clientNom: recolte.clientNom || null,
        module: 'potager',
        paye: true,
        sourceType: 'recolte',
        sourceId: recolte.id,
        auto: true,
        ...suivi,
      },
    })
  })
}

/**
 * Bug R28 — Cree une DepenseManuelle "auto" quand un LotAnimaux est acheté
 * (prixAchatTotal). Sans ça, le KPI Dépenses du dashboard (qui somme les
 * DepenseManuelle) ignorait les achats de lots, alors que la liste les agrège.
 * La liste exclut les écritures auto → pas de double comptage.
 */
export async function createDepenseFromLotAnimaux(
  userId: string,
  lot: {
    id: number
    nom?: string | null
    prixAchatTotal?: number | null
    dateArrivee?: Date | string | null
  },
  tx?: AutoComptaTx,
) {
  const montantTTC = arrondiEuros(lot.prixAchatTotal || 0)
  return inAutoComptaTransaction(tx, async (db) => {
    const suivi = await suiviDuMiroirDepense(db, { userId, sourceType: 'achat_animal', sourceId: lot.id, auto: true }, montantTTC)
    const dateSansSource = await dateMiroirDepenseSansSource(db, { userId, sourceType: 'achat_animal', sourceId: lot.id, auto: true })
    await db.depenseManuelle.deleteMany({
      where: { userId, sourceType: 'achat_animal', sourceId: lot.id, auto: true },
    })
    if (montantTTC <= 0) return null
    const { montantHT, montantTVA } = calculTVA(montantTTC, 5.5)
    return db.depenseManuelle.create({
      data: {
        userId,
        date: lot.dateArrivee ? new Date(lot.dateArrivee) : dateSansSource,
        categorie: 'achats',
        description: `Achat lot ${lot.nom || `#${lot.id}`}`,
        tauxTVA: 5.5,
        montantHT,
        montantTVA,
        montant: montantTTC,
        journal: 'AC',
        module: 'elevage',
        paye: true,
        comptable: true,
        tvaInferee: true,
        sourceType: 'achat_animal',
        sourceId: lot.id,
        auto: true,
        ...suivi,
      },
    })
  })
}

/**
 * Cree une VenteManuelle quand une RecolteArbre est marquee "vendu"
 */
export async function createVenteFromRecolteArbre(
  userId: string,
  recolteArbre: {
    id: number
    quantite: number
    prixKg?: number | null
    prixTotal?: number | null
    clientNom?: string | null
    clientId?: number | null
    dateVente?: Date | string | null
    arbre?: { nom?: string; espece?: string | null } | null
    /** Récolte d'un rang suivi en lot : c'est lui qui nomme la vente. */
    lotArbres?: { nom: string; espece: string | null } | null
    /** Espèce et variété notées à la pesée : le libellé de l'écriture ne suit pas la fiche de l'arbre. */
    especeSnapshot?: string | null
    varieteSnapshot?: string | null
    factureId?: number | null
  },
  tx?: AutoComptaTx,
) {
  // Vente facturée ⇒ comptée via la Facture, pas d'écriture auto (cf. kpi/compta.ts).
  if (recolteArbre.factureId) {
    return inAutoComptaTransaction(tx, async (db) => {
      await rattacherReglementsFacture(db, userId, 'vente', 'recolte_arbre', recolteArbre.id, recolteArbre.factureId!)
      await deleteAutoEntry('recolte_arbre', recolteArbre.id, 'vente', userId, db)
      return null
    })
  }

  const montantTTC = montantVenteFruit(recolteArbre)
  if (montantTTC <= 0) { await deleteAutoEntry('recolte_arbre', recolteArbre.id, 'vente', userId, tx); return null }

  const date = recolteArbre.dateVente ? new Date(recolteArbre.dateVente) : new Date()
  const origine = recolteArbre.lotArbres ?? recolteArbre.arbre
  const arbreNom = origine?.nom || 'Fruits'
  const especeNom = identiteFruit(recolteArbre, origine ?? {}).espece || ''

  return inAutoComptaTransaction(tx, async (tx) => {
    // Scopé au compte, comme la lecture du suivi (revue du 2026-10-20).
    const miroir = { userId, sourceType: 'recolte_arbre', sourceId: recolteArbre.id, auto: true }
    const ancien = await tx.venteManuelle.findFirst({ where: miroir, select: { paye: true } })
    const suivi = await suiviDuMiroirVente(tx, miroir, montantTTC)
    const clientExonere = await clientExonereDeLaVente(tx, userId, 'recolte_arbre', recolteArbre.id, recolteArbre.clientId)
    const tauxTVA = await tauxTvaVente(tx, userId, { date, taux: await tauxFruitsVerger(tx, userId), clientExonere })
    const { montantHT, montantTVA } = calculTVA(montantTTC, tauxTVA)
    await tx.venteManuelle.deleteMany({ where: miroir })

    return tx.venteManuelle.create({
      data: {
        userId,
        date,
        categorie: 'fruits',
        description: `Vente ${arbreNom}${especeNom ? ` (${especeNom})` : ''} - ${formatNombre(recolteArbre.quantite, 3)} kg`,
        quantite: recolteArbre.quantite,
        unite: 'kg',
        prixUnitaire: recolteArbre.prixKg || null,
        tauxTVA,
        montantHT,
        montantTVA,
        montant: montantTTC,
        clientExonere,
        clientId: recolteArbre.clientId || null,
        clientNom: recolteArbre.clientNom || null,
        module: 'verger',
        paye: ancien?.paye ?? false,
        sourceType: 'recolte_arbre',
        sourceId: recolteArbre.id,
        auto: true,
        ...suivi,
      },
    })
  })
}

/**
 * Cree une VenteManuelle quand une VenteProduit (oeufs, viande, etc.) est creee
 */
export async function createVenteFromVenteProduit(
  userId: string,
  venteProduit: {
    id: number
    type: string
    description?: string | null
    prixTotal: number
    quantite?: number
    unite?: string
    prixUnitaire?: number
    client?: string | null
    date?: Date | string | null
    tauxTVA?: number | null
    factureId?: number | null
    paye?: boolean | null
    modeReglement?: string | null
  },
  tx?: AutoComptaTx,
) {
  // Vente facturée ⇒ comptée via la Facture, pas d'écriture auto (cf. kpi/compta.ts).
  if (venteProduit.factureId) {
    return inAutoComptaTransaction(tx, async (db) => {
      await rattacherReglementsFacture(db, userId, 'vente', 'vente_produit', venteProduit.id, venteProduit.factureId!)
      await deleteAutoEntry('vente_produit', venteProduit.id, 'vente', userId, db)
      return null
    })
  }

  const montantTTC = arrondiEuros(venteProduit.prixTotal)
  if (montantTTC <= 0) {
    // Revue élevage 2026-07-21 — purge de l'écriture auto précédente : une vente
    // éditée à 0 € (don) laissait sinon un revenu fantôme en compta (le
    // deleteMany plus bas n'était jamais atteint).
    await deleteAutoEntry('vente_produit', venteProduit.id, 'vente', userId, tx)
    return null
  }

  const date = venteProduit.date ? new Date(venteProduit.date) : new Date()

  // Determiner la categorie selon le type de produit
  let categorie = 'autre'
  if (venteProduit.type === 'oeufs') categorie = 'oeufs'
  else if (venteProduit.type === 'viande') categorie = 'viande'
  else if (venteProduit.type === 'lait') categorie = 'lait'
  else if (venteProduit.type === 'fromage') categorie = 'fromage'
  // « Animaux vivants » dans Transactions, comme les cessions réservées (et
  // non plus « Viande » : un agneau vendu vivant n'est pas de la viande).
  else if (venteProduit.type === 'animal_vivant') categorie = 'animal_vivant'
  else if (['miel', 'cire', 'propolis', 'pollen', 'gelee_royale', 'autre_ruche'].includes(venteProduit.type)) {
    categorie = 'produits_ruche'
  }

  return inAutoComptaTransaction(tx, async (db) => {
    const suivi = await suiviDuMiroirVente(db, { userId, sourceType: 'vente_produit', sourceId: venteProduit.id, auto: true }, montantTTC)
    const tauxTVA = await tauxTvaVente(db, userId, { date, taux: venteProduit.tauxTVA ?? 5.5 })
    const { montantHT, montantTVA } = calculTVA(montantTTC, tauxTVA)
    // Vente présumée payée sans statut explicite (décision du 2026-10-30).
    const paye = suivi.paye ?? venteProduit.paye ?? true
    const modeReglement = venteProduit.modeReglement !== undefined ? venteProduit.modeReglement : suivi.modeReglement ?? null
    await db.venteManuelle.deleteMany({
      where: { userId, sourceType: 'vente_produit', sourceId: venteProduit.id, auto: true },
    })

    return db.venteManuelle.create({
      data: {
        userId,
        date,
        categorie,
        description: venteProduit.description || `Vente ${venteProduit.type}`,
        quantite: venteProduit.quantite || null,
        unite: venteProduit.unite || null,
        prixUnitaire: venteProduit.prixUnitaire || null,
        tauxTVA,
        montantHT,
        montantTVA,
        montant: montantTTC,
        clientNom: venteProduit.client || null,
        module: 'elevage',
        sourceType: 'vente_produit',
        sourceId: venteProduit.id,
        auto: true,
        ...suivi,
        modeReglement,
        ...accorderCredit({ paye }, { paye, modeReglement }),
      },
    })
  })
}

/**
 * Après un changement dans l'historique du régime de TVA : remet la recette
 * enregistrée de chaque paie de lait au régime en vigueur à SA date. Sans cela,
 * une paie saisie au réel (500 € + 27,50 €) puis couverte par une franchise
 * antidatée sortirait à 527,50 € de produit au FEC. Seules les paies dont le
 * taux enregistré ne correspond plus sont régénérées ; leur pointage est gardé.
 */
export async function realignerMiroirsPaiesLait(tx: Prisma.TransactionClient, userId: string): Promise<number> {
  // Verrou de la saisie d'une paie, pris AVANT de la relire : une paie corrigée
  // en parallèle gardait sinon son ancien montant en recette et au FEC (revue du 2026-12-19).
  await verrouillerReglements(tx, userId)
  const [paies, miroirs, historique, exploitation] = await Promise.all([
    tx.paieLait.findMany({ where: { userId }, select: { annee: true, mois: true, montantHT: true, litres: true, laiterie: true } }),
    tx.venteManuelle.findMany({ where: { userId, auto: true, sourceType: 'paie_lait' }, select: { sourceId: true, date: true, tauxTVA: true } }),
    chargerHistoriqueRegimeTva(tx, userId),
    tx.exploitation.findUnique({ where: { userId }, select: { regimeTva: true } }),
  ])
  const miroir = new Map(miroirs.map((m) => [m.sourceId, m]))
  let regenerees = 0
  for (const p of paies) {
    const m = miroir.get(p.annee * 100 + p.mois)
    if (!m) continue
    const attendu = collecteTvaAu(historique, m.date, exploitation?.regimeTva) ? 5.5 : 0
    if ((m.tauxTVA ?? 0) === attendu) continue
    try {
      await upsertVenteFromPaieLait(tx, userId, { annee: p.annee, mois: p.mois, montantHT: Number(p.montantHT), litres: p.litres == null ? null : Number(p.litres), laiterie: p.laiterie, date: m.date })
    } catch (e) {
      // Le refus s'affiche sur l'écran du régime de TVA : dire quelle paie bloque.
      if (e instanceof ErreurReglement) throw new ErreurReglement(`Paie du lait ${String(p.mois).padStart(2, '0')}/${p.annee} : ${e.message}`, e.status)
      throw e
    }
    regenerees++
  }
  return regenerees
}

/**
 * Cree une VenteManuelle quand une PaieLait (chèque de la laiterie) est saisie.
 *
 * Le chèque de lait est le revenu n°1 d'un éleveur laitier livreur : sans cette
 * écriture, la paie n'apparaissait NI dans le CA (getKpiCompta = Σ VenteManuelle
 * + factures) NI dans les recettes, alors que tous ses coûts (alim, soins,
 * achat) y figuraient → marge affichée massivement négative (review caprin
 * 2026-07-21).
 *
 * sourceId synthétique = annee*100 + mois : PaieLait.id est un cuid alors que
 * VenteManuelle.sourceId est un Int, et la paie est unique par (user, annee,
 * mois) → l'upsert mensuel reste idempotent (deleteMany + create).
 *
 * TVA : la paie est saisie HT (montantHT). On applique 5,5 % comme pour toute
 * vente de lait/produit laitier (VenteProduit type 'lait') pour rester cohérent
 * avec le reste de la compta élevage.
 *
 * S'appelle dans la transaction qui écrit la PaieLait : une paie validée ne
 * reste jamais sans sa recette comptable.
 */
export async function upsertVenteFromPaieLait(
  tx: Prisma.TransactionClient,
  userId: string,
  paie: {
    annee: number
    mois: number
    montantHT: number
    litres?: number | null
    laiterie?: string | null
    date?: Date | string | null
  }
) {
  const sourceId = paie.annee * 100 + paie.mois
  const montantHT = Number(paie.montantHT)
  if (!Number.isFinite(montantHT) || montantHT === 0) {
    // Paie à 0 : pas de revenu, on purge une éventuelle écriture précédente
    // (mois ré-enregistré à 0). Scopé userId : le sourceId synthétique est
    // partagé entre tenants. Une paie NÉGATIVE (pénalités au-delà du prix du
    // lait) garde son écriture : elle baisse les ventes de lait, comme dans
    // Économie du lait ; sans elle, les deux écrans différaient (revue du 2026-12-19).
    await deleteAutoEntry('paie_lait', sourceId, 'vente', userId, tx)
    return null
  }

  // La paie est saisie HORS TAXE (les autres ventes le sont TTC) : la TVA de
  // 5,5 % ne s'y ajoute que si l'exploitation en collecte. En franchise, au
  // remboursement forfaitaire ou non assujettie, la laiterie verse le hors
  // taxe ; majorer créait 5,5 % de chiffre d'affaires fictif (9 495 € pour
  // 9 000 €), repris tel quel par le KPI et le FEC.
  // Régime en vigueur à la date de la paie, pas celui d'aujourd'hui : corriger
  // une paie de janvier après un changement de régime ne la requalifie pas.
  const dateVente = paie.date ? new Date(paie.date) : datePaieLait(paie.annee, paie.mois)
  const exploitation = await tx.exploitation.findUnique({ where: { userId }, select: { regimeTva: true } })
  const taux = collecteTvaAu(await chargerHistoriqueRegimeTva(tx, userId), dateVente, exploitation?.regimeTva) ? 5.5 : 0
  const { montantTVA, montantTTC } = montantsPaieTtc(montantHT, taux)
  const litres = paie.litres != null ? Number(paie.litres) : null
  const moisLabel = `${String(paie.mois).padStart(2, '0')}/${paie.annee}`

  // Scopé userId : sourceId (annee*100+mois) est commun à tous les tenants.
  // La paie ne porte pas de statut de paiement : le pointage saisi dans
  // Transactions (virement pas encore reçu) est conservé à la régénération,
  // comme pour l'abattage. Sans cela, corriger une pénalité repassait la paie
  // « payée » (411 → 512 au FEC, sortie des impayés).
  const suivi = await suiviDuMiroirVente(tx, { sourceType: 'paie_lait', sourceId, auto: true, userId }, montantTTC, true)
  await tx.venteManuelle.deleteMany({
    where: { sourceType: 'paie_lait', sourceId, auto: true, userId },
  })

  return tx.venteManuelle.create({
    data: {
        userId,
        date: dateVente,
        categorie: 'lait',
        description:
          `Paie du lait ${moisLabel}` +
          (paie.laiterie ? ` — ${paie.laiterie}` : '') +
          (litres != null ? ` (${formatNombre(litres, 2)} L)` : ''),
        quantite: litres,
        unite: litres != null ? 'L' : null,
        prixUnitaire: null,
        tauxTVA: taux,
        montantHT,
        montantTVA,
        montant: montantTTC,
        clientNom: paie.laiterie || null,
        module: 'elevage',
        paye: true,
        tvaInferee: true,
        sourceType: 'paie_lait',
        sourceId,
        auto: true,
        ...suivi,
    },
  })
}

/**
 * Cree une VenteManuelle quand un Abattage a une vente (destination = "vente")
 *
 * Une nouvelle vente d'abattage est présumée payée, comme avant le 2026-10-28
 * (décision du 2026-10-30). La source ne porte pas de pointage : celui du
 * miroir existant est conservé à chaque régénération, un impayé saisi ne
 * redevient jamais payé.
 */
export async function createVenteFromAbattage(
  userId: string,
  abattage: {
    id: number
    prixVente?: number | null
    date?: Date | string | null
    destination: string
    quantite?: number
    poidsCarcasse?: number | null
    animal?: { nom?: string | null } | null
    lot?: { nom?: string | null } | null
    tauxTVA?: number | null
    factureId?: number | null
  },
  tx?: AutoComptaTx,
) {
  // Vente facturée ⇒ comptée via la Facture, pas d'écriture auto (cf. kpi/compta.ts).
  if (abattage.factureId) {
    return inAutoComptaTransaction(tx, async (db) => {
      await rattacherReglementsFacture(db, userId, 'vente', 'abattage', abattage.id, abattage.factureId!)
      await deleteAutoEntry('abattage', abattage.id, 'vente', userId, db)
      return null
    })
  }

  // Uniquement si destination = vente et qu'il y a un prix
  if (abattage.destination !== 'vente' || !abattage.prixVente || abattage.prixVente <= 0) {
    // Nettoyer toute ecriture auto residuelle
    await deleteAutoEntry('abattage', abattage.id, 'vente', userId, tx)
    return null
  }

  const montantTTC = arrondiEuros(abattage.prixVente)
  const date = abattage.date ? new Date(abattage.date) : new Date()

  const animalInfo = abattage.animal?.nom || abattage.lot?.nom || 'Abattage'

  return inAutoComptaTransaction(tx, async (db) => {
    const suivi = await suiviDuMiroirVente(db, { userId, sourceType: 'abattage', sourceId: abattage.id, auto: true }, montantTTC, true)
    const tauxTVA = await tauxTvaVente(db, userId, { date, taux: abattage.tauxTVA ?? 5.5 })
    const { montantHT, montantTVA } = calculTVA(montantTTC, tauxTVA)
    await db.venteManuelle.deleteMany({
      where: { userId, sourceType: 'abattage', sourceId: abattage.id, auto: true },
    })

    return db.venteManuelle.create({
      data: {
        userId,
        date,
        categorie: 'viande',
        description: `Vente abattage - ${animalInfo}${abattage.poidsCarcasse ? ` (${formatNombre(abattage.poidsCarcasse, 3)} kg carcasse)` : ''}`,
        quantite: abattage.poidsCarcasse || abattage.quantite || null,
        unite: abattage.poidsCarcasse ? 'kg' : 'animal',
        tauxTVA,
        montantHT,
        montantTVA,
        montant: montantTTC,
        module: 'elevage',
        paye: true,
        sourceType: 'abattage',
        sourceId: abattage.id,
        auto: true,
        ...suivi,
      },
    })
  })
}

/**
 * Cree une VenteManuelle quand une ProductionBois est marquee "vendu"
 */
export async function createVenteFromProductionBois(
  userId: string,
  productionBois: {
    id: number
    type: string
    volumeM3?: number | null
    poidsKg?: number | null
    prixVente?: number | null
    clientNom?: string | null
    clientId?: number | null
    dateVente?: Date | string | null
    arbre?: { nom?: string; espece?: string | null } | null
    /** Bois d'un rang suivi en lot : c'est lui qui nomme la vente. */
    lotArbres?: { nom: string } | null
    factureId?: number | null
  },
  tx?: AutoComptaTx,
) {
  // Vente facturée ⇒ comptée via la Facture, pas d'écriture auto (cf. kpi/compta.ts).
  if (productionBois.factureId) {
    return inAutoComptaTransaction(tx, async (db) => {
      await rattacherReglementsFacture(db, userId, 'vente', 'production_bois', productionBois.id, productionBois.factureId!)
      await deleteAutoEntry('production_bois', productionBois.id, 'vente', userId, db)
      return null
    })
  }

  const montantTTC = arrondiEuros(productionBois.prixVente || 0)
  if (montantTTC <= 0) { await deleteAutoEntry('production_bois', productionBois.id, 'vente', userId, tx); return null }

  const date = productionBois.dateVente ? new Date(productionBois.dateVente) : new Date()

  // QA cmvnp0dm9 — même libellé que l'écran et la facture (« Élagage »).
  const { description } = libellesVenteBois({
    type: productionBois.type,
    volumeM3: productionBois.volumeM3,
    poidsKg: productionBois.poidsKg,
    arbreNom: (productionBois.lotArbres ?? productionBois.arbre)?.nom,
  })

  return inAutoComptaTransaction(tx, async (tx) => {
    // Scopé au compte, comme la lecture du suivi (revue du 2026-10-20).
    const miroir = { userId, sourceType: 'production_bois', sourceId: productionBois.id, auto: true }
    const ancien = await tx.venteManuelle.findFirst({ where: miroir, select: { paye: true } })
    const suivi = await suiviDuMiroirVente(tx, miroir, montantTTC)
    const clientExonere = await clientExonereDeLaVente(tx, userId, 'production_bois', productionBois.id, productionBois.clientId)
    const tauxTVA = await tauxTvaVente(tx, userId, { date, taux: TAUX_TVA_BOIS_PAR_DEFAUT, clientExonere })
    const { montantHT, montantTVA } = calculTVA(montantTTC, tauxTVA)
    await tx.venteManuelle.deleteMany({ where: miroir })

    return tx.venteManuelle.create({
      data: {
        userId,
        date,
        categorie: 'bois',
        description,
        quantite: productionBois.volumeM3 || productionBois.poidsKg || null,
        unite: productionBois.volumeM3 ? 'm³' : (productionBois.poidsKg ? 'kg' : null),
        tauxTVA,
        montantHT,
        montantTVA,
        montant: montantTTC,
        clientExonere,
        clientId: productionBois.clientId || null,
        clientNom: productionBois.clientNom || null,
        module: 'verger',
        paye: ancien?.paye ?? false,
        sourceType: 'production_bois',
        sourceId: productionBois.id,
        auto: true,
        ...suivi,
      },
    })
  })
}

// ============================================================
// DEPENSES AUTOMATIQUES
// ============================================================

/**
 * Audit compta 2026-06 (lot 5) — Dépenses SSOT unifiée : le KPI, la TVA
 * déductible et le FEC somment toutes les DepenseManuelle (auto incluses).
 * Chaque source de coût métier doit donc produire son écriture auto, comme
 * les ventes. Les écrans qui agrègent les sources brutes (liste Dépenses,
 * stats, coûts de production) excluent les écritures auto correspondantes.
 */

/**
 * Achat d'un arbre : même date et montant que la fiche. Présumé réglé comme les
 * achats d'animaux et de lots (décision du 2026-10-30) : hors de la garde des
 * paiements déclarés. Une régénération garde le taux, la catégorie et le
 * pointage du miroir existant (la reprise de mai l'avait classé à 5,5 % en
 * « achats ») ; seuls montant, HT et TVA suivent la fiche.
 */
export async function createDepenseFromAchatArbre(userId: string, arbre: {
  id: number; nom: string; prixAchat: number | null; fournisseur: string | null;
  dateAchat: Date | null; datePlantation: Date | null; createdAt: Date
}, tx?: AutoComptaTx) {
  const montant = arrondiEuros(arbre.prixAchat ?? 0)
  if (!Number.isFinite(montant) || montant < 0) throw new ErreurReglement('Le prix d’achat doit être positif ou nul.', 400)
  return inAutoComptaTransaction(tx, async db => {
    const where = { userId, sourceType: 'achat_arbre', sourceId: arbre.id, auto: true as const }
    const suivi = await suiviDuMiroirDepense(db, where, montant)
    const existant = await db.depenseManuelle.findFirst({ where, select: { tauxTVA: true, categorie: true } })
    await db.depenseManuelle.deleteMany({ where })
    if (montant === 0) return null
    const tauxTVA = typeof existant?.tauxTVA === 'number' && Number.isFinite(existant.tauxTVA) ? existant.tauxTVA : 10
    const tva = calculTVA(montant, tauxTVA)
    return db.depenseManuelle.create({ data: {
      ...where, date: arbre.dateAchat ?? arbre.datePlantation ?? arbre.createdAt,
      categorie: existant?.categorie || 'plants', description: `Achat ${arbre.nom}`,
      fournisseurNom: arbre.fournisseur, montant, montantHT: tva.montantHT, montantTVA: tva.montantTVA,
      tauxTVA, tvaInferee: true, journal: 'AC', module: 'verger', comptable: true, paye: true, ...suivi,
    } })
  })
}

/**
 * Cree une DepenseManuelle quand une OperationArbre a un coût. Un traitement est
 * un achat présumé à 20 %. Le reste (taille, greffe…) est du travail : sans
 * facture, aucune TVA ne se déduit, comme pour le travail d'une intervention.
 * Présumée réglée comme les soins et les interventions (2026-10-30).
 */
export async function createDepenseFromOperationArbre(
  userId: string,
  operation: {
    id: number
    type: string
    description?: string | null
    cout?: number | null
    date?: Date | string | null
    fait?: boolean | null
  },
  tx?: AutoComptaTx,
) {
  // Une opération planifiée (fait=false) n'est pas une dépense réelle.
  const montantTTC = arrondiEuros(operation.fait === false ? 0 : operation.cout || 0)
  return inAutoComptaTransaction(tx, async (tx) => {
    const suivi = await suiviDuMiroirDepense(tx, { userId, sourceType: 'operation_arbre', sourceId: operation.id, auto: true }, montantTTC)
    await tx.depenseManuelle.deleteMany({
      where: { userId, sourceType: 'operation_arbre', sourceId: operation.id, auto: true },
    })
    if (montantTTC <= 0) return null
    const achat = operation.type === 'traitement'
    const tauxTVA = achat ? 20 : 0
    const { montantHT, montantTVA } = calculTVA(montantTTC, tauxTVA)
    return tx.depenseManuelle.create({
      data: {
        userId,
        date: operation.date ? new Date(operation.date) : new Date(),
        categorie: achat ? 'intrants' : 'main_oeuvre',
        description: operation.description || `Opération verger - ${operation.type}`,
        tauxTVA,
        montantHT,
        montantTVA,
        montant: montantTTC,
        journal: 'AC',
        module: 'verger',
        paye: true,
        tvaInferee: achat, // aucun taux saisi sur une opération (FB-OPPCS1)
        sourceType: 'operation_arbre',
        sourceId: operation.id,
        auto: true,
        ...suivi,
      },
    })
  })
}

/**
 * Cree une DepenseManuelle quand une CampagnePlantation a un coût réel.
 * TVA 10 % (végétaux vivants). Présumée réglée comme les achats d'arbres
 * (2026-10-30).
 */
export async function createDepenseFromCampagnePlantation(
  userId: string,
  campagne: {
    id: number
    nom?: string | null
    coutReel?: number | null
    datePlantationReelle?: Date | string | null
    datePlantationPrevue?: Date | string | null
    createdAt?: Date | string | null
  },
  tx?: AutoComptaTx,
) {
  const montantTTC = arrondiEuros(campagne.coutReel || 0)
  return inAutoComptaTransaction(tx, async (tx) => {
    const suivi = await suiviDuMiroirDepense(tx, { userId, sourceType: 'campagne_plantation', sourceId: campagne.id, auto: true }, montantTTC)
    await tx.depenseManuelle.deleteMany({
      where: { userId, sourceType: 'campagne_plantation', sourceId: campagne.id, auto: true },
    })
    if (montantTTC <= 0) return null
    const { montantHT, montantTVA } = calculTVA(montantTTC, 10)
    // Sans date de plantation, la date de création de la campagne, comme la
    // liste Transactions : la date du jour déplaçait la dépense à chaque sauvegarde.
    const creation = campagne.datePlantationReelle || campagne.datePlantationPrevue ? null
      : campagne.createdAt ?? (await tx.campagnePlantation.findFirst({ where: { id: campagne.id, userId }, select: { createdAt: true } }))?.createdAt
    return tx.depenseManuelle.create({
      data: {
        userId,
        date: campagne.datePlantationReelle
          ? new Date(campagne.datePlantationReelle)
          : campagne.datePlantationPrevue
            ? new Date(campagne.datePlantationPrevue)
            : creation ? new Date(creation) : new Date(),
        categorie: 'plants',
        description: `Campagne de plantation - ${campagne.nom || `#${campagne.id}`}`,
        tauxTVA: 10,
        montantHT,
        montantTVA,
        montant: montantTTC,
        journal: 'AC',
        module: 'verger',
        paye: true,
        tvaInferee: true, // aucun taux saisi sur une campagne (FB-OPPCS1)
        sourceType: 'campagne_plantation',
        sourceId: campagne.id,
        auto: true,
        ...suivi,
      },
    })
  })
}

/**
 * Cree une DepenseManuelle quand une ConsommationAliment est enregistrée.
 * Valorisation : prix de la ferme, sinon celui du catalogue (`prixDuJourAliment`).
 * Une consommation corrigée garde le prix du jour où elle a été notée tant que
 * l'aliment ne change pas : une faute de frappe dans la note revalorisait le mois.
 * TVA 10 % (aliments pour animaux), aligné sur l'inférence historique de tva.ts.
 */
export async function createDepenseFromConsommationAliment(
  userId: string,
  consommation: {
    id: number
    alimentId: string
    quantite: number
    date?: Date | string | null
  },
  tx?: AutoComptaTx,
  avant?: { alimentId: string; quantite: number; prixUnitaire?: number | null },
) {
  return inAutoComptaTransaction(tx, async (db) => {
    const aliment = await db.aliment.findUnique({
      where: { id: consommation.alimentId },
      select: {
        nom: true,
        prix: true,
        userStocks: { where: { userId }, select: { prix: true, coutUnitaire: true }, take: 1 },
      },
    })
    const figee = avant && avant.alimentId === consommation.alimentId && avant.quantite > 0
      ? await db.depenseManuelle.findFirst({
          where: { userId, sourceType: 'consommation_aliment', sourceId: consommation.id, auto: true, montant: { gt: 0 } },
          select: { montant: true },
        })
      : null
    // Le prix gardé avec la note fait foi. Une note plus ancienne n'a que son montant,
    // arrondi au centime : 0,12 kg à 0,46 €/kg, corrigé en 1,08 kg, passait à 0,50 €/kg.
    const prixDuJour = prixDuJourAliment(aliment)
    const prixGarde = avant && avant.alimentId === consommation.alimentId ? avant.prixUnitaire : null
    const prix = prixGarde ?? (figee ? prixUnitaireDuMontant(avant!.quantite, figee.montant, prixDuJour) : prixDuJour)
    const montantTTC = figee && avant!.quantite === consommation.quantite ? figee.montant : arrondiEuros(consommation.quantite * prix)
    // Sans prix connu, la note suivra le prix que la ferme renseignera.
    await db.consommationAliment.updateMany({ where: { id: consommation.id, userId }, data: { prixUnitaire: prix > 0 ? prix : null } })

    const suivi = await suiviDuMiroirDepense(db, { userId, sourceType: 'consommation_aliment', sourceId: consommation.id, auto: true }, montantTTC)
    await db.depenseManuelle.deleteMany({
      where: { userId, sourceType: 'consommation_aliment', sourceId: consommation.id, auto: true },
    })
    if (montantTTC <= 0) return null
    const { montantHT, montantTVA } = calculTVA(montantTTC, 10)
    return db.depenseManuelle.create({
      data: {
        userId,
        date: consommation.date ? new Date(consommation.date) : new Date(),
        categorie: 'alimentation',
        description: `Consommation aliment - ${aliment?.nom || consommation.alimentId} (${formatNombre(consommation.quantite, 3)} kg)`,
        tauxTVA: 10,
        montantHT,
        montantTVA,
        montant: montantTTC,
        journal: 'AC',
        module: 'elevage',
        paye: true,
        comptable: false,
        tvaInferee: true,
        sourceType: 'consommation_aliment',
        sourceId: consommation.id,
        auto: true,
        ...suivi,
      },
    })
  })
}

/**
 * Cree une DepenseManuelle quand un SoinAnimal a un coût (véto, produits).
 * TVA 20 % (prestations/produits vétérinaires).
 */
export async function createDepenseFromSoinAnimal(
  userId: string,
  soin: {
    id: number
    type: string
    cout?: number | null
    date?: Date | string | null
    fait?: boolean | null
  },
  tx?: AutoComptaTx,
) {
  // Un soin planifié (fait=false) n'est pas une dépense réelle.
  const montantTTC = arrondiEuros(soin.fait === false ? 0 : soin.cout || 0)
  return inAutoComptaTransaction(tx, async (db) => {
    const suivi = await suiviDuMiroirDepense(db, { userId, sourceType: 'soin_animal', sourceId: soin.id, auto: true }, montantTTC)
    await db.depenseManuelle.deleteMany({
      where: { userId, sourceType: 'soin_animal', sourceId: soin.id, auto: true },
    })
    if (montantTTC <= 0) return null
    const { montantHT, montantTVA } = calculTVA(montantTTC, 20)
    return db.depenseManuelle.create({
      data: {
        userId,
        date: soin.date ? new Date(soin.date) : new Date(),
        categorie: 'veterinaire',
        description: `Soin animal - ${soin.type}`,
        tauxTVA: 20,
        montantHT,
        montantTVA,
        montant: montantTTC,
        journal: 'AC',
        module: 'elevage',
        paye: true,
        comptable: false,
        tvaInferee: true,
        sourceType: 'soin_animal',
        sourceId: soin.id,
        auto: true,
        ...suivi,
      },
    })
  })
}

/**
 * Cree une DepenseManuelle quand un Animal individuel est acheté (prixAchat).
 * sourceType distinct de 'achat_animal' (réservé aux lots, ids différents).
 * TVA 5,5 % — aligné sur createDepenseFromLotAnimaux.
 */
export async function createDepenseFromAchatAnimal(
  userId: string,
  animal: {
    id: number
    nom?: string | null
    identifiant?: string | null
    prixAchat?: number | null
    dateArrivee?: Date | string | null
    prixAchatInclusDansLot?: boolean | null
  },
  tx?: AutoComptaTx,
) {
  const montantTTC = arrondiEuros(animal.prixAchatInclusDansLot ? 0 : animal.prixAchat || 0)
  return inAutoComptaTransaction(tx, async (db) => {
    const suivi = await suiviDuMiroirDepense(db, { userId, sourceType: 'achat_animal_individuel', sourceId: animal.id, auto: true }, montantTTC)
    const dateSansSource = await dateMiroirDepenseSansSource(db, { userId, sourceType: 'achat_animal_individuel', sourceId: animal.id, auto: true })
    await db.depenseManuelle.deleteMany({
      where: { userId, sourceType: 'achat_animal_individuel', sourceId: animal.id, auto: true },
    })
    if (montantTTC <= 0) return null
    const { montantHT, montantTVA } = calculTVA(montantTTC, 5.5)
    return db.depenseManuelle.create({
      data: {
        userId,
        date: animal.dateArrivee ? new Date(animal.dateArrivee) : dateSansSource,
        categorie: 'achats',
        description: `Achat animal - ${animal.nom || animal.identifiant || `#${animal.id}`}`,
        tauxTVA: 5.5,
        montantHT,
        montantTVA,
        montant: montantTTC,
        journal: 'AC',
        module: 'elevage',
        paye: true,
        comptable: true,
        tvaInferee: true,
        sourceType: 'achat_animal_individuel',
        sourceId: animal.id,
        auto: true,
        ...suivi,
      },
    })
  })
}

type ReservationComptaInput = {
  id: string
  statut: string
  acompte?: number | null
  montant?: number | null
  dateReservation?: Date | string | null
  dateLivraison?: Date | string | null
  acquereurNom?: string | null
}

/**
 * Une réservation porte au plus deux recettes : son acompte encaissé puis, à la
 * livraison, le solde du prix. Annulée, elle ne touche plus à celles qu'elle a :
 * `annulerRecettesReservation` les compense à la date du jour (FB-IPJG9E).
 */
export async function upsertVenteFromReservationElevage(
  tx: AutoComptaTx,
  userId: string,
  reservation: ReservationComptaInput,
) {
  if (reservation.statut === 'annulee') return null
  // Au centime, y compris pour une réservation d'avant : le solde est ce qui reste, sans second arrondi.
  const acompte = arrondiEuros(Number(reservation.acompte || 0))
  const total = arrondiEuros(Number(reservation.montant || 0))
  const livree = reservation.statut === 'livree'
  const taux = 5.5
  const encaisse = livree && total > 0 ? Math.min(acompte, total) : acompte
  const solde = livree && total > 0 ? Math.max(arrondiEuros(total - encaisse), 0) : 0
  const refs = [`${reservation.id}:acompte`, `${reservation.id}:solde`]
  const suiviParRef = new Map<string, SuiviVente>()
  for (const sourceRef of refs) {
    const estSolde = sourceRef.endsWith(':solde')
    // Le solde naît impayé puis s'encaisse dans la comptabilité : son
    // pointage est conservé. Recréé « impayé » à chaque modification de la
    // réservation, un solde déjà encaissé revenait dans les impayés. Son
    // montant suit ses versements : jamais ramené sous ce qui est payé (FB-4CN36I).
    const suivi = await suiviDuMiroirVente(
      tx,
      { userId, sourceType: 'reservation_elevage', sourceRef, auto: true },
      estSolde ? solde : undefined,
      estSolde,
    )
    // Un acompte est reçu : « À crédit », permis autrefois, ne se recopie pas.
    if (!estSolde && suivi.modeReglement === 'À crédit') suivi.modeReglement = undefined
    suiviParRef.set(sourceRef, suivi)
  }
  // Solde d'une réservation livrée sans date de remise : la date du miroir
  // existant est gardée (cf. `dateMiroirDepenseSansSource`), sinon chaque
  // correction de note le redatait au jour même, d'un exercice à l'autre.
  const ancienSolde = await tx.venteManuelle.findFirst({
    where: { userId, sourceType: 'reservation_elevage', sourceRef: `${reservation.id}:solde`, auto: true },
    select: { date: true },
  })
  const rows: Array<{
    sourceRef: string
    montant: number
    date: Date
    description: string
    paye: boolean
  }> = []
  if (encaisse > 0) {
    rows.push({
      sourceRef: `${reservation.id}:acompte`,
      montant: encaisse,
      date: new Date(reservation.dateReservation || new Date()),
      description: `Acompte réservation animal${reservation.acquereurNom ? ` — ${reservation.acquereurNom}` : ''}`,
      paye: true,
    })
  }
  if (solde > 0) {
    rows.push({
      sourceRef: `${reservation.id}:solde`,
      montant: solde,
      date: reservation.dateLivraison ? new Date(reservation.dateLivraison) : ancienSolde?.date ?? new Date(),
      description: `Solde cession animal${reservation.acquereurNom ? ` — ${reservation.acquereurNom}` : ''}`,
      paye: false,
    })
  }
  // Une recette d'une année passée ne se retire, ne se réduit ni ne change
  // d'année en corrigeant la réservation : vider le prix d'une livraison de
  // décembre faisait disparaître sa créance des comptes de l'an dernier.
  const cetteAnnee = new Date().getFullYear()
  const passees = await tx.venteManuelle.findMany({
    where: { userId, sourceType: 'reservation_elevage', sourceRef: { in: refs }, auto: true, montant: { gt: 0 }, date: { lt: new Date(cetteAnnee, 0, 1) } },
    select: { sourceRef: true, montant: true, date: true },
  })
  for (const ancienne of passees) {
    const nouvelle = rows.find((r) => r.sourceRef === ancienne.sourceRef)
    const annee = ancienne.date.getFullYear()
    if (nouvelle && arrondiEuros(nouvelle.montant) >= arrondiEuros(ancienne.montant) && nouvelle.date.getFullYear() === annee) continue
    throw new ErreurReglement(`Cette réservation est dans vos comptes de ${annee} : son prix, son acompte et sa date de remise n’y changent plus. Si la vente n’a pas eu lieu, annulez la réservation : l’annulation sera datée d’aujourd’hui.`)
  }
  await tx.venteManuelle.deleteMany({
    where: {
      userId,
      sourceType: 'reservation_elevage',
      sourceRef: { in: refs },
      auto: true,
    },
  })

  if (rows.length === 0) return null

  const created = []
  for (const row of rows) {
    const { montantHT, montantTVA } = calculTVA(row.montant, taux)
    created.push(await tx.venteManuelle.create({
      data: {
        userId,
        date: row.date,
        categorie: 'animal_vivant',
        description: row.description,
        tauxTVA: taux,
        montantHT,
        montantTVA,
        montant: row.montant,
        clientNom: reservation.acquereurNom || null,
        module: 'elevage',
        paye: row.paye,
        tvaInferee: true,
        sourceType: 'reservation_elevage',
        sourceRef: row.sourceRef,
        auto: true,
        ...suiviParRef.get(row.sourceRef),
      },
    }))
  }
  return created
}

/**
 * Cree une DepenseManuelle quand une Fertilisation est enregistrée.
 * Valorisation : `valeurFertilisation`, comme les autres lectures de cet apport.
 * TVA 20 % inférée (`tvaInferee`), jamais lue sur une facture. Valorisation
 * interne, comme une consommation d'aliment : ni rapports, ni FEC, ni TVA.
 */
export async function createDepenseFromFertilisation(
  userId: string,
  fertilisation: {
    id: number
    fertilisantId: string
    quantite: number
    date?: Date | string | null
  }
) {
  // NB : sur Fertilisant, l'id EST le nom (pas de champ nom, contrairement à Aliment)
  const fertilisant = await prisma.fertilisant.findUnique({
    where: { id: fertilisation.fertilisantId },
    select: selectPrixFertilisant(userId),
  })
  const montantTTC = arrondiEuros(valeurFertilisation({ quantite: fertilisation.quantite, fertilisant }) ?? 0)

  return prisma.$transaction(async (tx) => {
    const suivi = await suiviDuMiroirDepense(tx, { userId, sourceType: 'fertilisation', sourceId: fertilisation.id, auto: true }, montantTTC)
    await tx.depenseManuelle.deleteMany({
      where: { userId, sourceType: 'fertilisation', sourceId: fertilisation.id, auto: true },
    })
    if (montantTTC <= 0) return null
    const { montantHT, montantTVA } = calculTVA(montantTTC, 20)
    return tx.depenseManuelle.create({
      data: {
        userId,
        date: fertilisation.date ? new Date(fertilisation.date) : new Date(),
        categorie: 'intrants',
        description: `Fertilisation - ${fertilisation.fertilisantId} (${formatNombre(fertilisation.quantite, 3)} kg)`,
        tauxTVA: 20,
        montantHT,
        montantTVA,
        montant: montantTTC,
        journal: 'AC',
        module: 'potager',
        paye: true,
        // Valorisation interne d'un intrant déjà acheté, comme une consommation
        // d'aliment ou un soin : ni charge comptable ni TVA déductible. L'achat
        // de l'engrais est la dépense ; le compter ici le doublait (2026-11-25).
        comptable: false,
        tvaInferee: true,
        sourceType: 'fertilisation',
        sourceId: fertilisation.id,
        auto: true,
        ...suivi,
      },
    })
  })
}

/**
 * Dépenses d'une intervention : ses intrants (TVA présumée à 20 %) et son temps
 * de travail (aucune facture, donc aucune TVA), chacun son écriture, au même
 * `sourceId` (FB-XACPCX). Une intervention planifiée n'est pas une dépense.
 *
 * `avant` : l'intervention telle qu'elle était avant une modification. Elle dit
 * si l'écriture existante, d'avant cette séparation, porte aussi le travail.
 */
export async function createDepenseFromIntervention(
  userId: string,
  intervention: CoutsIntervention & {
    id: number
    type: string
    description?: string | null
    intrantNom?: string | null
    date?: Date | string | null
    arbreId?: number | null
    fait?: boolean | null
  },
  tx?: AutoComptaTx,
  avant?: CoutsIntervention,
) {
  let depenses = intervention.fait === false ? [] : depensesIntervention(intervention)

  return inAutoComptaTransaction(tx, async (tx) => {
    const miroir = (sourceType: DepenseIntervention['sourceType']) => ({ userId, sourceType, sourceId: intervention.id, auto: true as const })
    // Ligne unique d'une ancienne saisie : elle porte plus que les intrants.
    const seule = avant && (avant.coutMainOeuvre || !avant.intrantCout) && !await tx.depenseManuelle.findFirst({ where: miroir('intervention_travail'), select: { id: true } })
      ? await tx.depenseManuelle.findFirst({ where: miroir('intervention'), select: { categorie: true, tauxTVA: true } })
      : null
    // Son suivi passe aux deux écritures. Payée en détail au journal, elle reste
    // unique : ses versements couvrent aussi le travail.
    const suiviSeule = seule ? await suiviDuMiroirDepense(tx, miroir('intervention')) : {}
    if (seule && depenses.length && await suiviReglementActif(tx, userId, cleSourceReglement('depense', 'intervention', intervention.id))) {
      depenses = [{ sourceType: 'intervention', categorie: seule.categorie, tauxTVA: seule.tauxTVA, montant: arrondiEuros(intervention.coutTotal ?? 0) }]
    }

    const creees = []
    for (const sourceType of SOURCES_DEPENSE_INTERVENTION) {
      const depense = depenses.find((d) => d.sourceType === sourceType)
      if (!depense) {
        await deleteAutoEntry(sourceType, intervention.id, 'depense', userId, tx)
        continue
      }
      const suivi = { ...suiviSeule, ...await suiviDuMiroirDepense(tx, miroir(sourceType), depense.montant) }
      await tx.depenseManuelle.deleteMany({ where: miroir(sourceType) })
      const montantHT = arrondiEuros(depense.montant / (1 + depense.tauxTVA / 100))
      creees.push(await tx.depenseManuelle.create({
        data: {
          ...depense,
          userId,
          date: intervention.date ? new Date(intervention.date) : new Date(),
          description: libelleDepenseIntervention(intervention, sourceType),
          montantHT,
          montantTVA: arrondiEuros(depense.montant - montantHT),
          module: intervention.arbreId ? 'verger' : 'potager',
          paye: true,
          sourceId: intervention.id,
          auto: true,
          // Aucune facture pour le travail : son taux nul n'est pas une supposition.
          tvaInferee: sourceType === 'intervention',
          ...suivi,
        },
      }))
    }
    return creees
  })
}
