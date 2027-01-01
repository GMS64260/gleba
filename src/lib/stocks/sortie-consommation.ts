/**
 * Sortie de stock saisie dans Consommations, par l'assistant ou le MCP : une
 * seule règle pour les trois (modèle de stock unique, lot 2, 2026-11-24).
 *
 * La consommation est l'en-tête de la sortie (espèce, quantité, jour,
 * destination, prix, note) ; les lots qu'elle a pris lui restent rattachés
 * (`sortirParLots`) et reviennent en stock si elle est annulée.
 *
 * Modèle de stock unique, L4.1 (2026-11-24) : une sortie que les lots libres
 * ne couvrent pas entièrement est REFUSÉE (409). Le stock d'une espèce est la
 * somme de ses lots (L4.2) : une part « hors lots » le ferait mentir.
 *
 * Une vente ne passe pas par ici : elle crée une recette et, au besoin, une
 * facture, depuis le lot vendu (Récoltes > Stock) ou un bon de livraison.
 */
import prisma from '@/lib/prisma'
import { dateIsoFacture } from '@/lib/facture-regles'
import { instantSortie, jourSortie, lendemain } from '@/lib/recolte/sortie-lot'
import { estAuMillieme } from '@/lib/stocks/milliemes'
import { preparerSortieStock } from '@/lib/stocks/sortie-stock'
import { rendreLotsConsommation, sortirParLots, type LotSorti, type SortieParLots } from '@/lib/stocks/sortie-lots'
import { verrouillerStockCommercial, verrouillerStockNetRecolte } from '@/lib/stocks/verrou-commercial'
import { gardesDeLEspece, quantitesGardees, questionCaissesEntamees, rendreAPreparer } from '@/lib/commandes/mis-de-cote'
import { verrouillerAffectations } from '@/lib/commandes/service'
import { CODE_STOCK_MIS_DE_COTE } from '@/lib/elevage/lait-indisponible'
import type { StatutSortieRecolte } from '@/lib/validations/recolte'
import { libelleUniteQuantite, type UniteQuantite } from '@/lib/recolte/projection'
import { invalidateKpi } from '@/lib/kpi/cache'
import { avertissementSaisieComptee, chargerDatesComptage } from '@/lib/stocks/avertissement-comptage'
import { chargerVerdictsDarLegumes } from '@/lib/recolte/dar'
import { INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { CODE_RECOLTE_PERIMEE, jourPeremptionFr } from '@/lib/recolte/peremption'
import { CODE_DAR_A_CONFIRMER, avecTrace, messageDarAConfirmer, traceSortieSousDar, vueDelais } from '@/lib/recolte/sortie-sous-dar'
import type { TraitementDarEnCours, VerdictDarLot } from '@/lib/phyto/delai-avant-recolte'
import type { Prisma } from '@prisma/client'

/** Destination « Vente » du référentiel : refusée ici, voir `MESSAGE_VENTE_PAR_LOT`. */
export const DESTINATION_VENTE = 'Vente'

/** Une sortie dépasse ce que les lots libres de l'espèce peuvent céder. */
class StockLotsInsuffisant extends Error {
  constructor(readonly disponible: number, readonly retenu = 0, readonly revenuApres = 0) {
    super('STOCK_LOTS_INSUFFISANT')
  }
}

function messageStockLotsInsuffisant({ disponible, retenu, revenuApres }: StockLotsInsuffisant, unite: UniteQuantite, lotDesigne: boolean): string {
  const texte = (n: number) => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 3 })} ${libelleUniteQuantite(unite, n)}`
  const q = texte(disponible)
  // Le stock affiché aujourd'hui est plus grand : un retour l'a rempli depuis.
  const revenu = revenuApres > 0 ? ` ${texte(revenuApres)} ${revenuApres > 1 ? 'sont revenus' : 'est revenu'} en stock après cette date : indiquez le jour réel de la sortie.` : ''
  if (lotDesigne) return `Il ne reste que ${q} à sortir de ce lot à cette date, hors part réservée au marché.${revenu}`
  // Conseiller de recompter ferait naître un stock fantôme : le lot est là, mais retenu.
  if (retenu > 0) return `Stock insuffisant : ${q} ${disponible > 1 ? 'peuvent' : 'peut'} sortir à cette date, et ${texte(retenu)} ${retenu > 1 ? 'sont retenus' : 'est retenu'} par un lot bloqué. Pour détruire ce lot, notez sa perte dans Récoltes > Stock.`
  return `Stock insuffisant dans les lots de récolte : ${disponible > 1 ? `${q} peuvent sortir` : `${q} peut sortir`} à cette date `
    + '(lots en stock récoltés au plus tard ce jour, hors part réservée au marché). '
    + (revenu.trim() || 'Si le stock réel est plus grand, enregistrez la récolte manquante, ou recomptez le stock puis saisissez la sortie au jour du comptage ou après.')
}

type DelaisDesLots = { ids: number[]; verdict: Pick<VerdictDarLot, 'blocages' | 'traitements'> }

/** Un don ou une consommation prend un lot pesé pendant un délai avant récolte : à confirmer. */
class DarAConfirmer extends Error {
  constructor(readonly delais: DelaisDesLots) {
    super(CODE_DAR_A_CONFIRMER)
  }
}

/**
 * Parmi les lots qu'une sortie vient de prendre, ceux pesés pendant un délai
 * avant récolte, et les traitements en cause. Même verdict que la mise en
 * vente et que le don depuis Récoltes > Stock (`sortie-sous-dar.ts`) : la
 * sortie saisie ici prenait ces lots sans un mot (contre-relecture du
 * 2026-12-31). Un lot bloqué à la main n'est jamais pris, il n'est pas jugé ici.
 */
async function delaisDesLotsSortis(tx: Prisma.TransactionClient, userId: string, ids: number[]): Promise<DelaisDesLots | null> {
  if (!ids.length) return null
  const lots = await tx.recolte.findMany({
    where: { userId, id: { in: ids } },
    select: { id: true, cultureId: true, date: true, culture: { select: { plancheId: true, planche: { select: { parcelleGeoId: true } } } } },
  })
  const verdicts = await chargerVerdictsDarLegumes(tx, userId, lots.map((l) => ({
    id: l.id, cultureId: l.cultureId, plancheId: l.culture?.plancheId ?? null, parcelleId: l.culture?.planche?.parcelleGeoId ?? null, date: l.date,
  })))
  const sousDelai = [...verdicts].filter(([, v]) => v.traitements.length > 0)
  if (!sousDelai.length) return null
  const traitements = new Map<string, TraitementDarEnCours>()
  const blocages = new Set<string>()
  for (const [, v] of sousDelai) {
    for (const t of v.traitements) traitements.set(`${t.produit}|${t.dateTraitement}|${t.finDelai}`, t)
    for (const message of v.blocages) if (message !== v.retrait) blocages.add(message)
  }
  return { ids: sousDelai.map(([id]) => id), verdict: { blocages: [...blocages], traitements: [...traitements.values()] } }
}

export const MESSAGE_VENTE_PAR_LOT =
  'Une vente se saisit depuis Récoltes > Stock (bouton Vendre) ou par un bon de livraison : elle y crée la recette et, au besoin, la facture. Consommations enregistre les pertes, les dons et la consommation personnelle.'

/** Statut que prennent les lots sortis, selon la destination choisie. */
const STATUT_PAR_DESTINATION: Record<string, StatutSortieRecolte> = {
  Consommation: 'consomme',
  Conservation: 'consomme',
  Don: 'don',
  Pertes: 'perte',
}

export function statutSortieDestination(destinationId: string | null | undefined): StatutSortieRecolte {
  return (destinationId && STATUT_PAR_DESTINATION[destinationId]) || 'consomme'
}

type LotsPerimes = SortieParLots['perimes']

/** Un don ou une consommation prendrait un lot hors date, faute de lots encore à date : à confirmer. */
class LotsHorsDate extends Error {
  constructor(readonly perimes: LotsPerimes, readonly aDateLaisse: number) { super(CODE_RECOLTE_PERIMEE) }
}

/** Les lots hors date montrés avec la question : la confirmation ne vaut que pour eux et ces quantités. */
function vuePeremption(perimes: LotsPerimes): string {
  const texte = perimes.map((l) => `${l.id}:${l.quantite}`).sort().join('|')
  let condense = 5381
  for (let i = 0; i < texte.length; i++) condense = ((condense << 5) + condense + texte.charCodeAt(i)) | 0
  return `${perimes.length}:${(condense >>> 0).toString(36)}`
}

function messageLotsHorsDate({ perimes, aDateLaisse }: LotsHorsDate, statut: StatutSortieRecolte, unite: UniteQuantite): string {
  const texte = (n: number) => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 3 })} ${libelleUniteQuantite(unite, n)}`
  const nommes = perimes.slice(0, 3).map((l) => `${texte(l.quantite)} du lot récolté le ${jourPeremptionFr(dateIsoFacture(l.recolte))}, à écouler avant le ${jourPeremptionFr(l.peremption)}`)
  const autres = perimes.length - nommes.length
  // Du stock à date reste : une commande l'attend, et la sortie ménage les caisses avant le hors date.
  const cause = aDateLaisse > 0 ? `${texte(aDateLaisse)} encore à date ${aDateLaisse >= 2 ? 'sont gardés' : 'est gardé'} pour une commande` : 'Les lots encore à date ne suffisent pas'
  return `${cause} : cette sortie prendrait ${nommes.join(' ; ')}${autres > 0 ? ` ; et ${autres} autre${autres > 1 ? 's' : ''} lot${autres > 1 ? 's' : ''} hors date` : ''}. `
    + `Confirmez si ce sont bien ces légumes qui ont été ${statut === 'don' ? 'donnés' : 'consommés'}. S’ils ont été jetés, enregistrez plutôt la sortie en « Pertes ».`
    + (aDateLaisse > 0 ? ' Pour sortir ceux de la commande, retirez-les d’abord de sa préparation.' : '')
}

/** La sortie a pris les lots à date et en laisse d'autres, hors date : dit après coup, la sortie est enregistrée. */
const avertissementHorsDate = ({ quantite, liee }: SortieParLots['perimesLaisses'], unite: UniteQuantite): string =>
  `Prise dans les lots encore à date : il reste ${quantite.toLocaleString('fr-FR', { maximumFractionDigits: 3 })} ${libelleUniteQuantite(unite, quantite)} hors date en stock. `
    // Un lot lié à un bon ou une facture ne se donne pas depuis sa ligne : seule sa perte s'y note.
    + (quantite - liee > 1e-6 ? 'Si c’est ce lot qui est sorti, annulez cette sortie et saisissez-la sur sa ligne dans Récoltes > Stock ; s’il est jeté, notez sa perte.' : 'S’il est jeté, notez sa perte dans Récoltes > Stock.')

export type SaisieSortieConsommation = {
  especeId: string
  quantite: number
  /** Unité affichée à la saisie : confrontée à celle du stock. */
  unite?: UniteQuantite | null
  /** Jour de la sortie ; absent = aujourd'hui. */
  date?: Date | null
  destinationId?: string | null
  prix?: number | null
  notes?: string | null
  /** Lot de récolte désigné, pour une perte seulement. */
  recolteId?: number | null
  /** Don ou consommation d'un lot pesé pendant un délai avant récolte : la décision est confirmée. */
  confirmerDar?: boolean
  /** Prendre dans une caisse préparée pour une commande : répondu en connaissance de cause. */
  confirmerMisDeCote?: boolean
  /** Empreinte des délais montrés avec le refus (`vueDelais`) : la confirmation ne vaut que pour eux. */
  darVu?: string
  /** Don ou consommation qui prend un lot hors date, faute de lots à date : la décision est confirmée. */
  confirmerPeremption?: boolean
  /** Empreinte des lots hors date montrés avec la question (`vuePeremption`). */
  peremptionVue?: string
}

export type ResultatSortieConsommation =
  | {
      ok: true
      consommationId: number
      especeId: string
      nom: string
      unite: UniteQuantite
      quantite: number
      couvert: number
      lots: LotSorti[]
      /** Sortie datée du jour du dernier comptage de l'espèce ou d'avant : il l'a peut-être déjà comptée. */
      avertissementComptage?: string
      /** Lots hors date laissés en stock par un don ou une consommation. */
      avertissementPeremption?: string
    }
  | { ok: false; status: 400 | 404 | 409 | 422; error: string; champ?: string; code?: typeof CODE_DAR_A_CONFIRMER | typeof CODE_STOCK_MIS_DE_COTE | typeof CODE_RECOLTE_PERIMEE; traitements?: TraitementDarEnCours[]; darVu?: string; peremptionVue?: string }

/** La sortie prend dans une caisse préparée : elle se confirme, et rien n'est écrit d'ici là. */
class SortieSousUneCaisse extends Error {}

export async function enregistrerSortieConsommation(
  userId: string,
  saisie: SaisieSortieConsommation,
  maintenant: Date = new Date(),
): Promise<ResultatSortieConsommation> {
  if (saisie.destinationId === DESTINATION_VENTE) {
    return { ok: false, status: 409, error: MESSAGE_VENTE_PAR_LOT, champ: 'destinationId' }
  }
  if (saisie.destinationId) {
    const destination = await prisma.destination.findUnique({ where: { id: saisie.destinationId }, select: { id: true } })
    if (!destination) return { ok: false, status: 400, error: 'Destination inconnue.', champ: 'destinationId' }
  }
  if (saisie.recolteId != null && statutSortieDestination(saisie.destinationId) !== 'perte') {
    return { ok: false, status: 400, error: 'Un lot ne se désigne que pour noter sa perte.', champ: 'recolteId' }
  }
  const preparation = await preparerSortieStock(userId, saisie)
  if (!preparation.ok) return { ok: false, status: preparation.status, error: preparation.error }
  if (preparation.unite === 'kg' && !estAuMillieme(saisie.quantite)) {
    return { ok: false, status: 400, error: 'Données invalides — quantite : trois décimales au plus.', champ: 'quantite' }
  }
  // Jour de la sortie au jour civil ; un jour de marge pour l'Outre-mer de l'Est.
  const aujourdhui = dateIsoFacture(maintenant)
  const jour = saisie.date ? jourSortie(saisie.date) : aujourdhui
  if (jour > lendemain(aujourdhui)) {
    return { ok: false, status: 400, error: 'Une sortie réelle ne peut pas être datée dans le futur.', champ: 'date' }
  }
  const date = instantSortie(jour, maintenant)
  const statut = statutSortieDestination(saisie.destinationId)

  const resultat = await prisma.$transaction(async (tx) => {
    // Même verrou que l'enregistrement d'une préparation, pris avant celui du stock comme elle le fait.
    await verrouillerAffectations(tx, userId)
    await verrouillerStockCommercial(tx, userId)
    await verrouillerStockNetRecolte(tx, userId, preparation.especeId)
    const gardes = await gardesDeLEspece(tx, userId, preparation.especeId)
    // En-tête d'abord : les lots pris lui sont rattachés.
    const consommation = await tx.consommation.create({
      data: {
        userId,
        especeId: preparation.especeId,
        unite: preparation.unite,
        quantite: saisie.quantite,
        date,
        destinationId: saisie.destinationId || null,
        prix: saisie.prix ?? null,
        notes: saisie.notes || null,
      },
      select: { id: true },
    })
    const parLots = await sortirParLots(tx, userId, {
      especeId: preparation.especeId,
      unite: preparation.unite,
      quantite: saisie.quantite,
      date,
      statut,
      consommationId: consommation.id,
      lotId: saisie.recolteId,
      gardes: quantitesGardees(gardes),
      perimesEnDernier: statut !== 'perte',
    })
    // Tout ou rien : la transaction annule la consommation et les lots déjà pris.
    if (parLots.horsLots > 0) throw new StockLotsInsuffisant(parLots.couvert, parLots.retenu, parLots.revenuApres)
    // Ce qu'une commande attend se prend en dernier, et se confirme (fiche du 2027-01-01).
    const atteinte = questionCaissesEntamees(gardes, parLots.entames, 'cette sortie')
    if (atteinte && saisie.confirmerMisDeCote !== true) throw new SortieSousUneCaisse(atteinte.question)
    if (atteinte) await rendreAPreparer(tx, userId, atteinte.caisses.ids)
    // Hors date, faute de mieux : la personne dit si c'est bien ce lot qui est sorti (fiche du 2027-01-01).
    if (statut !== 'perte' && parLots.perimes.length > 0
      && (saisie.confirmerPeremption !== true || saisie.peremptionVue !== vuePeremption(parLots.perimes))) throw new LotsHorsDate(parLots.perimes, parLots.aDateLaisse)
    // Don ou consommation : un lot pris pendant un délai avant récolte se confirme, et la confirmation
    // reste écrite sur la sortie et sur les lots concernés. Une perte se note sans cela.
    if (statut === 'don' || statut === 'consomme') {
      const delais = await delaisDesLotsSortis(tx, userId, parLots.lots.map((l) => l.id))
      if (delais) {
        // La confirmation vaut pour les délais montrés : d'autres lots pris entre-temps, elle se redemande.
        if (saisie.confirmerDar !== true || saisie.darVu !== vueDelais(delais.verdict)) throw new DarAConfirmer(delais)
        const trace = traceSortieSousDar(statut, delais.verdict, maintenant)
        await tx.consommation.update({ where: { id: consommation.id }, data: { notes: avecTrace(saisie.notes || null, trace, 2000) } })
        // La part sortie d'un lot porte la trace ; un lot lié à un document sort par le journal, sa fiche n'est pas la sortie.
        const lignes = await tx.recolte.findMany({ where: { userId, id: { in: delais.ids }, consommationId: consommation.id }, select: { id: true, notes: true } })
        // `notes` est un champ de la fiche : sa version avance, une fiche restée ouverte ne l'écrase pas.
        for (const ligne of lignes) await tx.recolte.update({ where: { id: ligne.id }, data: { notes: avecTrace(ligne.notes, trace), ...INCREMENT_VERSION } })
      }
    }
    return { consommationId: consommation.id, couvert: parLots.couvert, lots: parLots.lots, perimesLaisses: statut !== 'perte' && parLots.perimes.length === 0 ? parLots.perimesLaisses : null }
  }).catch((erreur: unknown) => {
    if (erreur instanceof StockLotsInsuffisant || erreur instanceof DarAConfirmer || erreur instanceof SortieSousUneCaisse || erreur instanceof LotsHorsDate) return erreur
    throw erreur
  })
  if (resultat instanceof SortieSousUneCaisse) return { ok: false, status: 422, code: CODE_STOCK_MIS_DE_COTE, error: resultat.message }
  if (resultat instanceof LotsHorsDate) {
    return { ok: false, status: 422, code: CODE_RECOLTE_PERIMEE, peremptionVue: vuePeremption(resultat.perimes), error: messageLotsHorsDate(resultat, statut, preparation.unite) }
  }
  if (resultat instanceof DarAConfirmer) {
    return {
      ok: false, status: 409, code: CODE_DAR_A_CONFIRMER, traitements: resultat.delais.verdict.traitements, darVu: vueDelais(resultat.delais.verdict),
      error: messageDarAConfirmer(statut === 'don' ? 'don' : 'consomme', resultat.delais.verdict, saisie.recolteId != null ? 'lot' : 'stock'),
    }
  }
  if (resultat instanceof StockLotsInsuffisant) {
    return { ok: false, status: 409, error: messageStockLotsInsuffisant(resultat, preparation.unite, saisie.recolteId != null), champ: 'quantite' }
  }
  invalidateKpi(userId)
  // Décision B du 2026-11-25 : signalé, jamais refusé (`avertissement-comptage`).
  // Lecture ratée : la sortie est déjà enregistrée, on tait l'avertissement.
  const comptage = (await chargerDatesComptage(prisma, userId, [preparation.especeId]).catch(() => new Map<string, Date>())).get(preparation.especeId)
  const avertissementComptage = avertissementSaisieComptee('sortie', { date, nomEspece: preparation.nom }, comptage)
  const { perimesLaisses, ...sortie } = resultat
  return {
    ok: true,
    especeId: preparation.especeId,
    nom: preparation.nom,
    unite: preparation.unite,
    quantite: saisie.quantite,
    ...sortie,
    ...(avertissementComptage ? { avertissementComptage } : {}),
    ...(perimesLaisses && perimesLaisses.quantite > 0 ? { avertissementPeremption: avertissementHorsDate(perimesLaisses, preparation.unite) } : {}),
  }
}

/** Annule une sortie : ses lots reviennent en stock, puis l'en-tête est supprimé. */
export async function annulerSortieConsommation(
  userId: string,
  consommationId: number,
): Promise<{ ok: true; lotsRendus: number } | { ok: false; status: 404; error: string }> {
  const resultat = await prisma.$transaction(async (tx) => {
    await verrouillerStockCommercial(tx, userId)
    const consommation = await tx.consommation.findFirst({ where: { id: consommationId, userId }, select: { id: true, especeId: true } })
    if (!consommation) return null
    await verrouillerStockNetRecolte(tx, userId, consommation.especeId)
    const lotsRendus = await rendreLotsConsommation(tx, userId, consommation.id)
    await tx.consommation.delete({ where: { id: consommation.id } })
    return lotsRendus
  })
  if (resultat === null) return { ok: false, status: 404, error: `Consommation #${consommationId} non trouvée` }
  invalidateKpi(userId)
  return { ok: true, lotsRendus: resultat }
}
