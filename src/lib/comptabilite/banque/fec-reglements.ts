import { estFamilleVirement, FAMILLES_VIREMENT } from './familles-virement'
import prisma from '@/lib/prisma'
import type { CompteBancaire, Prisma } from '@prisma/client'
import {
  auxiliaireClient,
  type FecInputReglement,
  type FecInputMouvementInterne,
} from '../fec'
import { enCentimes, entierCentimes, ErreurReglement } from '../monnaie'
import { cleFacture } from '../cle-reglement'
import { monnaieFacture } from '../devise-reglement'
import { reglementDepuisModePaiement } from '@/lib/validations/reglement'
import { deviseDuTerritoire } from '@/lib/territoires'
export function tresorerieCompte(c: Pick<CompteBancaire, 'connexionStripeId' | 'nom'>) {
  return {
    num: c.connexionStripeId ? '511500' : '512000',
    lib: c.connexionStripeId ? 'Encaissements Stripe · ' + c.nom : 'Banque · ' + c.nom,
  }
}
export function verifierDeviseFec(devise: string, attendue: string) {
  if (devise !== attendue)
    throw new ErreurReglement(
      `Le FEC en ${attendue} contient des mouvements en ${devise} qui nécessitent une conversion. Consultez ces mouvements dans Comptabilité → Banque ; aucun taux de change implicite n’est appliqué.`,
    )
}
/**
 * Comptes Stripe dont les encaissements passent eux-mêmes par 511500.
 *
 * Revue du 2026-10-29 : une ferme qui pointe ses ventes « payé / CB » les porte
 * directement en 512 (`contrepartieReglement`). Ses versements Stripe vidaient
 * alors 511500 sans l'avoir rempli (solde négatif) et, une fois rapprochés du
 * relevé, débitaient 512 une seconde fois. Règle retenue, la plus prudente sans
 * lien fournisseur entre un versement et ses encaissements : les versements et
 * virements d'un compte Stripe n'entrent au FEC que si, à la clôture, chacun de
 * ses mouvements commerciaux comptabilisés (hors versements, virements et
 * exclusions) depuis l'origine est entièrement rapproché par des règlements
 * actifs, et qu'il y en a au moins un. Sinon le compte reste hors FEC, comme
 * avant toute connexion : 512 porte déjà les ventes pointées payées. Un
 * mouvement ancien jamais rapproché s'exclut depuis Banque avec son motif.
 */
async function comptesStripeRapproches(userId: string, compteIds: string[], fin: Date, db: DbFecReglements) {
  if (!compteIds.length) return new Set<string>()
  const operations = await db.operationBancaire.findMany({
    where: {
      userId,
      compteId: { in: compteIds },
      statut: 'comptabilisee',
      date: { lte: fin },
      famille: { notIn: [...FAMILLES_VIREMENT] },
      virementsSortants: { none: {} },
      virementsEntrants: { none: {} },
    },
    select: {
      compteId: true,
      brutCentimes: true,
      reglements: {
        where: {
          userId,
          partieBancaire: 'principal',
          date: { lte: fin },
          OR: [{ annuleLe: null }, { annuleLe: { gt: fin } }],
        },
        select: { montantCentimes: true },
      },
    },
  })
  const encaisses = new Set<string>(),
    incomplets = new Set<string>()
  for (const o of operations) {
    const brut = Math.abs(entierCentimes(o.brutCentimes))
    const alloue = o.reglements.reduce((n, r) => n + Math.abs(entierCentimes(r.montantCentimes)), 0)
    if (alloue < brut) incomplets.add(o.compteId)
    else if (brut > 0) encaisses.add(o.compteId)
  }
  return new Set([...encaisses].filter((id) => !incomplets.has(id)))
}
/**
 * Client de lecture : `prisma` par défaut, ou la transaction `RepeatableRead`
 * de l'export FEC, qui lit dans le même instantané les faits de réception de
 * caisse dont dépend l'absorption de certains règlements.
 */
export type DbFecReglements = Pick<Prisma.TransactionClient, 'exploitation' | 'reglement' | 'cibleReglement' | 'facture' | 'recolte' | 'operationBancaire' | 'virementBancaire'>

/**
 * Encaissements déclarés des factures nées d'une vente (récolte, fruits, bois,
 * vente d'élevage, abattage) et payées sans règlement détaillé.
 *
 * Revue du 2026-12-19 : une vente pointée « payée en espèces »
 * débitait la caisse au FEC ; facturée ensuite, elle ne laissait que la créance
 * de la facture, et les 12 € encaissés disparaissaient. La facture porte le
 * même pointage (statut, mode, date) : le FEC le lit comme il lisait celui de la
 * vente (`contrepartieReglement`), sans écrire de versement en base.
 *
 * - Dès qu'un règlement est détaillé, sa cible existe et il prend seul le relais.
 * - Mode inconnu ou à crédit : la créance reste au 411, comme avant la facture.
 * - Montant net des avoirs émis à la clôture, comme les créances
 *   (`chargerEncoursCompta`).
 * - L'origine reste écrite sur la facture : une vente effacée ou remise en
 *   stock ne retire pas l'encaissement d'un exercice déjà exporté.
 * - Une facture saisie directement et déclarée payée n'avait aucun encaissement
 *   au FEC avant d'exister : elle garde sa créance jusqu'à son règlement.
 */
async function encaissementsDeclares(userId: string, debut: Date, fin: Date, deviseComptable: string, db: DbFecReglements): Promise<FecInputReglement[]> {
  const periode = { gte: debut, lte: fin }
  const payees = await db.facture.findMany({
    where: {
      userId, statut: 'payee', type: { not: 'avoir' }, modePaiement: { not: null },
      OR: [{ datePaiement: periode }, { datePaiement: null, date: periode }],
    },
    select: {
      id: true, numero: true, objet: true, date: true, datePaiement: true, modePaiement: true, totalTTC: true,
      clientId: true, clientNom: true, emetteurSnapshot: true, neeDUneVente: true,
      _count: { select: { ventesProduits: true, abattages: true, recoltesArbres: true, productionsBois: true } },
    },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
  })
  const declarees = payees.flatMap((f) => {
    const mode = reglementDepuisModePaiement(f.modePaiement)
    return mode ? [{ ...f, mode }] : []
  })
  if (!declarees.length) return []
  const ids = declarees.map((f) => f.id)
  const [suivies, recoltes, avoirs] = await Promise.all([
    db.cibleReglement.findMany({ where: { userId, cle: { in: ids.map(cleFacture) } }, select: { cle: true } }),
    // `Recolte.factureId` n'a pas de relation Prisma vers la facture.
    db.recolte.findMany({ where: { userId, factureId: { in: ids } }, select: { factureId: true } }),
    db.facture.findMany({
      where: { userId, type: 'avoir', statut: { in: ['emise', 'payee'] }, factureOrigineId: { in: ids }, date: { lte: fin } },
      select: { factureOrigineId: true, totalTTC: true },
    }),
  ])
  const detaillees = new Set(suivies.map((c) => c.cle))
  const deRecolte = new Set(recoltes.map((r) => r.factureId))
  return declarees.flatMap((f): FecInputReglement[] => {
    const neeDUneVente = f.neeDUneVente || deRecolte.has(f.id) || Object.values(f._count).some((n) => n > 0)
    if (!neeDUneVente || detaillees.has(cleFacture(f.id))) return []
    const credite = avoirs.filter((a) => a.factureOrigineId === f.id).reduce((n, a) => n + enCentimes(a.totalTTC), 0)
    const centimes = enCentimes(f.totalTTC) - credite
    if (centimes <= 0) return []
    verifierDeviseFec(monnaieFacture(f.emetteurSnapshot, f.date) ?? 'devise historique inconnue', deviseComptable)
    return [{
      id: 'facture-declaree:' + f.id, date: f.datePaiement ?? f.date, montant: centimes / 100,
      sens: 'encaissement', modeReglement: f.mode, piece: f.numero, libelle: f.objet || 'Facture ' + f.numero, annuleLe: null,
      tiers: { num: auxiliaireClient(f.clientId, f.clientNom), lib: f.clientNom },
    }]
  })
}

export async function chargerFecReglements(userId: string, debut: Date, fin: Date, db: DbFecReglements = prisma) {
  const exploitation = await db.exploitation.findUnique({
    where: { userId },
    select: { devise: true, territoire: true },
  })
  const deviseComptable = exploitation?.devise || deviseDuTerritoire(exploitation?.territoire)
  const verifierOperation = (op: { aVerifier: boolean; compte: { devise: string } }) => {
    verifierDeviseFec(op.compte.devise, deviseComptable)
    if (op.aVerifier)
      throw new ErreurReglement(
        'Une opération bancaire modifiée doit être vérifiée dans Comptabilité → Banque avant cet export FEC.',
      )
  }
  const reglementsLus = await db.reglement.findMany({
    where: {
      userId,
      OR: [{ date: { gte: debut, lte: fin } }, { annuleLe: { gte: debut, lte: fin } }],
    },
    include: {
      dossier: {
        include: {
          cibles: { where: { userId, type: 'Facture' } },
          _count: { select: { cibles: true } },
        },
      },
      operationBancaire: { include: { compte: true } },
    },
  })
  // Dossier détaché de sa pièce (détail entièrement annulé d'un paiement
  // déclaré payé, voir `annulerReglement`) : la pièce est exportée avec sa
  // contrepartie d'origine, sans ces règlements ni leur annulation. Sinon la
  // sortie de banque était comptée deux fois quand l'annulation tombait sur un
  // autre exercice. Le détachement est définitif : une nouvelle saisie sur la
  // pièce ouvre un autre dossier et ne les fait pas revenir.
  const reglements = reglementsLus.filter(
    (r) => !(r.dossier.historiqueDeclarePaye && r.dossier._count?.cibles === 0),
  )
  const idsFactures = [
    ...new Set(
      reglements
        .flatMap((r) => r.dossier.cibles.map((c) => Number(c.reference)))
        .filter((id) => Number.isSafeInteger(id) && id > 0),
    ),
  ]
  const factures = idsFactures.length
    ? await db.facture.findMany({
        where: { userId, id: { in: idsFactures } },
        select: { id: true, clientId: true, clientNom: true },
      })
    : []
  const parFacture = new Map(factures.map((f) => [f.id, f]))
  const reglementsIn: FecInputReglement[] = reglements.map((r) => {
    verifierDeviseFec(r.dossier.devise, deviseComptable)
    if (r.operationBancaire) verifierOperation(r.operationBancaire)
    if (r.operationBancaire && (!r.annuleLe || r.annuleLe > fin)) {
      if (r.operationBancaire.statut !== 'comptabilisee')
        throw new ErreurReglement(
          'Un règlement est rapproché d’un mouvement en attente ou exclu. Corrigez ce rapprochement avant l’export FEC.',
        )
      if (r.partieBancaire === 'principal' && estFamilleVirement(r.operationBancaire.famille))
        throw new ErreurReglement(
          'Un virement entre comptes porte encore un règlement commercial. Corrigez ce rapprochement avant l’export FEC.',
        )
    }
    const f = parFacture.get(Number(r.dossier.cibles[0]?.reference))
    return {
      id: r.id,
      date: r.date,
      montant: entierCentimes(r.montantCentimes) / 100,
      sens: r.dossier.sens,
      modeReglement: r.modeReglement,
      piece: r.reference || r.dossier.referencePiece,
      libelle: r.dossier.libelle,
      annuleLe: r.annuleLe,
      tiers: f
        ? { num: auxiliaireClient(f.clientId, f.clientNom), lib: f.clientNom }
        : undefined,
      compteTresorerie: r.operationBancaire
        ? tresorerieCompte(r.operationBancaire.compte)
        : undefined,
    }
  })
  const [payouts, virements] = await Promise.all([
    db.operationBancaire.findMany({
      where: {
        userId,
        date: { gte: debut, lte: fin },
        famille: { in: ['payout', 'payout_cancel', 'payout_failure'] },
        // Seuls les mouvements comptabilisés entrent au FEC : ni en attente ni exclus.
        statut: 'comptabilisee',
        compte: { connexionStripe: { modeTest: false } },
      },
      include: { compte: true },
    }),
    db.virementBancaire.findMany({
      where: {
        userId,
        OR: [
          { operationSortie: { date: { gte: debut, lte: fin } } },
          { operationEntree: { date: { gte: debut, lte: fin } } },
        ],
      },
      include: {
        operationSortie: { include: { compte: true } },
        operationEntree: { include: { compte: true } },
      },
    }),
  ])
  // Rechercher les liaisons actives à la clôture, même annulées depuis : elles pourraient
  // sinon compter le même flux une fois à sa saisie, puis une fois au virement.
  const idsInternes = [
    ...new Set([
      ...payouts.map((o) => o.id),
      ...virements.flatMap((v) => [v.operationSortieId, v.operationEntreeId]),
    ]),
  ]
  if (
    idsInternes.length &&
    (await db.reglement.count({
      where: {
        userId,
        date: { lte: fin },
        OR: [{ annuleLe: null }, { annuleLe: { gt: fin } }],
        partieBancaire: 'principal',
        operationBancaireId: { in: idsInternes },
      },
    }))
  ) {
    throw new ErreurReglement(
      'Un virement entre comptes porte encore un règlement commercial. Corrigez ce rapprochement avant l’export FEC.',
    )
  }
  const rapproches = await comptesStripeRapproches(
    userId,
    [
      ...new Set(
        [...payouts.map((o) => o.compte), ...virements.flatMap((v) => [v.operationSortie.compte, v.operationEntree.compte])]
          .filter((c) => c.connexionStripeId)
          .map((c) => c.id),
      ),
    ],
    fin,
    db,
  )
  const admis = (o: (typeof payouts)[number]) =>
    o.statut === 'comptabilisee' && (!o.compte.connexionStripeId || rapproches.has(o.compteId))
  const mouvements = new Map<string, FecInputMouvementInterne>()
  const ajouter = (o: (typeof payouts)[number]) => {
    if (o.date < debut || o.date > fin) return
    verifierOperation(o)
    const n = entierCentimes(o.brutCentimes)
    mouvements.set(o.id, {
      id: o.id,
      date: o.date,
      montant: Math.abs(n) / 100,
      sens: n < 0 ? 'sortie' : 'entree',
      piece: o.referenceExterne,
      compteTresorerie: tresorerieCompte(o.compte),
    })
  }
  for (const o of payouts) if (admis(o)) ajouter(o)
  for (const v of virements) {
    // Les deux côtés ou aucun : un côté seul laisserait 580 ouvert et, côté
    // banque, débiterait 512 d'encaissements qui y sont déjà.
    if (!admis(v.operationSortie) || !admis(v.operationEntree)) continue
    ajouter(v.operationSortie)
    ajouter(v.operationEntree)
  }
  const declares = await encaissementsDeclares(userId, debut, fin, deviseComptable, db)
  return { reglements: [...reglementsIn, ...declares], mouvementsInternes: [...mouvements.values()] }
}
