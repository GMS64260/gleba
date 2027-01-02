/** Effectifs datés : mouvements notés, fiches mises dans un lot et inventaires figés. */
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { formatNombre, todayLocalISO } from '@/lib/format-utils'
import { jourAffiche, jourCivilStocke } from '@/lib/jour-civil'
import { apresDemain } from '@/lib/interventions/date-realisee'
import { empreinteDeclaration } from './declarations-reglementaires'
import { nomLot } from './cible'
import { reconstituerEffectifsLots } from './effectif'
import { effectifsDuCompteur } from './effectif-compteur'
import {
  ecartComptage, effectifAuJour, estEntree, journalEffectif, LIBELLES_NATURE, NATURES_DECLAREES, sansDateApresComptage, soldeImpossible, tetesRetirables,
  type ContenuInventaire, type CorrectionMouvement, type EffectifAuJour, type InventaireDemande, type MouvementDemande,
} from './effectif-au-jour'
import { ErreurElevage } from './erreurs'
import { chargerFaitsLots, type LotDate } from './faits-lots.server'

type Db = Prisma.TransactionClient
const jourDe = (d: Date | null | undefined) => jourCivilStocke(d ?? null)
const VIVANT = { annuleLe: null }
/** Fiche rattachée avant que l'historique des lots existe : son passage s'écrit quand on en a besoin. */
const REPRISE = 'Reprise de l’affectation existante'
/** Le jour civil du serveur retarde sur l'Outre-mer de l'Est : un jour de marge. */
const dansLeFutur = (jour: string) => apresDemain(new Date(jour))

export type LotAuJour = Omit<LotDate, 'faits'> & EffectifAuJour
export type CheptelAuJour = { lots: LotAuJour[]; animaux: ContenuInventaire['animaux']; total: number }

/** Une seule lecture en base, pour autant de jours que l'on veut. */
export async function lireCheptelDate(userId: string, db: Db = prisma): Promise<(jour: string) => CheptelAuJour> {
  const [{ lots, lotDeLaFiche }, fiches] = await Promise.all([
    chargerFaitsLots(userId, db),
    db.animal.findMany({
      where: { userId },
      orderBy: [{ especeAnimaleId: 'asc' }, { identifiant: 'asc' }, { id: 'asc' }],
      select: { id: true, identifiant: true, nom: true, sexe: true, statut: true, dateArrivee: true, dateNaissance: true, createdAt: true, dateSortie: true, especeAnimale: { select: { nom: true } } },
    }),
  ])
  const noms = new Map(lots.map((l) => [l.id, l.nom]))
  return (jour) => {
    const aujourdhui = [todayLocalISO(), jour].sort()[1]
    const animaux = fiches
      .filter((a) => jourDe(a.dateArrivee ?? a.dateNaissance ?? a.createdAt)! <= jour && (a.statut === 'actif' || (a.dateSortie !== null && jourDe(a.dateSortie)! > jour)))
      .map((a) => ({ id: a.id, identifiant: a.identifiant, nom: a.nom, espece: a.especeAnimale.nom, sexe: a.sexe, lot: noms.get(lotDeLaFiche(a.id, jour) ?? -1) ?? null }))
    const parId = new Map(animaux.map((a) => [a.id, a]))
    const presents = lots.flatMap(({ faits, ...l }) => {
      const e = effectifAuJour(faits, jour, aujourdhui)
      // Un lot ouvert à zéro reste proposé : on peut y trouver des têtes en comptant.
      if (!e || (e.maximum === 0 && l.statut !== 'actif')) return []
      // Mise dans le lot plus tard, une fiche qui « en faisait partie » nomme une tête
      // que le lot comptait déjà : sans cela, l'animal comptait deux fois ce jour-là.
      const nommees = [...new Set(faits.fiches.filter((f) => f.entree > jour && !f.ajoutee).map((f) => f.animalId))]
        .flatMap((id) => { const a = id === undefined || lotDeLaFiche(id, jour) === l.id ? undefined : parId.get(id); return a ? [a] : [] }).slice(0, e.collectif)
      for (const a of nommees) a.lot ??= l.nom
      return [{ ...l, ...e, nominatifs: e.nominatifs + nommees.length, collectif: e.collectif - nommees.length }]
    })
    return { lots: presents, animaux, total: presents.reduce((s, l) => s + l.collectif, 0) + animaux.length }
  }
}
export const chargerCheptelAuJour = async (userId: string, jour: string, db: Db = prisma): Promise<CheptelAuJour> => (await lireCheptelDate(userId, db))(jour)

/** Le 31 décembre d'une année passée ; `null` pour l'année en cours, dont le cheptel est celui d'aujourd'hui. */
export const finAnneePassee = (annee: number): string | null => (annee < Number(todayLocalISO().slice(0, 4)) ? `${annee}-12-31` : null)

async function lireFaits(tx: Db, userId: string, lotId: number): Promise<LotDate> {
  const { lots: [lot] } = await chargerFaitsLots(userId, tx, [lotId])
  if (!lot) throw new ErreurElevage('Lot introuvable.', 404)
  return lot
}

/** Têtes sans fiche ajoutées ou retirées du compteur, sous le verrou du lot. */
async function deplacerCompteur(tx: Db, lotId: number, tetes: number) {
  if (tetes === 0) return
  const { quantiteActuelle } = await tx.lotAnimaux.findUniqueOrThrow({ where: { id: lotId }, select: { quantiteActuelle: true } })
  await tx.lotAnimaux.update({ where: { id: lotId }, data: { quantiteActuelle: Math.max(0, quantiteActuelle + tetes), ...INCREMENT_VERSION } })
}

/** Verrou des lots, toujours dans le même ordre. Il n'attend pas une fiche qui s'y rattache : `FOR UPDATE` croisait le verrou de sa clé étrangère. */
export const verrouillerLots = (tx: Db, userId: string, ids: number[]) => tx.$queryRaw`SELECT id FROM lots_animaux WHERE id = ANY(${ids}) AND user_id = ${userId} ORDER BY id FOR NO KEY UPDATE`

/**
 * Nommer une tête, ou effacer une fiche, ne fait sortir personne : le compteur des
 * têtes sans fiche suit, sans quoi trois pertes sans date en devenaient deux (une
 * fiche nommée faisait remonter le lot) ou quatre (une fiche effacée).
 */
export async function garderSansDate(tx: Db, userId: string, lotIds: (number | null | undefined)[], ecrire: () => Promise<unknown>): Promise<void> {
  const ids = [...new Set(lotIds.filter((id): id is number => typeof id === 'number'))]
  if (ids.length === 0) { await ecrire(); return }
  await verrouillerLots(tx, userId, ids)
  const lire = async () => effectifsDuCompteur(userId, await tx.lotAnimaux.findMany({ where: { userId, id: { in: ids } }, select: { id: true, quantiteInitiale: true, quantiteActuelle: true } }), tx)
  const avant = await lire()
  await ecrire()
  for (const [id, { sansDate }] of await lire()) await deplacerCompteur(tx, id, sansDate - (avant.get(id)?.sansDate ?? 0))
}

/**
 * Corriger ce qui est entré dans un lot (quantité à l'arrivée, naissance) ou redater
 * une de ses sorties ne laisse pas plus de départs que d'arrivées : douze poules
 * ramenées à six après huit pertes étaient acceptées, et le compteur, arrêté à zéro,
 * ne retombait plus juste (fiche du 2027-01-02). À appeler avant d'écrire, sous le
 * verrou des lots ; la fonction rendue rejoue le journal après l'écriture et annule
 * la transaction. Un lot déjà impossible reste corrigeable, sauf à l'aggraver.
 * `compteurFourni` : l'appelant fixe lui-même les têtes présentes, celles qui
 * manquaient sans date ne comptent plus.
 */
export async function surveillerSolde(tx: Db, userId: string, lotIds: (number | null | undefined)[], { champ, compteurFourni = false }: { champ?: string; compteurFourni?: boolean } = {}): Promise<() => Promise<void>> {
  const ids = [...new Set(lotIds.filter((id): id is number => typeof id === 'number'))]
  if (ids.length === 0) return async () => {}
  await verrouillerLots(tx, userId, ids)
  const lire = async () => new Map((await chargerFaitsLots(userId, tx, ids)).lots.map((l) => [l.id, l.faits]))
  const manquait = new Map([...await lire()].map(([id, faits]) => [id, { minimum: soldeImpossible(faits)?.minimum ?? 0, sansDate: compteurFourni ? 0 : sortiesSansDate(faits) }]))
  return async () => {
    for (const [id, faits] of await lire()) {
      const avant = manquait.get(id) ?? { minimum: 0, sansDate: 0 }, impossible = soldeImpossible(faits)
      if (impossible && impossible.minimum < avant.minimum) {
        const { jour, libelle, tetes } = impossible.sortie, n = -tetes
        throw new ErreurElevage(`« ${libelle} » a fait sortir ${formatNombre(n)} tête${n > 1 ? 's' : ''} de ce lot le ${jourAffiche(jour)} : avec cette correction, il en serait sorti plus qu’il n’en était entré. Vérifiez le nombre et la date, ou corrigez d’abord cette sortie.`, 409, 'SOLDE_LOT_NEGATIF', { ...(champ && { champ }), jour })
      }
      const restantes = journalEffectif(faits).reduce((s, l) => s + l.tetes, 0)
      if (avant.sansDate > 0 && restantes >= 0 && restantes < avant.sansDate) {
        throw new ErreurElevage(`${formatNombre(avant.sansDate)} tête${avant.sansDate > 1 ? 's sont déjà sorties' : ' est déjà sortie'} de ce lot sans date notée : avec cette correction, il en serait sorti plus qu’il n’en était entré. Notez d’abord un comptage des têtes présentes sur la fiche du lot.`, 409, 'SOLDE_LOT_NEGATIF', champ && { champ })
      }
    }
  }
}

/** Têtes que le compteur a perdues sans date, tant qu'aucun comptage n'a tranché. */
const sortiesSansDate = (faits: LotDate['faits']) =>
  faits.mouvements.some((m) => m.compte != null) ? 0 : Math.max(0, journalEffectif(faits).reduce((s, l) => s + l.tetes, 0) - faits.presentes)

/**
 * Des fiches viennent d'entrer dans un lot (leur passage est écrit). Chacune nomme
 * une tête déjà comptée, ou s'y ajoute : on l'a dit (`enPlus`), elle revient (son
 * départ avait retiré sa tête), ou il ne reste aucune tête sans fiche à nommer.
 */
export async function placerFiches(tx: Db, userId: string, lotId: number, animalIds: number[], enPlus?: boolean): Promise<void> {
  if (animalIds.length === 0) return
  await verrouillerLots(tx, userId, [lotId])
  const passages = await tx.historiqueLotAnimal.findMany({ where: { userId, lotId, animalId: { in: animalIds } }, orderBy: { dateDebut: 'asc' }, select: { id: true, animalId: true, dateDebut: true, dateFin: true } })
  const entrees = passages.filter((p) => p.dateFin === null)
  await tx.historiqueLotAnimal.updateMany({ where: { id: { in: entrees.map((p) => p.id) } }, data: { enPlus: true } })
  const nommables = enPlus ? [] : entrees.filter((p) => enPlus === false || !passages.some((x) => x.id !== p.id && x.animalId === p.animalId))
  if (nommables.length === 0) return
  const { faits } = await lireFaits(tx, userId, lotId), aujourdhui = [todayLocalISO(), faits.arrivee].sort()[1]
  // Arrivée avant un comptage, elle y était : le nombre compté ne change pas.
  const compteApres = (p: { dateDebut: Date }) => faits.mouvements.some((m) => m.compte != null && m.jour > jourDe(p.dateDebut)!)
  let libres = effectifAuJour(faits, aujourdhui, aujourdhui)?.collectif ?? 0
  const nommees = nommables.filter((p) => compteApres(p) || libres-- > 0).map((p) => p.id)
  if (nommees.length > 0) await garderSansDate(tx, userId, [lotId], () => tx.historiqueLotAnimal.updateMany({ where: { id: { in: nommees } }, data: { enPlus: false } }))
}

/**
 * Avant d'ajouter des têtes à un lot : celles de ses fiches qui dépassent déjà les
 * têtes notées s'y ajoutaient, sans que Gleba l'ait demandé. On le note, sinon les
 * têtes qui arrivent se confondraient avec elles (trois naissances dans un lot de
 * cinq fiches en laissaient cinq).
 */
export async function noterFichesEnTrop(tx: Db, userId: string, lotId: number): Promise<void> {
  await verrouillerLots(tx, userId, [lotId])
  const { faits } = await lireFaits(tx, userId, lotId)
  const enTrop = faits.fiches.filter((f) => f.presente).length - journalEffectif(faits).reduce((s, l) => s + l.tetes, 0)
  if (enTrop <= 0) return
  const derniers = faits.fiches.filter((f, i) => !f.ajoutee && faits.fiches[i + 1]?.animalId !== f.animalId)
  derniers.sort((a, b) => Number(b.presente) - Number(a.presente) || (a.entree < b.entree ? 1 : -1))
  for (const f of derniers.slice(0, enTrop)) {
    if (f.passageId) await tx.historiqueLotAnimal.update({ where: { id: f.passageId }, data: { enPlus: true } })
    else await tx.historiqueLotAnimal.create({ data: { userId, animalId: f.animalId!, lotId, dateDebut: new Date(f.entree), enPlus: true, motif: REPRISE } })
  }
}

const refuserLotClos = (lot: LotDate) => { if (lot.statut !== 'actif') throw new ErreurElevage('Ce lot est clos : réactivez-le avant de corriger son effectif.') }
async function lotOuvert(tx: Db, userId: string, lotId: number): Promise<LotDate> {
  await verrouillerLots(tx, userId, [lotId])
  const lot = await lireFaits(tx, userId, lotId)
  refuserLotClos(lot)
  return lot
}

/** Têtes sans fiche que l'on peut encore retirer d'un lot un jour donné : retrouvée après un comptage, une sortie d'avant lui ne se mesure pas aux têtes d'aujourd'hui. */
export async function tetesSortablesLe(tx: Db, userId: string, lotId: number, date: Date): Promise<number> {
  const { faits } = await lireFaits(tx, userId, lotId), jour = jourDe(date)!
  return tetesRetirables(faits, jour, [todayLocalISO(), jour].sort()[1])
}

/**
 * Têtes d'un lot un jour passé, borne haute : de quoi juger une saisie en retard.
 * `null` : le jour même, ou un lot qui n'était pas là.
 */
export async function tetesDuLotLe(userId: string, lotId: number, date: Date, db: Db = prisma): Promise<number | null> {
  const jour = jourDe(date)!, aujourdhui = todayLocalISO()
  if (jour >= aujourdhui) return null
  const { lots: [lot] } = await chargerFaitsLots(userId, db, [lotId])
  return (lot && effectifAuJour(lot.faits, jour, aujourdhui)?.maximum) ?? null
}

const effectifActuel = async (tx: Db, userId: string, lotId: number) => {
  const { faits } = await lireFaits(tx, userId, lotId), jour = [todayLocalISO(), faits.arrivee].sort()[1]
  return effectifAuJour(faits, jour, jour)!
}

const annuler = (tx: Db, id: string, auteur: string | null, motif: string) => tx.mouvementEffectifLot.update({ where: { id }, data: { annuleLe: new Date(), annulePar: auteur, annuleMotif: motif } })

type Comptage = Extract<MouvementDemande, { nature: 'comptage' }>
const horsDuLot = (faits: LotDate['faits']) => new ErreurElevage(`Ce lot est arrivé le ${jourAffiche(faits.arrivee)}. Choisissez une date à partir de ce jour.`, 400, 'DATE', { champ: 'date' })

/** Un comptage, sous le verrou de son lot, d'après ce qui y est déjà noté. */
async function ecrireComptage(tx: Db, userId: string, auteur: string | null, lotId: number, lus: LotDate['faits'], { date, compte, motif }: Omit<Comptage, 'nature'>): Promise<void> {
  // Recompter le jour même remplace le comptage : deux points fixes un même jour se contredisent.
  const precedent = lus.mouvements.find((m) => m.compte != null && m.jour === date)
  if (precedent?.compte === compte && !motif) return
  if (precedent) await annuler(tx, precedent.id!, auteur, 'Remplacé par un nouveau comptage')
  const faits = precedent ? (await lireFaits(tx, userId, lotId)).faits : lus
  const aujourdhui = [todayLocalISO(), date].sort()[1], alors = effectifAuJour(faits, date, aujourdhui)
  if (!alors) throw horsDuLot(faits)
  if (compte < alors.nominatifs) throw new ErreurElevage(`${alors.nominatifs} animaux avaient leur fiche dans ce lot à cette date. Notez d’abord la sortie des absents sur leur fiche.`, 409)
  const manque = -ecartComptage(alors, compte), limite = tetesRetirables(faits, date, aujourdhui)
  if (manque > limite) throw new ErreurElevage(`Il n’est resté que ${limite} tête${limite > 1 ? 's' : ''} sans fiche ensuite : cet écart de ${manque} n’y tient pas. Vérifiez les sorties notées depuis.`, 409)
  // Les comptages d'après n'y changent rien : s'ils sont annulés, celui-ci doit savoir ce qu'il laisse en doute.
  const sansSuite = effectifAuJour({ ...faits, mouvements: faits.mouvements.filter((m) => m.compte == null || m.jour < date) }, date, aujourdhui)!
  // `tetesPresentes` retire du doute les sorties datées depuis : celles déjà notées ne doivent pas l'être deux fois.
  const datees = faits.mouvements.reduce((s, m) => s + (m.dejaRetiree && m.jour > date ? -m.quantite : 0), 0)
  // Ce qui est déjà noté ce jour-là est compris dans le nombre compté ; ce qui se notera ensuite vient après, sauf si on le dit.
  // Une naissance, un abattage ou une entrée le montrent par leur heure de saisie ; la sortie d'une fiche n'en garde pas.
  const jour = new Date(date), sorties = faits.fiches.filter((f) => !f.presente && f.comptee && f.sortie === date)
  if (sorties.length > 0) {
    await tx.historiqueLotAnimal.updateMany({ where: { id: { in: sorties.flatMap((f) => f.passageId ?? []) } }, data: { sortieComptee: jour } })
    for (const f of sorties) if (!f.passageId) await tx.historiqueLotAnimal.create({ data: { userId, animalId: f.animalId!, lotId, dateDebut: new Date(f.entree), sortieComptee: jour, motif: REPRISE } })
  }
  await tx.mouvementEffectifLot.updateMany({ where: { userId, lotId, date: jour, ...VIVANT }, data: { avantComptage: true } })
  await tx.mouvementEffectifLot.create({ data: { userId, lotId, date: jour, nature: 'comptage', motif: motif || 'Comptage conforme', auteur, quantite: 0, compte, sansDate: sansDateApresComptage(sansSuite, compte, date < aujourdhui) + datees } })
}

/** Entrée, sortie ou comptage d'un lot : une ligne au journal. Le compteur suit les têtes ; un comptage n'y touche pas, le journal repart de lui. */
export async function noterMouvementEffectif(userId: string, auteur: string | null, lotId: number, demande: MouvementDemande): Promise<EffectifAuJour> {
  return prisma.$transaction(async (tx) => {
    const { faits } = await lotOuvert(tx, userId, lotId)
    const { date } = demande
    if (dansLeFutur(date)) throw new ErreurElevage('Cette date est dans le futur. Indiquez le jour où c’est arrivé.', 400, 'DATE', { champ: 'date' })
    // Fuseau en avance sur Paris : « aujourd'hui » est le jour de l'éleveur.
    const aujourdhui = [todayLocalISO(), date].sort()[1]
    if (demande.nature === 'comptage') await ecrireComptage(tx, userId, auteur, lotId, faits, demande)
    else {
      const alors = effectifAuJour(faits, date, aujourdhui)
      if (!alors) throw horsDuLot(faits)
      const avantComptage = demande.avantComptage === true && faits.mouvements.some((m) => m.compte != null && m.jour === date)
      const entree = estEntree(demande.nature), quantite = entree ? demande.quantite : -demande.quantite
      // Datée d'avant un comptage, elle y est déjà comprise : rien d'autre à dater.
      const dejaRetiree = !entree && demande.dejaRetiree === true && alors.sansDate > 0
      if (entree) await noterFichesEnTrop(tx, userId, lotId)
      else {
        const limite = dejaRetiree ? alors.sansDate : tetesRetirables(faits, date, aujourdhui, avantComptage)
        if (demande.quantite > limite) {
          throw new ErreurElevage(dejaRetiree
            ? `Il n’y a que ${limite} sortie${limite > 1 ? 's' : ''} sans date dans ce lot.`
            : `Ce lot n’a que ${formatNombre(limite)} tête${limite > 1 ? 's' : ''} sans fiche à cette date ou ensuite. Un animal qui a sa fiche se sort depuis sa fiche.`, 409, 'QUANTITE', { champ: 'quantite' })
        }
      }
      await tx.mouvementEffectifLot.create({ data: { userId, lotId, date: new Date(date), nature: demande.nature, motif: demande.motif || null, auteur, quantite, dejaRetiree, avantComptage } })
      if (!dejaRetiree) await deplacerCompteur(tx, lotId, quantite)
    }
    return effectifActuel(tx, userId, lotId)
  })
}

const cleDeclaration = (m: { id: string; quantite: number }) => `mouvement-effectif:${m.id}:${m.quantite > 0 ? 'ENTREE' : 'SORTIE'}`

/** Préciser un mouvement (avec qui, pourquoi) ou l'annuler ; annulé, il quitte les registres et reste sur la fiche du lot. */
export async function corrigerMouvementEffectif(userId: string, auteur: string | null, lotId: number, demande: CorrectionMouvement): Promise<EffectifAuJour> {
  return prisma.$transaction(async (tx) => {
    const { faits } = await lotOuvert(tx, userId, lotId)
    const m = await tx.mouvementEffectifLot.findFirst({ where: { id: demande.mouvementId, userId, lotId } })
    if (!m) throw new ErreurElevage('Mouvement introuvable. Rechargez la page.', 404)
    if (m.annuleLe) throw new ErreurElevage('Ce mouvement est déjà annulé. Rechargez la page.')
    if (demande.geste === 'preciser') {
      await tx.mouvementEffectifLot.update({ where: { id: m.id }, data: { motif: demande.motif || null } })
      return effectifActuel(tx, userId, lotId)
    }
    const jour = jourDe(m.date)!, limite = tetesRetirables(faits, jour, [todayLocalISO(), jour].sort()[1], m.avantComptage)
    // Un comptage a pu ajouter des têtes lui aussi : ce sont celles que son annulation retire.
    const ajoutees = journalEffectif(faits).find((l) => l.mouvement?.id === m.id)?.tetes ?? 0
    if (ajoutees > limite) throw new ErreurElevage(`${LIBELLES_NATURE[m.nature]} de ${formatNombre(ajoutees)} : il n’est resté que ${formatNombre(limite)} tête${limite > 1 ? 's' : ''} sans fiche ensuite. Annulez d’abord les sorties notées depuis.`)
    if (NATURES_DECLAREES.includes(m.nature) && !demande.confirmerDeclare) {
      const suivi = await tx.declarationReglementaireSuivi.findUnique({ where: { userId_declarationKey: { userId, declarationKey: cleDeclaration(m) } }, select: { statut: true } })
      if (suivi && ['TRANSMISE', 'ACCEPTEE'].includes(suivi.statut)) throw new ErreurElevage('Ce mouvement est déjà déclaré. L’annuler ici ne le retire pas auprès de l’organisme : demandez-lui aussi la rectification.', 422, 'MOUVEMENT_DECLARE')
    }
    await annuler(tx, m.id, auteur, demande.motif)
    if (!m.dejaRetiree) await deplacerCompteur(tx, lotId, -m.quantite)
    return effectifActuel(tx, userId, lotId)
  })
}

/** Mouvements annulés d'un lot, avec leur motif : lisibles, sans effet. */
export const chargerMouvementsAnnules = async (userId: string, lotId: number) =>
  (await prisma.mouvementEffectifLot.findMany({ where: { userId, lotId, annuleLe: { not: null } }, orderBy: { annuleLe: 'desc' }, select: { id: true, date: true, nature: true, quantite: true, compte: true, motif: true, annuleLe: true, annulePar: true, annuleMotif: true } }))
    .map(({ date, annuleLe, ...m }) => ({ ...m, jour: jourDe(date)!, annuleLe: annuleLe!.toISOString() }))

const SELECT_REGISTRE = { id: true, date: true, nature: true, quantite: true, compte: true, motif: true, lot: { select: { id: true, nom: true, especeAnimale: { select: { id: true, nom: true, filiere: true, categorieReglementaire: true } } } } } as const

/** Entrées et sorties notées en nombre une année donnée, pour les registres. Un comptage y entre pour son écart, sauf s'il est conforme. */
export async function mouvementsEffectifRegistre(userId: string, annee: number) {
  const lus = await prisma.mouvementEffectifLot.findMany({
    where: { userId, ...VIVANT, date: { gte: new Date(Date.UTC(annee, 0, 1)), lt: new Date(Date.UTC(annee + 1, 0, 1)) } },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }], select: SELECT_REGISTRE,
  })
  const comptes = [...new Set(lus.filter((m) => m.compte !== null).map((m) => m.lot.id))]
  const ecarts = new Map(comptes.length === 0 ? [] : (await chargerFaitsLots(userId, undefined, comptes)).lots.flatMap(({ faits }) => journalEffectif(faits).flatMap((l) => (l.mouvement ? [[l.mouvement.id, l.tetes] as const] : []))))
  return lus.map((m) => ({ ...m, quantite: m.compte === null ? m.quantite : ecarts.get(m.id) ?? 0 })).filter((m) => m.quantite !== 0).map((m) => ({ id: m.id, precision: m.motif, filiere: m.lot.especeAnimale.filiere, categorie: m.lot.especeAnimale.categorieReglementaire, date: m.date, nature: m.nature, quantite: m.quantite, lotId: m.lot.id, lot: nomLot(m.lot), especeId: m.lot.especeAnimale.id, espece: m.lot.especeAnimale.nom, motif: [LIBELLES_NATURE[m.nature] ?? m.nature, m.motif].filter(Boolean).join(' : ') }))
}

/**
 * Morts notées en nombre dans l'année, et têtes sans fiche des lots concernés :
 * seuls ces lots entrent au dénominateur du taux, les autres n'ont jamais noté
 * leurs pertes et le dilueraient.
 */
export async function mortalitesLots(userId: string, annee: number, filiere?: string | null) {
  const morts = (await mouvementsEffectifRegistre(userId, annee)).filter((m) => m.nature === 'mort' && (!filiere || m.filiere === filiere)).map((m) => ({ ...m, quantite: -m.quantite }))
  const ids = [...new Set(morts.map((m) => m.lotId))]
  if (ids.length === 0) return { morts, tetes: 0, presentes: 0 }
  const tetes = morts.reduce((s, m) => s + m.quantite, 0), fin = finAnneePassee(annee)
  // Les têtes d'aujourd'hui, arrivées ou parties depuis, ne disent rien d'une année passée.
  if (fin) return { morts, tetes, presentes: (await chargerCheptelAuJour(userId, fin)).lots.reduce((s, l) => s + (ids.includes(l.id) ? l.collectif : 0), 0) }
  const lots = await prisma.lotAnimaux.findMany({ where: { userId, id: { in: ids }, statut: 'actif' }, select: { id: true, quantiteInitiale: true, quantiteActuelle: true } })
  const effectifs = await reconstituerEffectifsLots(userId, lots)
  return { morts, tetes, presentes: [...effectifs.values()].reduce((s, e) => s + e.effectifCollectif, 0) }
}

/** Fige le cheptel d'un jour : ce que Gleba calcule, ce qui a été compté, et les écarts. */
export async function figerInventaire(userId: string, auteur: string | null, demande: InventaireDemande): Promise<{ id: string }> {
  const { date } = demande
  if (dansLeFutur(date)) throw new ErreurElevage('Un inventaire ne peut pas être daté dans le futur.', 400, 'DATE', { champ: 'date' })
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM lots_animaux WHERE user_id = ${userId} ORDER BY id FOR NO KEY UPDATE`
    const { lots, animaux, total } = await chargerCheptelAuJour(userId, date, tx)
    const comptes = new Map(demande.comptages.map((c) => [c.lotId, c]))
    if ([...comptes.keys()].some((id) => !lots.some((l) => l.id === id))) throw new ErreurElevage('Un des lots comptés n’est plus présent à cette date. Rechargez la page.')
    const contenu: ContenuInventaire = {
      version: 1, date, animaux, total,
      lots: lots.filter((l) => l.maximum > 0 || comptes.has(l.id)).map((l) => {
        const c = comptes.get(l.id), ecart = c ? ecartComptage(l, c.compte) : null
        if (ecart && !c?.motif) throw new ErreurElevage(`Expliquez l’écart de ${l.nom} : ${c!.compte} comptées pour ${l.maximum > l.effectif ? `${l.effectif} à ${l.maximum}` : l.effectif} attendues.`, 400, 'MOTIF', { lotId: l.id })
        return { id: l.id, nom: l.nom, espece: l.espece, effectif: l.effectif, maximum: l.maximum, nominatifs: l.nominatifs, compte: c?.compte ?? null, ecart, motif: c?.motif || null, avertissements: l.avertissements, lignes: l.lignes }
      }),
    }
    // Conforme ou non, un comptage fait foi pour la suite.
    const aNoter = [...comptes.values()].filter((c) => c.corriger)
    for (const lot of aNoter.length > 0 ? (await chargerFaitsLots(userId, tx, aNoter.map((c) => c.lotId))).lots : []) {
      refuserLotClos(lot)
      const c = comptes.get(lot.id)!
      await ecrireComptage(tx, userId, auteur, lot.id, lot.faits, { date, compte: c.compte, motif: c.motif ?? '' })
    }
    return tx.inventaireCheptel.create({
      data: { userId, date: new Date(date), contenu: contenu as unknown as Prisma.InputJsonValue, empreinte: empreinteDeclaration(contenu), remarque: demande.remarque || null, auteur },
      select: { id: true },
    })
  }, { timeout: 30_000 })
}
