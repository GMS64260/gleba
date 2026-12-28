/**
 * Recalcul du calendrier d'entretien d'un arbre pour une année. La fiche, la
 * liste et « Préparer la saison » passent par ici : mêmes règles, un seul code.
 *
 * Un geste reconduit garde sa ligne et tout ce qui y a été saisi. Relancer deux
 * fois ne crée donc aucun doublon.
 */
import { endOfDay, startOfDay } from 'date-fns'
import type { Prisma } from '@prisma/client'
import type { TreeCareProfile } from '@/lib/tree-care-calendar'
import { jourDePlantation, planCalendrierEntretien } from './creation-arbre'
import { ErreurVerger } from './erreur'
import { libelleGeste, rapprocherGestes } from './recalcul-calendrier'

/** Un arbre archivé garde son historique : son calendrier ne se recalcule qu'une fois redevenu vivant. */
export const MESSAGE_ARBRE_MORT = "Cet arbre est classé mort : son calendrier ne se recalcule pas. Changez d’abord son état dans sa fiche."
export const estArchive = (arbre: { etat: string | null; dateSuppression?: Date | null }) => arbre.etat === 'mort' || Boolean(arbre.dateSuppression)

export interface ArbreARecalculer {
  id: number
  variete: string | null
  datePlantation: Date | null
  productif: boolean | null
}

interface Demande {
  annee: number | null
  /**
   * Gestes absents du nouveau calendrier et porteurs d'une saisie : `refuser`
   * les nomme sans rien écrire, `effacer` les retire, `garder` les laisse.
   */
  saisiesPerdues: 'refuser' | 'effacer' | 'garder'
  /** Calcule sans rien écrire (aperçu). */
  simuler?: boolean
}

type Operation = ReturnType<typeof planCalendrierEntretien>['operations'][number]
export interface CoutPerduCalendrier { libelle: string; date: Date; cout: number }
export interface RecalculArbre {
  annee: number
  /** Gestes de l'année qui restent à faire, reconduits et ajoutés. */
  restantes: Operation[]
  ajoutees: Operation[]
  reconduites: number
  retirees: number
  coutsPerdus: CoutPerduCalendrier[]
}

export async function recalculerCalendrierArbre(
  tx: Prisma.TransactionClient,
  userId: string,
  arbre: ArbreARecalculer,
  profil: TreeCareProfile,
  { annee: anneeDemandee, saisiesPerdues, simuler = false }: Demande,
): Promise<RecalculArbre> {
  const arbreId = arbre.id
  if (!simuler) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`gleba:calendrier:${userId}:${arbreId}`}))`
    // Archivé dans un autre onglet pendant la demande : relu sous le verrou de sa fiche.
    await tx.$queryRaw`SELECT id FROM arbres WHERE id = ${arbreId} AND user_id = ${userId} FOR UPDATE`
    const courant = await tx.arbre.findFirst({ where: { id: arbreId, userId }, select: { etat: true, dateSuppression: true } })
    if (!courant || estArchive(courant)) throw new ErreurVerger(MESSAGE_ARBRE_MORT, 409)
    await tx.$queryRaw`SELECT id FROM operations_arbres WHERE arbre_id = ${arbreId} AND user_id = ${userId} AND notes = 'auto:calendrier' FOR UPDATE`
  }

  // Même règle que la création (`planCalendrierEntretien`) : plancher
  // « aujourd'hui » sur l'année courante (défaut), aucune opération avant la
  // plantation, pas de récolte sur un arbre non productif ; une autre année
  // demandée reste générée en entier.
  // QA Hélène 2026-05-15, bug #10 : la variété cale la date de récolte.
  const { annee, operations } = planCalendrierEntretien(profil, arbre, userId, { annee: anneeDemandee })

  // Une ligne du calendrier que la personne a annotée n'a plus la marque : sa
  // fenêtre, que seul le calendrier pose, la reconnaît. Elle reste telle quelle.
  const soldes = await tx.operationArbre.findMany({ where: { arbreId, userId,
    OR: [
      { notes: 'auto:calendrier', OR: [{ fait: true }, { abandonneeLe: { not: null } }] },
      { fenetreDebut: { not: null }, OR: [{ notes: null }, { notes: { not: 'auto:calendrier' } }] },
    ] },
    select: { type: true, description: true, date: true, fenetreDebut: true, dateLimite: true, datePrevue: true, saisonRecommandee: true } })
  const dejaSoldes = new Set<Operation>()
  for (const solde of soldes) {
    const prevue = solde.datePrevue ?? solde.date
    const libelle = solde.description?.split(' — ')[0].trim()
    const identifies = !solde.fenetreDebut && libelle ? operations.filter(op =>
      op.type === solde.type && op.description.split(' — ')[0].trim() === libelle
      && op.datePrevue.getFullYear() === prevue.getFullYear()
    ) : []
    const candidats = operations.filter(op => {
      if (dejaSoldes.has(op)) return false
      if (solde.type !== op.type) return false
      if (solde.fenetreDebut && solde.dateLimite) return solde.fenetreDebut.getTime() === op.fenetreDebut.getTime() && solde.dateLimite.getTime() === op.dateLimite.getTime()
      // L'ancien calendrier n'avait pas de fenêtres : son libellé et
      // l'année du geste conservent l'identité même après un report.
      if (identifies.length) return identifies.includes(op)
      return (!solde.saisonRecommandee || solde.saisonRecommandee === op.saisonRecommandee) && startOfDay(prevue) >= startOfDay(op.fenetreDebut) && startOfDay(prevue) <= startOfDay(op.dateLimite)
    })
    // Une ancienne ligne sans fenêtres solde un seul geste. Le début de
    // fenêtre le plus proche distingue par exemple les deux tailles d'été.
    const candidat = candidats.sort((a, b) => b.fenetreDebut.getTime() - a.fenetreDebut.getTime())[0]
    if (candidat) dejaSoldes.add(candidat)
  }
  const restantes = operations.filter(op => !dejaSoldes.has(op))

  // Les anciennes opérations automatiques de cette année, et, toutes années
  // confondues, celles qui précèdent la plantation : une date de plantation
  // corrigée après coup (le PUT de l'arbre ne touche pas au calendrier)
  // laissait dans « À faire » des gestes antérieurs à la mise en terre (revue
  // du 2026-10-25).
  const plantation = jourDePlantation(arbre.datePlantation)
  const aRemplacer = {
    arbreId,
    userId,
    notes: 'auto:calendrier',
    // On ne supprime que les opérations non faites : les ops
    // auto-générées déjà réalisées sont de l'historique à préserver.
    fait: false,
    // Une fenêtre soldée explicitement ne doit pas être ressuscitée par une
    // régénération : l'utilisateur a acté qu'il ne la ferait pas cette année.
    abandonneeLe: null,
    OR: [
      { fenetreDebut: { gte: new Date(annee, 0, 1), lte: new Date(annee, 11, 31, 23, 59, 59, 999) } },
      // Une récolte de janvier peut appartenir à l'hiver commencé
      // l'année précédente. Les anciennes lignes sans fenêtre sont
      // remplacées seulement dans les fenêtres de l'année générée.
      ...operations.map(op => ({
        type: op.type, fenetreDebut: null,
        datePrevue: { gte: startOfDay(op.fenetreDebut), lte: endOfDay(op.dateLimite) },
      })),
      ...(plantation ? [{ datePrevue: { lt: plantation } }] : []),
    ],
  }
  const anciennes = await tx.operationArbre.findMany({
    where: aRemplacer,
    select: {
      id: true, type: true, description: true, date: true, datePrevue: true, fenetreDebut: true, dateLimite: true, cout: true,
      produit: true, quantite: true, dar: true, dureeMinutes: true, tempsHeures: true, operateurId: true,
    },
    orderBy: { id: 'asc' },
  })
  const { reconduits, retires, aCreer } = rapprocherGestes(anciennes, restantes)
  const garder = saisiesPerdues === 'garder' ? retires.filter((op) => porteUneSaisie(op)) : []
  const gardes = new Set(garder.map((op) => op.id))
  const coutsPerdus = retires.filter((op) => op.cout && !gardes.has(op.id)).map((op) => ({
    libelle: libelleGeste(op.description) ?? op.type, date: op.datePrevue ?? op.date, cout: op.cout!,
  }))
  const bilan: RecalculArbre = { annee, restantes, ajoutees: aCreer, reconduites: reconduits.length + garder.length, retirees: retires.length - garder.length, coutsPerdus }
  if (simuler || (saisiesPerdues === 'refuser' && coutsPerdus.length > 0)) return bilan

  // Un geste reconduit garde sa ligne et tout ce qui y a été saisi ; seul le calendrier change.
  for (const { ancien, nouveau } of reconduits) {
    // Même fenêtre : la date retenue (déplacée peut-être par la personne) reste la sienne.
    const memeFenetre = ancien.fenetreDebut?.getTime() === nouveau.fenetreDebut.getTime() && ancien.dateLimite?.getTime() === nouveau.dateLimite.getTime()
    const dateGardee = memeFenetre && ancien.datePrevue !== null && (!plantation || ancien.datePrevue >= plantation)
    await tx.operationArbre.update({
      where: { id: ancien.id, userId },
      data: {
        description: nouveau.description,
        ...(dateGardee ? {} : { date: nouveau.date, datePrevue: nouveau.datePrevue }),
        fenetreDebut: nouveau.fenetreDebut, dateLimite: nouveau.dateLimite,
        recurrence: nouveau.recurrence, saisonRecommandee: nouveau.saisonRecommandee,
      },
    })
  }
  await tx.operationArbre.deleteMany({ where: { ...aRemplacer, id: { notIn: [...reconduits.map((r) => r.ancien.id), ...gardes] } } })
  if (aCreer.length > 0) await tx.operationArbre.createMany({ data: aCreer })
  return bilan
}

interface AncienneSaisie {
  cout: number | null; produit: string | null; quantite: number | null; dar: number | null
  dureeMinutes: number | null; tempsHeures: number | null; operateurId: string | null
}
const porteUneSaisie = (op: AncienneSaisie) =>
  [op.cout, op.produit, op.quantite, op.dar, op.dureeMinutes, op.tempsHeures, op.operateurId].some((v) => v !== null && v !== undefined && v !== '' && v !== 0)
