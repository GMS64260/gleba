/**
 * Recalcul du calendrier d'entretien d'un arbre pour une année. La fiche, la
 * liste et « Préparer la saison » passent par ici : mêmes règles, un seul code.
 *
 * Un geste reconduit garde sa ligne et tout ce qui y a été saisi. Relancer deux
 * fois ne crée donc aucun doublon. Une fenêtre déjà refermée ne se recrée pas,
 * et sa ligne reste telle quelle : planifiée, reportée ou à solder.
 */
import { endOfDay, startOfDay } from 'date-fns'
import type { Prisma } from '@prisma/client'
import { consigneDuCalendrier, dateDuCalendrier, gesteConditionnel, type TreeCareProfile } from '@/lib/tree-care-calendar'
import { jourDePlantation, planCalendrierEntretien } from './creation-arbre'
import { ErreurVerger } from './erreur'
import { travauxFaitsDansLeLot } from './issus-du-lot'
import { libelleGeste, porteUneSaisie, rapprocherGestes, sansTravauxFaits, type SaisiePortee } from './recalcul-calendrier'

/** Un arbre archivé garde son historique : son calendrier ne se recalcule qu'une fois redevenu vivant. */
export const MESSAGE_ARBRE_MORT = "Cet arbre est classé mort : son calendrier ne se recalcule pas. Changez d’abord son état dans sa fiche."
export const estArchive = (arbre: { etat: string | null; dateSuppression?: Date | null }) => arbre.etat === 'mort' || Boolean(arbre.dateSuppression)

export interface ArbreARecalculer {
  id: number
  variete: string | null
  datePlantation: Date | null
  productif: boolean | null
  /** Lot dont l'arbre est sorti : ce qui y a été fait avant n'est plus à faire. */
  lotOrigineId?: number | null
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
/** Travail saisi qui disparaîtrait ; `cout` nul quand c'est autre chose qu'un montant (date, produit, décision). */
export interface CoutPerduCalendrier { libelle: string; date: Date; cout: number | null }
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
  const plan = planCalendrierEntretien(profil, arbre, userId, { annee: anneeDemandee })
  const { annee, refermees } = plan
  const operations = arbre.lotOrigineId ? sansTravauxFaits(plan.operations, await travauxFaitsDansLeLot(tx, userId, arbreId)) : plan.operations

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
      // Même geste de la même saison ; sans fin de fenêtre, la personne lui a choisi un jour après elle.
      if (solde.fenetreDebut) {
        return solde.fenetreDebut.getTime() === op.fenetreDebut.getTime()
          && (!solde.dateLimite || solde.dateLimite.getTime() === op.dateLimite.getTime() || libelle === libelleGeste(op.description))
      }
      // L'ancien calendrier n'avait pas de fenêtres : son libellé et
      // l'année du geste conservent l'identité même après un report.
      if (identifies.length) return identifies.includes(op)
      return (!solde.saisonRecommandee || solde.saisonRecommandee === op.saisonRecommandee) && startOfDay(prevue) >= startOfDay(op.fenetreDebut) && startOfDay(prevue) <= startOfDay(op.dateLimite)
    })
    // Une ancienne ligne sans fenêtres solde un seul geste. Le début de
    // fenêtre le plus proche distingue par exemple les deux tailles d'été ;
    // à fenêtre égale, le même nom d'abord.
    const memeNom = (op: Operation) => Number(libelle === libelleGeste(op.description))
    const candidat = candidats.sort((a, b) => b.fenetreDebut.getTime() - a.fenetreDebut.getTime() || memeNom(b) - memeNom(a))[0]
    if (candidat) dejaSoldes.add(candidat)
  }
  const restantes = operations.filter(op => !dejaSoldes.has(op))

  // Les anciennes opérations automatiques de cette année, et, toutes années
  // confondues, celles qui précèdent la plantation : une date de plantation
  // corrigée après coup (le PUT de l'arbre ne touche pas au calendrier)
  // laissait dans « À faire » des gestes antérieurs à la mise en terre (revue
  // du 2026-10-25).
  const plantation = jourDePlantation(arbre.datePlantation)
  const aujourdhui = startOfDay(new Date())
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
      produit: true, quantite: true, dar: true, natureProduit: true, dureeMinutes: true, tempsHeures: true, operateurId: true, materiel: true, aConfirmer: true, createdAt: true,
    },
    orderBy: { id: 'asc' },
  })
  const closes = new Set<Operation>(refermees)
  const rapproches = rapprocherGestes(anciennes, [...restantes, ...refermees])
  const absentes = rapproches.aCreer
  // Un geste refermé, daté d'avant la mise en terre, n'a jamais eu lieu d'être.
  const avantPlantation = (op: (typeof anciennes)[number]) => plantation !== null && op.datePrevue !== null && op.datePrevue < plantation
  const caduc = (r: (typeof rapproches.reconduits)[number]) => closes.has(r.nouveau) && avantPlantation(r.ancien)
  const reconduits = rapproches.reconduits.filter((r) => !caduc(r))
  const retires = [...rapproches.retires, ...rapproches.reconduits.filter(caduc).map((r) => r.ancien)]
  const aCreer = absentes.filter((op) => !closes.has(op))
  const suivis = reconduits.filter((r) => !closes.has(r.nouveau))
  // Le même geste déjà refermé en double : le doute ne supprime rien.
  const enPlace = [...reconduits.filter((r) => closes.has(r.nouveau)).map((r) => r.ancien),
    ...retires.filter((op) => !avantPlantation(op) && op.dateLimite !== null && op.dateLimite < aujourdhui && refermees.some((r) => r.type === op.type && libelleGeste(r.description) === libelleGeste(op.description)))]
  const dites = retires.filter((op) => !enPlace.includes(op) && saisieParLaPersonne(op, arbreId))
  const garder = saisiesPerdues === 'garder' ? dites : []
  const gardes = new Set([...reconduits.map((r) => r.ancien), ...enPlace, ...garder].map((op) => op.id))
  const coutsPerdus = saisiesPerdues === 'garder' ? [] : dites.map((op) => ({
    libelle: libelleGeste(op.description) ?? op.type, date: op.datePrevue ?? op.date, cout: op.cout || null,
  }))
  const bilan: RecalculArbre = { annee, restantes, ajoutees: aCreer, reconduites: suivis.length + garder.length, retirees: anciennes.filter((op) => !gardes.has(op.id)).length, coutsPerdus }
  if (simuler || (saisiesPerdues === 'refuser' && coutsPerdus.length > 0)) return bilan

  /**
   * Une date choisie reste celle de la personne tant qu'elle tient dans la
   * saison. Une date calculée suit le nouveau calcul (la variété corrigée
   * déplace la récolte), sauf à ne faire que glisser jusqu'à aujourd'hui.
   */
  const garderLaDate = (ancien: (typeof anciennes)[number], nouveau: Operation): boolean => {
    const prevue = ancien.datePrevue
    if (!prevue || (plantation && prevue < plantation)) return false
    const memeFenetre = ancien.fenetreDebut?.getTime() === nouveau.fenetreDebut.getTime() && ancien.dateLimite?.getTime() === nouveau.dateLimite.getTime()
    if (!dateDuCalendrier(prevue, arbreId, ancien.createdAt)) return memeFenetre || (prevue >= nouveau.fenetreDebut && prevue <= endOfDay(nouveau.dateLimite))
    return memeFenetre && nouveau.datePrevue <= aujourdhui && prevue <= nouveau.datePrevue
  }
  // Un geste reconduit garde sa ligne et tout ce qui y a été saisi ; seul le calendrier change.
  for (const { ancien, nouveau } of suivis) {
    // Sans fin de fenêtre, la personne lui a choisi un jour après elle : il est à faire ce jour-là.
    // Revenu depuis dans la saison, il en retrouve la fin.
    if (jourChoisiApresLaFenetre(ancien) && (ancien.datePrevue === null || ancien.datePrevue > endOfDay(nouveau.dateLimite))) continue
    await tx.operationArbre.update({
      where: { id: ancien.id, userId },
      data: {
        ...(consigneDuCalendrier(ancien.description) ? { description: nouveau.description } : {}),
        ...(garderLaDate(ancien, nouveau) ? {} : { date: nouveau.date, datePrevue: nouveau.datePrevue }),
        fenetreDebut: nouveau.fenetreDebut, dateLimite: nouveau.dateLimite,
        recurrence: nouveau.recurrence, saisonRecommandee: nouveau.saisonRecommandee,
      },
    })
  }
  await tx.operationArbre.deleteMany({ where: { ...aRemplacer, id: { notIn: [...gardes] } } })
  if (aCreer.length > 0) await tx.operationArbre.createMany({ data: aCreer })
  return bilan
}

interface LigneDuCalendrier extends SaisiePortee { type: string; description: string | null; datePrevue: Date | null; fenetreDebut: Date | null; dateLimite: Date | null; aConfirmer: boolean; createdAt: Date }

/** Seul le calendrier pose une fenêtre ; il lui donne toujours une fin. */
const jourChoisiApresLaFenetre = (op: Pick<LigneDuCalendrier, 'fenetreDebut' | 'dateLimite'>) => op.fenetreDebut !== null && op.dateLimite === null

/** Tout ce qui distingue une ligne de celle que le calendrier avait posée : une saisie, une décision, une date ou une consigne à soi. */
const saisieParLaPersonne = (op: LigneDuCalendrier, arbreId: number): boolean =>
  porteUneSaisie(op)
  || (gesteConditionnel(op.type) && op.aConfirmer === false)
  || !consigneDuCalendrier(op.description)
  || jourChoisiApresLaFenetre(op)
  || (op.datePrevue !== null && !dateDuCalendrier(op.datePrevue, arbreId, op.createdAt))
