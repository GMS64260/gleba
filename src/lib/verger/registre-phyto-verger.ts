/**
 * Registre phytosanitaire du verger : traitements RÉALISÉS sur des arbres,
 * toutes années, toutes sources (observations de santé, opérations d'arbre,
 * interventions, arbres supprimés compris).
 *
 * L'écran assemblait lui-même cinq réponses : il comptait des traitements
 * encore planifiés, perdait ceux d'avant les 500 dernières interventions de
 * l'exploitation, et jugeait la complétude avec ses propres critères (fiches
 * du 2026-12-27). Une seule lecture, les critères du registre général.
 */
import prisma from '@/lib/prisma'
import { jourCivilStocke } from '@/lib/jour-civil'
import { apresDemain } from '@/lib/interventions/date-realisee'
import { METHODES_TRAITEMENT } from '@/lib/phyto/methodes'
import { LIBELLES_NATURE_PRODUIT, type NatureProduitDeclaree } from '@/lib/phyto/delai-avant-recolte'
import { numAMMValide } from '@/lib/tracabilite/amm'
import {
  METHODES_OBSERVATION_REGISTRE,
  champsManquantsRegistreObservation,
  libelleChampRegistre,
} from '@/lib/tracabilite/conformite-observation-phyto'
import { lireContexteRegistre } from '@/lib/tracabilite/contexte-registre'
import type { SourceRegistre } from '@/lib/tracabilite/historique-phyto'
import { surfaceRegistreM2 } from '@/lib/tracabilite/projection-phyto'
import { ammExigee, champsManquantsOperation, champsManquantsRegistre, classifierProduit } from '@/lib/tracabilite/registre-phyto'
import { champsManquantsSemences, typeUtilisation } from '@/lib/tracabilite/utilisation-semences'
import { cibleDe, SELECT_LOT_CIBLE } from './cible'
import { PREFIXE_ARBRE_SUPPRIME, arbreSupprimeDansNotes } from './preserver-traces-phyto'

export type FamilleMethode = 'chimique' | 'biologique' | 'mecanique' | 'autre'

export interface LigneRegistreVerger {
  source: SourceRegistre
  sourceId: number
  /** Jour civil « AAAA-MM-JJ ». */
  date: string
  arbre: string
  cible: string | null
  famille: FamilleMethode
  /** Identifiant de la méthode quand elle est connue, sinon null : `libelleMethode` le dit. */
  methode: string | null
  libelleMethode: string
  produit: string | null
  action: string | null
  numAMM: string | null
  dose: number | null
  uniteDose: string | null
  dar: number | null
  zntDistanceM: number | null
  zntRespectee: boolean | null
  /** Ce qui manque au dossier, selon le registre général. */
  manques: { cle: string; libelle: string }[]
}

const FAMILLES: Record<string, FamilleMethode> = {
  chimique_conventionnel: 'chimique', chimique_cuivre: 'chimique',
  biocontrole: 'biologique', biologique_purin: 'biologique', macro_organismes: 'biologique',
  mecanique_manuel: 'mecanique', prophylaxie: 'mecanique',
}
const METHODES_HISTORIQUES: Record<string, string> = { chimique: 'chimique_conventionnel', biologique: 'biologique_purin', mecanique: 'mecanique_manuel' }
/** Classification du référentiel ou nature déclarée qui désigne sans ambiguïté une méthode. */
const METHODE_DE_CLASSIFICATION: Record<string, string> = {
  'Chimique conventionnel': 'chimique_conventionnel', 'Chimique cuivré': 'chimique_cuivre', 'Biocontrôle': 'biocontrole',
  'Biologique (purin/décoction)': 'biologique_purin', 'Mécanique': 'mecanique_manuel', 'Mécanique/Manuel': 'mecanique_manuel', 'Prophylaxie': 'prophylaxie',
}
const CUIVRE = /bouillie\s*bordelaise|sulfate\s*de\s*cu|hydroxyde\s*de\s*cu|oxychlorure|cuivr[ée]/i

/**
 * Méthode affichée. Ce qui a été saisi prime ; un nom de produit ne suffit
 * jamais à dire « chimique conventionnel ». Seul le cuivre, suivi par un
 * plafond réglementaire, se reconnaît encore à son nom.
 */
export function methodeTraitementVerger(t: {
  methode?: string | null
  classification?: string | null
  sourceClassification?: 'referentiel' | 'declaree' | 'heuristique' | null
  natureProduit?: string | null
  geste?: string | null
  produit: string | null
  action: string | null
}): Pick<LigneRegistreVerger, 'methode' | 'famille' | 'libelleMethode'> {
  const connue = (slug: string) => ({
    methode: slug, famille: FAMILLES[slug] ?? ('autre' as const), libelleMethode: METHODES_TRAITEMENT.find((m) => m.slug === slug)?.label ?? slug,
  })
  if (t.methode) return connue(METHODES_HISTORIQUES[t.methode] ?? t.methode)
  if (t.classification && t.sourceClassification !== 'heuristique') {
    const slug = METHODE_DE_CLASSIFICATION[t.classification]
    if (slug) return connue(slug)
    return { methode: null, famille: t.classification === 'Substance de base / PNPP' ? 'biologique' : 'autre', libelleMethode: t.classification }
  }
  if (CUIVRE.test(`${t.produit ?? ''} ${t.action ?? ''}`)) return connue('chimique_cuivre')
  if (!t.produit && t.geste?.trim()) return connue('mecanique_manuel')
  const nature = t.natureProduit ? LIBELLES_NATURE_PRODUIT[t.natureProduit as NatureProduitDeclaree] : null
  return { methode: null, famille: 'autre', libelleMethode: nature ?? 'Méthode non précisée' }
}

const texte = (v: string | null | undefined) => v?.trim() || null

/** Toutes les lignes, la plus récente d'abord ; ordre total, donc pagination sans doublon ni oubli. */
export async function lignesRegistreVerger(userId: string): Promise<LigneRegistreVerger[]> {
  const [observations, operations, interventions] = await Promise.all([
    prisma.observationSante.findMany({
      where: {
        userId,
        OR: [
          { methodeTraitement: { in: [...METHODES_OBSERVATION_REGISTRE] } },
          { produit: { not: null } },
          { numAMM: { not: null } },
          { type: { in: ['maladie', 'ravageur'] }, OR: [{ traitement: { not: null } }, { methodeTraitement: { not: null } }] },
        ],
      },
      include: { arbre: { select: { id: true, nom: true } }, lotArbres: { select: SELECT_LOT_CIBLE } },
    }),
    prisma.operationArbre.findMany({
      where: { userId, type: 'traitement', fait: true, OR: [{ produit: { not: null } }, { description: { not: null } }] },
      include: { arbre: { select: { id: true, nom: true } }, lotArbres: { select: SELECT_LOT_CIBLE } },
    }),
    prisma.intervention.findMany({
      where: {
        userId, type: 'traitement_phyto', fait: true,
        OR: [{ arbreId: { not: null } }, { notes: { startsWith: PREFIXE_ARBRE_SUPPRIME } }],
      },
      include: { produitPhytoRef: { select: { classification: true, nomCommercial: true, amm: true } } },
    }),
  ])
  // `Intervention.arbreId` n'a pas de clé étrangère : noms relus dans le compte, arbres morts compris.
  const ids = [...new Set(interventions.flatMap((i) => (i.arbreId ? [i.arbreId] : [])))]
  const noms = new Map(
    (ids.length ? await prisma.arbre.findMany({ where: { userId, id: { in: ids } }, select: { id: true, nom: true } }) : []).map((a) => [a.id, a.nom]),
  )

  const lignes: LigneRegistreVerger[] = []
  const ajouter = (date: Date, cles: string[], ligne: Omit<LigneRegistreVerger, 'date' | 'manques'>) => {
    // Une ancienne ligne datée de l'avenir reste visible pour être corrigée ; elle n'est pas un traitement fait.
    const toutes = apresDemain(date) ? ['dateFuture', ...cles] : cles
    lignes.push({ ...ligne, date: jourCivilStocke(date) ?? '', manques: toutes.map((cle) => ({ cle, libelle: libelleChampRegistre(cle) })) })
  }

  for (const o of observations) {
    const produit = texte(o.produit), action = texte(o.traitement), numAMM = texte(o.numAMM)
    // Champs vides enregistrés « "" » par une ancienne version : rien n'a été appliqué.
    if (!produit && !action && !numAMM && !texte(o.methodeTraitement)) continue
    const cles = champsManquantsRegistreObservation(o).map((champ) => champ.cle)
    if (numAMM && !numAMMValide(numAMM)) cles.push('numAMM invalide')
    ajouter(o.date, cles, {
      source: 'observation_sante', sourceId: o.id, arbre: cibleDe(o).libelle, cible: texte(o.diagnostic) ?? texte(o.symptome),
      ...methodeTraitementVerger({ methode: texte(o.methodeTraitement), produit, action }),
      produit, action, numAMM, dose: o.doseAppliquee, uniteDose: texte(o.uniteDose), dar: o.dar,
      zntDistanceM: o.zntDistanceM, zntRespectee: o.zntRespectee,
    })
  }

  for (const op of operations) {
    const produit = texte(op.produit), action = texte(op.description)
    if (!produit && !action) continue
    const { classification, source } = classifierProduit({ natureProduit: op.natureProduit, nom: produit })
    ajouter(op.date, champsManquantsOperation(op, classification), {
      source: 'operation_arbre', sourceId: op.id, arbre: cibleDe(op).libelle, cible: null,
      ...methodeTraitementVerger({ classification, sourceClassification: source, natureProduit: op.natureProduit, produit, action }),
      produit, action, numAMM: null, dose: op.quantite, uniteDose: texte(op.unite), dar: op.dar, zntDistanceM: null, zntRespectee: null,
    })
  }

  for (const i of interventions) {
    const ref = i.produitPhytoRef
    const produit = texte(i.produitPhyto) ?? ref?.nomCommercial ?? null
    const action = texte(i.description) ?? texte(i.geste)
    const numAMM = i.numAMM || ref?.amm || null
    const { classification, source } = classifierProduit({ referentiel: ref?.classification, natureProduit: i.natureProduit, nom: produit })
    const communs = { produit, numAMM, doseAppliquee: i.doseAppliquee, uniteDose: i.uniteDose, surfaceM2: surfaceRegistreM2(i), ammExigee: ammExigee(classification) }
    let cles: string[]
    if (typeUtilisation(i) === 'surface') {
      cles = champsManquantsRegistre({ ...communs, dar: i.dar, localise: true, delaiExige: classification !== 'Biostimulant' })
    } else {
      const contexte = await lireContexteRegistre(prisma, userId, i, { arbreId: i.arbreId, cultureId: i.cultureId, plancheId: i.plancheId, parcelleId: i.parcelleId })
      cles = champsManquantsSemences({
        ...i, ...communs, numAMMValide: numAMMValide(numAMM), culture: contexte.cultureRegistre ?? '',
        localisationRegistre: contexte.localisationRegistre, conduiteBio: contexte.conduiteBio,
      })
    }
    const supprime = arbreSupprimeDansNotes(i.notes)
    ajouter(i.date, cles, {
      source: 'intervention', sourceId: i.id,
      arbre: (i.arbreId ? noms.get(i.arbreId) : null) ?? (supprime ? `${supprime} (supprimé)` : `Arbre n° ${i.arbreId}`),
      cible: texte(i.cibleTraitement),
      ...methodeTraitementVerger({ classification, sourceClassification: source, natureProduit: i.natureProduit, geste: i.geste, produit, action }),
      produit, action, numAMM, dose: i.doseAppliquee, uniteDose: texte(i.uniteDose), dar: i.dar, zntDistanceM: i.zntDistanceM, zntRespectee: i.zntRespectee,
    })
  }

  return lignes.sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? 1 : -1)
      : a.source !== b.source ? (a.source < b.source ? -1 : 1)
        : b.sourceId - a.sourceId)
}

export interface StatsRegistreVerger {
  /** Traitements réalisés : les lignes datées de l'avenir n'y sont pas. */
  total: number
  aCompleter: number
  futurs: number
  familles: Record<FamilleMethode, { total: number; aCompleter: number }>
}

export function statsRegistreVerger(lignes: LigneRegistreVerger[]): StatsRegistreVerger {
  const vide = () => ({ total: 0, aCompleter: 0 })
  const stats: StatsRegistreVerger = {
    total: 0, aCompleter: 0, futurs: 0, familles: { chimique: vide(), biologique: vide(), mecanique: vide(), autre: vide() },
  }
  for (const ligne of lignes) {
    if (ligne.manques.some((m) => m.cle === 'dateFuture')) { stats.futurs++; continue }
    const incomplet = ligne.manques.length > 0 ? 1 : 0
    stats.total++
    stats.aCompleter += incomplet
    stats.familles[ligne.famille].total++
    stats.familles[ligne.famille].aCompleter += incomplet
  }
  return stats
}

export const LIGNES_PAR_PAGE = 50

export async function pageRegistreVerger(userId: string, demandee: number) {
  const lignes = await lignesRegistreVerger(userId)
  const pages = Math.max(1, Math.ceil(lignes.length / LIGNES_PAR_PAGE))
  const page = Math.min(Math.max(1, demandee), pages)
  const visibles = lignes.slice((page - 1) * LIGNES_PAR_PAGE, page * LIGNES_PAR_PAGE)
  // Fiche complète des seules observations affichées : elles se corrigent depuis cet écran.
  const ids = visibles.flatMap((l) => (l.source === 'observation_sante' ? [l.sourceId] : []))
  const fiches = new Map(
    (ids.length ? await prisma.observationSante.findMany({
      where: { userId, id: { in: ids } }, include: { arbre: { select: { id: true, nom: true, type: true, espece: true } }, lotArbres: { select: SELECT_LOT_CIBLE } },
    }) : []).map((o) => [o.id, o]),
  )
  return {
    lignes: visibles.map((l) => ({ ...l, observation: l.source === 'observation_sante' ? fiches.get(l.sourceId) ?? null : null })),
    page, pages, nombre: lignes.length, stats: statsRegistreVerger(lignes),
  }
}
