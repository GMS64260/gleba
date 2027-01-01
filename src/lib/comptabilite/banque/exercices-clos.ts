import { Prisma } from '@prisma/client'
import { ErreurReglement } from '../monnaie'
import { compteTresorerie } from '../plan-comptable-agricole'
import { chargerFecReglements } from './fec-reglements'

/** Ce qu'un geste de la banque relie ou classe. */
export interface ObjetsDuGeste {
  operations: string[]
  reglements?: string[]
  /** Relie un règlement à sa ligne, ou les sépare : n'écrit une trésorerie différente que chez Stripe. */
  rapprochement?: boolean
}

/** Relire deux fois un exercice entier demande plus que les cinq secondes par défaut sur une grosse ferme. */
export const DELAI_GESTE_BANQUE = { timeout: 20_000 }

/**
 * Un geste de la banque ne change pas un exercice clos.
 *
 * La base garde les pièces et les règlements d'un exercice clos (déclencheurs `gleba_exercice_clos`), pas les
 * mouvements de banque : ils n'écrivent rien tant qu'ils sont libres. Classer un crédit du 30 décembre en dépôt
 * d'espèces, ou relier les deux côtés d'un virement du 31 au 1er, écrit pourtant dans l'exercice. Accepté après
 * la clôture, le dépôt manquait au fichier archivé, et le virement laissait 26,32 € ouverts au compte de transit
 * (fiches du 2027-01-01).
 *
 * Ce que le fichier des écritures dit de la trésorerie est lu avant puis après le geste, dans la même
 * transaction : s'il diffère pour un exercice clos, rien n'est enregistré. Un geste qui n'y change rien reste
 * donc possible ; c'est toujours le cas d'un paiement relié à une ligne de relevé, qui n'est pas même comparé.
 */
export async function sansToucherExerciceClos<T>(db: Prisma.TransactionClient, userId: string, objets: ObjetsDuGeste, geste: () => Promise<T>): Promise<T> {
  if (objets.rapprochement && !await db.operationBancaire.count({ where: { userId, id: { in: objets.operations }, compte: { connexionStripeId: { not: null } } } })) return geste()
  // Même verrou que les déclencheurs : une clôture attend ce geste, un geste suivant voit la clôture.
  await db.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${'gleba:cloture:' + userId}))`
  const clos = await exercicesTouches(db, userId, objets)
  const avant: Array<string | null> = []
  for (const c of clos) avant.push(await tresorerieEcrite(db, userId, c))
  const resultat = await geste()
  for (const [i, c] of clos.entries()) {
    const apres = await tresorerieEcrite(db, userId, c)
    // Illisible avant ou après (ligne à vérifier, autre devise) : seules les dates départagent.
    if (avant[i] === null || apres === null ? c.contient : avant[i] !== apres)
      throw new Error(`${c.enCours ? 'CLOTURE_EN_COURS' : 'EXERCICE_CLOS'}:${c.annee}`)
  }
  return resultat
}

interface ExerciceTouche { annee: number; enCours: boolean; debut: Date; fin: Date; /** Un des objets du geste est daté de l'exercice. */ contient: boolean }

/** Exercices clos que ce geste peut changer : ceux de ses jours, et les suivants, dont les versements Stripe se jugent sur tout ce qui les précède. */
async function exercicesTouches(db: Prisma.TransactionClient, userId: string, { operations, reglements = [] }: ObjetsDuGeste): Promise<ExerciceTouche[]> {
  const jours = (await db.$queryRaw<Array<{ jour: Date }>>`
    SELECT gleba_jour_compta(o.date) AS jour FROM operations_bancaires o WHERE o.user_id = ${userId} AND o.id = ANY(${operations}::text[])
    UNION SELECT gleba_jour_compta(r.date) FROM reglements r WHERE r.user_id = ${userId} AND r.id = ANY(${reglements}::text[])`).map((l) => l.jour)
  if (!jours.length) return []
  // Une clôture restée « en cours » dix minutes a été interrompue (`cloture.server.ts`).
  const clotures = await db.$queryRaw<Array<{ annee: number; statut: string; debut: Date | null; fin: Date }>>`
    SELECT annee, statut, debut, fin FROM clotures_exercices
    WHERE user_id = ${userId} AND (statut = 'close' OR (statut = 'en_cours' AND clos_le > now() - interval '10 minutes'))
    ORDER BY annee`
  return clotures.filter((c) => jours.some((j) => j <= c.fin)).map((c) => ({
    annee: c.annee, enCours: c.statut === 'en_cours',
    // Bornes de l'export (`/api/comptabilite/export/fec`) ; la première clôture couvre aussi tout ce qui la précède.
    debut: c.debut ? new Date(c.annee, 0, 1) : new Date(1990, 0, 1), fin: new Date(c.annee, 11, 31, 23, 59, 59, 999),
    contient: jours.some((j) => j <= c.fin && (!c.debut || j >= c.debut)),
  }))
}

/** 512 la banque, 511 les encaissements Stripe, 53 la caisse. */
const classe = (compte: string | null | undefined) => (compte ?? '').slice(0, 3)

/**
 * Ce que les mouvements de banque changent à l'export de la période ; `null` quand il refuse de se faire.
 *
 * Un règlement n'y figure que si son rapprochement l'écarte du compte de son mode : rapproché d'un relevé, un
 * virement passe du compte de banque général à celui du relevé, tous deux la banque ; rapproché d'un mouvement
 * Stripe, il passe aux encaissements à verser, et c'est un changement. Le montant et la date d'un règlement,
 * eux, sont déjà gardés par la base, qui admet qu'un paiement pointé se détaille après coup.
 */
async function tresorerieEcrite(db: Prisma.TransactionClient, userId: string, { debut, fin }: ExerciceTouche): Promise<string | null> {
  try {
    const { reglements, mouvementsInternes } = await chargerFecReglements(userId, debut, fin, db)
    return JSON.stringify([
      reglements.filter((r) => r.compteTresorerie && classe(r.compteTresorerie.num) !== classe(compteTresorerie(r.modeReglement)))
        .map((r) => `${r.id}|${r.compteTresorerie!.num}`).sort(),
      mouvementsInternes.map((m) => `${m.id}|${m.date.toISOString()}|${m.sens}|${m.montant}|${m.compteTresorerie.num}`).sort(),
    ])
  } catch (e) {
    if (e instanceof ErreurReglement) return null
    throw e
  }
}
