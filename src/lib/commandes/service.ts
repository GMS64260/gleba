/** Commandes des clients (#14) : lecture avec la couverture par les récoltes, et écritures. */
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { chargerBlocages } from '@/lib/blocage/blocage.server'
import { FicheModifieeAilleurs, INCREMENT_VERSION, versionFichePerimee, type VersionLue } from '@/lib/api/version-fiche'
import { aujourdhuiPiece, dateIsoFacture } from '@/lib/facture-regles'
import { getRecoltesPrevuesDetail } from '@/lib/planification'
import { formatQuantite } from '@/lib/recolte/quantites'
import { uniteQuantiteRecolte, type UniteQuantite } from '@/lib/recolte/projection'
import { rendementEffectif, chargerSurchargesRendement } from '@/lib/recolte/rendement-effectif'
import { visibiliteReferentiel } from '@/lib/referentiel-communaute'
import { anneeIso, etalerRecolte, lundiDe, lundiDeSemaineIso, type Apport } from './couverture'
import { disponibleParJour, type BesoinJour } from './disponible'
import { RELATIONS_LIVRAISON, ajusterStatut, especesDesLots, lireSuivi, nomDeLigne, recolteDeLigne, resteDesCaisses, suiviDe, verrouillerCommande, type CommandeAvecBons } from './livraisons'
import { bonALivrer, estAHonorer, memeProduit, type ContenuCommande, type EtatPreparation, type LigneNonComparee, type StatutCommande, type SuiviProduit } from './regles'
import { AUCUN_LOT_ECARTE, SELECT_LOT_JUGE, chargerLotsEcartes, type LotsEcartes } from './lots-ecartes'
import { chargerLots, recolteATemps, uniteConnue, type AutreCanal, type LotFerme, type LotRetire } from './stock-promis'
import { verrouillerAffectations } from './verrou'

export { verrouillerAffectations }

/** Même clé, autre contenu : le premier envoi avait bien été enregistré. */
export const CODE_COMMANDE_DEJA_CREEE = 'COMMANDE_DEJA_CREEE'

export class ErreurCommande extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message)
  }
}

export const RELATIONS_COMMANDE = {
  ...RELATIONS_LIVRAISON,
  affectations: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { recolteId: true, quantite: true, caisse: true, recolte: { select: { especeId: true, unite: true, ...SELECT_LOT_JUGE } } } },
} satisfies Prisma.CommandeClientInclude
export type CommandeLue = Prisma.CommandeClientGetPayload<{ include: typeof RELATIONS_COMMANDE }>

export type CommandeVue = {
  id: string
  clientId: number | null
  clientNom: string
  dateLivraison: string
  statut: StatutCommande
  notes: string | null
  tournee: string | null
  preparation: EtatPreparation
  responsable: string | null
  /** Pourquoi le reste ne sera pas livré. */
  soldeMotif: string | null
  version: number
  enRetard: boolean
  /** Bons de livraison nés de la commande ; annulés ou retournés, ils ne comptent plus. */
  bons: { id: string; numero: string; statut: string; livreLe: string | null }[]
  /** Commandé, livré et reste, par produit et par unité. */
  suivi: SuiviProduit[]
  /** Lignes de ses bons dans une unité que Gleba ne sait pas comparer. */
  nonComparees: LigneNonComparee[]
  /** Mis de côté, puis bloqué ou retenu par un délai avant récolte : à mettre à l'écart, jamais à porter. `surBon` : un bon qui attend le porte encore. */
  bloques: { recolteId: number; especeId: string; unite: UniteQuantite; quantite: number; caisse: string | null; surBon: boolean; motif: string }[]
  /** Lots mis de côté et pas encore partis ; `aPorter` : la part qu'aucun bon ne porte encore. */
  lots: { recolteId: number; especeId: string; unite: UniteQuantite; quantite: number; aPorter: number; caisse: string | null }[]
  /** Ce qu'elle retient de chaque lot, mis de côté ou inscrit sur un bon qui attend (`surBon`). */
  retenus: { id: number; quantite: number; surBon: number }[]
  lignes: { especeId: string | null; produit: string; quantite: number; unite: UniteQuantite }[]
}
export type ProduitProposable = { especeId: string; nom: string; unite: UniteQuantite }
/**
 * `previsionInconnue` : une culture créée doit en donner, mais son espèce n'a pas
 * de rendement. `physique` : tout ce qui est à la ferme. `ailleurs` : ce que
 * d'autres canaux en ont déjà promis, non compté ici.
 */
export type BesoinVu = BesoinJour & { nom: string; previsionInconnue: boolean; physique: number; ailleurs: AutreCanal[] }
export type TableauCommandes = {
  aujourdhui: string
  semaines: { lundi: string; besoins: BesoinVu[]; commandes: CommandeVue[] }[]
  produits: ProduitProposable[]
}

const millieme = (n: number) => Math.round(n * 1000) / 1000
/** Ce que ces bons prennent dans chaque lot. */
function prisParLot(bons: CommandeAvecBons['bons']): Map<number, number> {
  const pris = new Map<number, number>()
  for (const l of bons.flatMap((b) => b.lignes)) {
    const id = recolteDeLigne(l)
    if (id !== null) pris.set(id, (pris.get(id) ?? 0) + l.quantite)
  }
  return pris
}

/**
 * Lots mis de côté, moins ce que les bons livrés en ont déjà sorti. Un produit
 * livré en entier avec un autre lot, ou retiré de la commande, rend le sien.
 */
function lotsEnAttente(commande: CommandeLue, produits: readonly SuiviProduit[]): CommandeVue['lots'] {
  const attendent = resteDesCaisses(commande.affectations, commande.bons.filter((b) => b.statut === 'livre'))
  const aPorter = resteDesCaisses(commande.affectations.map((a, i) => ({ ...a, quantite: attendent[i] })), commande.bons.filter((b) => b.statut !== 'livre'))
  return commande.affectations.flatMap(({ recolte, ...a }, i) => {
    const quantite = attendent[i]
    const lot = { ...a, especeId: recolte.especeId, unite: uniteConnue(recolte.unite), quantite, aPorter: aPorter[i] }
    return quantite > 0 && produits.some((p) => p.reste > 0 && dansLunite(lot)({ especeId: p.especeId ?? '', unite: p.unite })) ? [lot] : []
  })
}

/**
 * Lots écartés que seul un bon en attente porte : choisis sur le bon sans passer par la feuille, ou retirés de
 * la feuille alors que le bon n'a pas été refait. La commande restait « Prête » avec eux (contre-relecture du
 * 2027-01-02).
 */
function ecartesSurBon(commande: CommandeLue, especes: Map<number, string>, produits: readonly SuiviProduit[], attendent: CommandeVue['lots'], ecartes: LotsEcartes): CommandeVue['bloques'] {
  if (!ecartes.size) return []
  const dejaDits = attendent.filter((l) => ecartes.has(l.recolteId)).map((l) => ({ recolteId: l.recolteId, reste: l.quantite - l.aPorter }))
  return commande.bons.filter(bonALivrer).flatMap((b) => b.lignes).flatMap((l) => {
    const recolteId = recolteDeLigne(l), especeId = recolteId === null ? undefined : especes.get(recolteId)
    if (recolteId === null || !especeId || !ecartes.has(recolteId)) return []
    let quantite = l.quantite
    for (const d of dejaDits) if (d.recolteId === recolteId) { const pris = Math.min(d.reste, quantite); d.reste -= pris; quantite -= pris }
    const lot = { especeId, unite: uniteConnue(l.unite) }
    return millieme(quantite) > 0 && produits.some((p) => p.reste > 0 && dansLunite(lot)({ especeId: p.especeId ?? '', unite: p.unite }))
      ? [{ ...lot, recolteId, quantite: millieme(quantite), caisse: l.caisse, surBon: true, motif: ecartes.get(recolteId)! }] : []
  })
}

/** Un lot mis de côté puis porté sur le bon n'est retenu qu'une fois. */
function lotsRetenus(commande: CommandeLue, lots: CommandeVue['lots']): CommandeVue['retenus'] {
  const surBon = prisParLot(commande.bons.filter((b) => b.statut !== 'livre'))
  const deCote = lots.reduce((m, l) => m.set(l.recolteId, (m.get(l.recolteId) ?? 0) + l.quantite), new Map<number, number>())
  return [...new Set([...surBon.keys(), ...deCote.keys()])].map((id) => ({ id, quantite: Math.max(surBon.get(id) ?? 0, deCote.get(id) ?? 0), surBon: surBon.get(id) ?? 0 }))
}

/**
 * Ce que la commande retient vraiment de ce lot : mis de côté, il redevient libre s'il périme avant le jour
 * promis, ou s'il est daté d'après lui. Une commande avancée à la veille, une récolte redatée, ou une mise de
 * côté d'avant la règle laissaient la commande « Prête » et « en stock » sur un lot qui n'existait pas encore
 * ce jour-là (contre-relecture du 2027-01-01). `recolteLe` absent : la date n'est pas jugée.
 */
export function retenuDe(c: Pick<CommandeVue, 'dateLivraison' | 'retenus'>, lot: Pick<LotFerme, 'id' | 'jusquAu'> & { recolteLe?: string }): number {
  const retenu = c.retenus.find((r) => r.id === lot.id)
  if (!retenu) return 0
  const perime = lot.jusquAu !== null && lot.jusquAu < c.dateLivraison
  const tropTard = lot.recolteLe !== undefined && !recolteATemps({ recolteLe: lot.recolteLe }, c.dateLivraison, aujourdhuiPiece(new Date()))
  return perime || tropTard ? retenu.surBon : retenu.quantite
}

/** Une caisse écartée est à refaire : la commande n'est plus « Prête », même si rien ne l'a réécrite depuis. */
const preparationReelle = (ecrite: EtatPreparation, lots: number, bloques: number): EtatPreparation =>
  ecrite === 'prete' && bloques > 0 ? (lots > 0 ? 'en_cours' : 'a_preparer') : ecrite

export function vueCommande(commande: CommandeLue, especes: Map<number, string>, aujourdhui: string, ecartes: LotsEcartes = AUCUN_LOT_ECARTE): CommandeVue {
  const dateLivraison = commande.dateLivraison.toISOString().slice(0, 10)
  const { produits, nonComparees } = suiviDe(commande, especes)
  const attendent = lotsEnAttente(commande, produits)
  const lots = attendent.filter((l) => !ecartes.has(l.recolteId))
  const bloques = [
    ...attendent.flatMap(({ aPorter, ...l }) => (ecartes.has(l.recolteId) ? [{ ...l, surBon: aPorter < l.quantite, motif: ecartes.get(l.recolteId)! }] : [])),
    ...ecartesSurBon(commande, especes, produits, attendent, ecartes),
  ]
  return {
    id: commande.id,
    clientId: commande.clientId,
    clientNom: commande.clientNom,
    dateLivraison,
    statut: commande.statut as StatutCommande,
    notes: commande.notes,
    tournee: commande.tournee,
    preparation: preparationReelle(commande.preparation as EtatPreparation, lots.length, bloques.length),
    responsable: commande.responsable,
    soldeMotif: commande.soldeMotif,
    version: commande.version,
    enRetard: estAHonorer(commande.statut) && dateLivraison < aujourdhui,
    bons: commande.bons.map((b) => ({ id: b.id, numero: b.numero, statut: b.statut, livreLe: b.statut === 'livre' && b.dateLivraison ? dateIsoFacture(b.dateLivraison) : null })),
    suivi: produits,
    nonComparees,
    bloques,
    lots,
    retenus: lotsRetenus(commande, lots),
    lignes: commande.lignes.map((l) => ({
      especeId: l.especeId,
      produit: nomDeLigne(l),
      quantite: l.quantite,
      unite: l.unite as UniteQuantite,
    })),
  }
}

/** Récoltes attendues des cultures CRÉÉES : une suggestion de rotation n'est pas une promesse. */
async function chargerApports(userId: string, annees: number[], enCours: string): Promise<{ apports: Apport[]; inconnus: Map<string, string> }> {
  const apports: Apport[] = []
  /** Par espèce sans rendement, la première semaine où elle se récolte ; une récolte finie ne promet plus rien. */
  const inconnus = new Map<string, string>()
  for (const annee of annees) {
    const { recoltesCreees } = await getRecoltesPrevuesDetail(userId, annee, 'semaine')
    for (const { especeId, unite, quantite, rendementInconnu, periodeNum, fin, debut } of recoltesCreees) {
      const lundi = lundiDeSemaineIso(annee, periodeNum)
      const finie = (fin && lundiDe(fin) > lundi ? lundiDe(fin) : lundi) < enCours
      if (rendementInconnu && !finie && lundi < (inconnus.get(especeId) ?? '9999')) inconnus.set(especeId, lundi)
      apports.push(...etalerRecolte({ especeId, unite, quantite, lundi, debut }, fin))
    }
  }
  return { apports, inconnus }
}

/** Ce que la ferme peut promettre : ce qui pousse et ce qui est en stock. */
async function chargerProduits(userId: string, especeIds: Set<string>): Promise<ProduitProposable[]> {
  const ids = [...especeIds]
  if (!ids.length) return []
  const [especes, surcharges] = await Promise.all([
    prisma.espece.findMany({ where: { id: { in: ids } }, select: { id: true, nom: true, rendement: true, uniteRendement: true } }),
    chargerSurchargesRendement(userId, ids),
  ])
  return especes
    .map((e) => ({
      especeId: e.id,
      nom: e.nom ?? e.id,
      unite: uniteQuantiteRecolte(rendementEffectif(e, surcharges.get(e.id)).uniteRendement),
    }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
}

async function lotsEcartesDe(db: Prisma.TransactionClient, userId: string, commandes: readonly CommandeLue[]) {
  const deCote = commandes.flatMap((c) => c.affectations.map((a) => a.recolte)), connus = new Set(deCote.map((r) => r.id))
  const surBon = [...new Set(commandes.flatMap((c) => c.bons.filter(bonALivrer).flatMap((b) => b.lignes.flatMap((l) => recolteDeLigne(l) ?? []))))].filter((id) => !connus.has(id))
  return chargerLotsEcartes(db, userId, [...deCote, ...(surBon.length ? await db.recolte.findMany({ where: { userId, id: { in: surBon } }, select: SELECT_LOT_JUGE }) : [])])
}

/** Commandes encore à honorer, dans l'ordre des livraisons. */
export async function lireAHonorer(userId: string, aujourdhui: string, db: Prisma.TransactionClient = prisma): Promise<CommandeVue[]> {
  const lues = await db.commandeClient.findMany({
    where: { userId, statut: { in: ['a_confirmer', 'confirmee'] } },
    include: RELATIONS_COMMANDE,
    orderBy: [{ dateLivraison: 'asc' }, { createdAt: 'asc' }],
    take: 500,
  })
  const especes = await especesDesLots(db, userId, lues)
  const ecartes = await lotsEcartesDe(db, userId, lues)
  return lues.map((c) => vueCommande(c, especes, aujourdhui, ecartes))
}

/** Besoins de ces commandes, jour par jour, face au stock et aux récoltes. */
export async function chargerBesoins(userId: string, commandes: readonly CommandeVue[], aujourdhui: string) {
  const enCours = lundiDe(aujourdhui)
  // Au moins l'année en cours et la suivante : leurs cultures font la liste des
  // produits. Deux ans devant au plus, une date saisie de travers ne lance pas dix
  // calculs. L'année d'avant pour une récolte d'automne qui dure jusqu'en hiver.
  const premiere = anneeIso(enCours)
  const derniere = Math.min(premiere + 2, Math.max(premiere + 1, ...commandes.map((c) => anneeIso(lundiDe(c.dateLivraison)))))
  const annees = Array.from({ length: derniere - premiere + 2 }, (_, i) => premiere - 1 + i)
  const [ferme, { apports, inconnus }] = await Promise.all([chargerLots(userId, aujourdhui), chargerApports(userId, annees, enCours)])
  // Porté sur le bon d'une commande sans qu'elle le demande : il partira quand même, il n'est libre pour personne.
  const horsDemande = new Map<number, number>()
  for (const c of commandes) {
    const restes = c.suivi.map((p) => ({ ...p, voulu: p.reste }))
    for (const l of ferme.lots) {
      const retenu = retenuDe(c, l)
      if (!retenu) continue
      const p = restes.find((r) => r.especeId === l.especeId && r.unite === l.unite)
      const servi = Math.min(p?.voulu ?? 0, retenu)
      if (p) p.voulu -= servi
      if (retenu > servi) horsDemande.set(l.id, (horsDemande.get(l.id) ?? 0) + retenu - servi)
    }
  }
  const besoins = disponibleParJour(
    commandes.flatMap((c) => c.suivi.flatMap((p) => (p.especeId ? [{
      especeId: p.especeId,
      unite: p.unite,
      quantite: p.reste,
      jour: c.dateLivraison,
      confirmee: c.statut === 'confirmee',
      lots: ferme.lots.map((l) => ({ id: l.id, quantite: retenuDe(c, l) })).filter((l) => l.quantite > 0),
    }] : []))),
    ferme.lots.map((l) => ({ id: l.id, especeId: l.especeId, unite: l.unite, libre: Math.max(0, l.libre - (horsDemande.get(l.id) ?? 0)), jusquAu: l.jusquAu, recolteLe: l.recolteLe })),
    apports,
    aujourdhui,
  )
  return { besoins, ferme, apports, inconnus }
}

/** Même produit, dans la même unité. */
const dansLunite = (b: { especeId: string; unite: string }) => (l: { especeId: string; unite: string }) => l.especeId === b.especeId && l.unite === b.unite
export const quantitePhysique = (lots: readonly LotRetire[], b: { especeId: string; unite: string }): number =>
  millieme(lots.filter(dansLunite(b)).reduce((s, l) => s + l.physique, 0))

export async function chargerTableauCommandes(userId: string, maintenant: Date = new Date()): Promise<TableauCommandes> {
  const aujourdhui = aujourdhuiPiece(maintenant)
  const enCours = lundiDe(aujourdhui)
  const commandes = await lireAHonorer(userId, aujourdhui)
  const { besoins, ferme, apports, inconnus } = await chargerBesoins(userId, commandes, aujourdhui)
  const noms = new Map(commandes.flatMap((c) => c.lignes.flatMap((l) => (l.especeId ? [[l.especeId, l.produit] as const] : []))))
  const semaines = new Map<string, TableauCommandes['semaines'][number]>()
  for (const commande of commandes) {
    const lundi = lundiDe(commande.dateLivraison) < enCours ? enCours : lundiDe(commande.dateLivraison)
    const semaine = semaines.get(lundi) ?? {
      lundi,
      besoins: besoins
        .filter((b) => lundiDe(b.jour) === lundi)
        .map((b): BesoinVu => ({
          ...b,
          nom: noms.get(b.especeId) ?? b.especeId,
          previsionInconnue: (inconnus.get(b.especeId) ?? '9999') <= lundi,
          physique: quantitePhysique([...ferme.lots, ...ferme.retires], b),
          ailleurs: ferme.ailleurs.filter(dansLunite(b)).map(({ canal, reference, quantite }) => ({ canal, reference, quantite })),
        }))
        .sort((a, b) => Number(b.verdict === 'manque') - Number(a.verdict === 'manque') || (a.jour < b.jour ? -1 : a.jour > b.jour ? 1 : 0) || a.nom.localeCompare(b.nom, 'fr')),
      commandes: [],
    }
    semaine.commandes.push(commande)
    semaines.set(lundi, semaine)
  }
  const produits = await chargerProduits(
    userId,
    new Set([
      ...ferme.lots.filter((l) => l.physique > 0).map((l) => l.especeId),
      ...apports.filter((a) => a.lundi >= enCours).map((a) => a.especeId),
      ...noms.keys(),
    ]),
  )
  return { aujourdhui, semaines: [...semaines.values()].sort((a, b) => (a.lundi < b.lundi ? -1 : 1)), produits }
}

/** Commandes livrées ou annulées, les plus récentes d'abord. */
export async function chargerHistorique(userId: string): Promise<CommandeVue[]> {
  const aujourdhui = aujourdhuiPiece(new Date())
  const lues = await prisma.commandeClient.findMany({
    where: { userId, statut: { in: ['livree', 'annulee'] } },
    include: RELATIONS_COMMANDE,
    orderBy: [{ dateLivraison: 'desc' }, { createdAt: 'desc' }],
    take: 100,
  })
  const especes = await especesDesLots(prisma, userId, lues)
  return lues.map((c) => vueCommande(c, especes, aujourdhui))
}

export async function lireCommande(userId: string, id: string): Promise<CommandeVue> {
  const commande = await prisma.commandeClient.findFirst({ where: { id, userId }, include: RELATIONS_COMMANDE })
  if (!commande) throw new ErreurCommande('Commande introuvable', 404)
  const ecartes = estAHonorer(commande.statut) ? await lotsEcartesDe(prisma, userId, [commande]) : AUCUN_LOT_ECARTE
  return vueCommande(commande, await especesDesLots(prisma, userId, [commande]), aujourdhuiPiece(new Date()), ecartes)
}

/** Client et espèces vérifiés dans l'exploitation : un identifiant d'ailleurs est refusé. */
async function preparer(tx: Prisma.TransactionClient, userId: string, contenu: ContenuCommande, clientActuel: number | null) {
  const client = await tx.client.findFirst({ where: { id: contenu.clientId, userId }, select: { id: true, nom: true, actif: true } })
  if (!client || (!client.actif && client.id !== clientActuel)) throw new ErreurCommande('Choisissez un client actif de votre exploitation', 400)
  const ids = [...new Set(contenu.lignes.flatMap((l) => (l.especeId ? [l.especeId] : [])))]
  const especes = ids.length
    ? await tx.espece.findMany({ where: { id: { in: ids }, AND: [visibiliteReferentiel(userId)] }, select: { id: true, nom: true } })
    : []
  const noms = new Map(especes.map((e) => [e.id, e.nom ?? e.id]))
  return {
    donnees: {
      clientId: client.id,
      clientNom: client.nom,
      dateLivraison: new Date(`${contenu.dateLivraison}T00:00:00Z`),
      notes: contenu.notes || null,
      tournee: contenu.tournee,
    },
    lignes: contenu.lignes.map((l, ordre) => {
      const nom = l.especeId ? noms.get(l.especeId) : l.produit
      if (!nom) throw new ErreurCommande('Un des produits choisis n’existe plus. Choisissez-le de nouveau.', 400)
      return { ordre, especeId: l.especeId, produit: nom, quantite: l.quantite, unite: l.unite }
    }),
  }
}

type LigneSaisie = { especeId: string | null; produit: string; quantite: number; unite: string }
/** Une espèce se compare par son identifiant. */
const memesLignes = (a: readonly LigneSaisie[], b: readonly LigneSaisie[]): boolean => {
  const texte = (ls: readonly LigneSaisie[]) => JSON.stringify(ls.map((l) => [l.especeId ?? l.produit, !l.especeId, l.quantite, l.unite]))
  return texte(a) === texte(b)
}
/** La commande enregistrée dit-elle encore ce que l'écran envoie ? */
function memeSaisie(
  existante: Prisma.CommandeClientGetPayload<{ include: { lignes: true } }>,
  contenu: ContenuCommande,
  confirmee: boolean,
): boolean {
  return existante.clientId === contenu.clientId
    && existante.dateLivraison.toISOString().slice(0, 10) === contenu.dateLivraison
    && (existante.notes || null) === (contenu.notes || null)
    && existante.tournee === contenu.tournee
    && memesLignes(existante.lignes, contenu.lignes)
    // Confirmée depuis par un autre écran : ce n'est pas une autre saisie.
    && (existante.version > 0 || existante.statut === (confirmee ? 'confirmee' : 'a_confirmer'))
}

/** `cle` : identifiant choisi par l'écran. Un envoi rejoué après une coupure rend la même commande. */
export async function creerCommande(userId: string, cle: string, contenu: ContenuCommande, confirmee: boolean): Promise<{ id: string }> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`${userId}:${cle}`}, 0))`
    const existante = await tx.commandeClient.findFirst({ where: { id: cle, userId }, include: { lignes: { orderBy: { ordre: 'asc' } } } })
    if (existante) {
      // Rejouée telle quelle : c'est la même commande. Corrigée après une réponse
      // perdue, elle était annoncée enregistrée et la correction disparaissait
      // (fiche du 2026-12-27).
      if (memeSaisie(existante, contenu, confirmee)) return { id: existante.id }
      throw new ErreurCommande('Votre premier envoi avait bien été enregistré, avec son contenu d’alors.', 409, CODE_COMMANDE_DEJA_CREEE)
    }
    const { donnees, lignes } = await preparer(tx, userId, contenu, null)
    return tx.commandeClient.create({
      data: { id: cle, userId, ...donnees, statut: confirmee ? 'confirmee' : 'a_confirmer', lignes: { create: lignes } },
      select: { id: true },
    })
  })
}

/** Lit la commande sous verrou et refuse une version dépassée. */
export async function verrouillerVersion(tx: Prisma.TransactionClient, userId: string, id: string, lue: VersionLue): Promise<CommandeAvecBons> {
  const commande = await verrouillerCommande(tx, userId, id)
  if (!commande) throw new ErreurCommande('Commande introuvable', 404)
  if (versionFichePerimee(lue, commande)) throw new FicheModifieeAilleurs('Commande', commande.version)
  return commande
}

const nomDuBon = (b: { numero: string; statut: string }) => (b.statut === 'brouillon' ? 'un bon de livraison en brouillon' : `le bon de livraison ${b.numero}`)

/**
 * Ce qui est parti, ou inscrit sur un bon, ne se retire plus de la commande : son
 * suivi compterait des kilos que personne n'a commandés. Tout le reste se
 * corrige, y compris une quantité relevée après un premier bon.
 */
function refuserSousLeServi(avant: SuiviProduit[], commande: CommandeAvecBons, clientId: number, lignes: { especeId: string | null; produit: string; quantite: number; unite: string }[]) {
  if (!commande.bons.length) return
  if (commande.clientId && clientId !== commande.clientId) {
    throw new ErreurCommande(`Cette commande a déjà ${nomDuBon(commande.bons.at(-1)!)} au nom de ${commande.clientNom}. Pour un autre client, créez une autre commande.`, 409)
  }
  for (const p of avant) {
    const servi = millieme(p.livre + p.enBon)
    if (servi <= 0) continue
    // Livré plus que commandé : la quantité d'origine reste possible.
    const plancher = Math.min(servi, p.commande)
    const voulu = lignes.filter((l) => l.unite === p.unite && (p.especeId ? l.especeId === p.especeId : !l.especeId && memeProduit(l.produit, p.produit))).reduce((s, l) => s + l.quantite, 0)
    if (voulu >= plancher - 1e-6) continue
    const enAttente = commande.bons.find((b) => bonALivrer(b))
    throw new ErreurCommande(
      `${formatQuantite(servi, p.unite)} de « ${p.produit} » ${p.enBon > 0 ? 'sont déjà livrés ou inscrits sur un bon' : 'sont déjà livrés'} : la commande ne peut pas descendre en dessous.${p.enBon > 0 && enAttente ? ` ${enAttente.statut === 'brouillon' ? 'Supprimez d’abord son bon en brouillon' : `Annulez d’abord le bon ${enAttente.numero}`}, ou gardez cette quantité.` : ''}`,
      409,
    )
  }
}

/** Ce qu'un recalage a rendu au stock libre, par produit. */
export type LotsLiberes = { produit: string; unite: UniteQuantite; quantite: number }[]

/**
 * Ramène ce que la commande met de côté à ce qu'il lui reste à livrer et, si
 * `auLibre`, à ce que chaque lot a encore de libre une fois servies les autres
 * commandes. La feuille refuse ces excès à la saisie ; ils revenaient par
 * ailleurs sans un mot (fiches du 2026-12-31) : une commande réduite de 8 à
 * 2 kg gardait ses caisses de 5 et 3 kg et bloquait la suivante ; une commande
 * rouverte reprenait 6 kg d'un lot réservé depuis à une autre. Les premières
 * caisses sont gardées, ce qu'un bon livré a déjà sorti n'est pas touché, et le
 * surplus est rendu : l'appelant le dit à l'écran.
 * Sous le verrou des affectations (`verrouillerAffectations`). `perdus` : lots qui ne peuvent plus la servir.
 * `derniers` : lots servis après les autres.
 */
async function recalerLots(tx: Prisma.TransactionClient, userId: string, id: string, auLibre = false, perdus: readonly number[] = [], derniers: readonly number[] = []): Promise<LotsLiberes> {
  const rangs = await tx.affectationCommande.findMany({
    where: { commandeId: id, commande: { userId } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, recolteId: true, quantite: true, caisse: true, recolte: { select: { especeId: true, unite: true, espece: { select: { nom: true } } } } },
  })
  const lue = rangs.length ? await tx.commandeClient.findFirst({ where: { id, userId }, include: RELATIONS_COMMANDE }) : null
  if (!lue) return []
  const aujourdhui = aujourdhuiPiece(new Date())
  const { produits } = suiviDe(lue, await especesDesLots(tx, userId, [lue]))
  const attendent = resteDesCaisses(rangs, lue.bons.filter((b) => b.statut === 'livre'))
  const horsBon = resteDesCaisses(rangs.map((r, i) => ({ ...r, quantite: attendent[i] })), lue.bons.filter((b) => bonALivrer(b)))
  // Les caisses déjà portées sur un bon qui attend passent d'abord : le bon les retient de toute façon, et
  // garder une autre caisse à leur place retenait deux fois le besoin (contre-relecture du 2027-01-01).
  // Une caisse écartée ne sert pas la commande : elle prenait la place de la bonne quand la commande était réduite.
  // Bloquée, elle garde son poids et son alerte jusqu'à la levée, qui la recale ; sous un délai avant récolte, que
  // rien ne lève, elle passe en dernier (contre-relectures du 2027-01-02).
  const ecartes = await lotsEcartesDe(tx, userId, [lue]), bloques = await chargerBlocages(tx, userId, 'recolte', rangs.map((r) => r.recolteId))
  const ordreDe = (recolteId: number, surBon: boolean) => (ecartes.has(recolteId) ? 2 : surBon ? 0 : derniers.includes(recolteId) ? 2 : 1)
  const caisses = rangs.map((rang, i) => ({ rang, attend: attendent[i], ordre: ordreDe(rang.recolteId, horsBon[i] < attendent[i]) }))
    .filter((c) => !bloques.has(c.rang.recolteId) || perdus.includes(c.rang.recolteId)).sort((a, b) => a.ordre - b.ordre)
  const libres = new Map<number, number>()
  if (auLibre) {
    const { lots: ferme } = await chargerLots(userId, aujourdhui, tx)
    const autres = (await lireAHonorer(userId, aujourdhui, tx)).filter((c) => c.id !== id)
    // Un lot daté d'après la livraison n'a rien de libre pour elle : avancée à la veille, la commande rend sa caisse.
    // De même reportée après la date limite du lot : elle restait « Prête » avec un lot invendable ce jour-là.
    const jourPromis = dateIsoFacture(lue.dateLivraison)
    const sert = (lot: (typeof ferme)[number]) => recolteATemps(lot, jourPromis, aujourdhui) && !(lot.jusquAu !== null && lot.jusquAu < jourPromis)
    for (const lot of ferme) libres.set(lot.id, sert(lot) ? Math.max(0, millieme(lot.libre - autres.reduce((s, c) => s + retenuDe(c, lot), 0))) : 0)
  }
  for (const lot of perdus) libres.set(lot, 0)
  const besoins = new Map(produits.map((p) => [p, p.reste]))
  const liberes = new Map<string, LotsLiberes[number]>()
  for (const { rang, attend } of caisses) {
    if (attend <= 0) continue
    const lot = { especeId: rang.recolte.especeId, unite: uniteConnue(rang.recolte.unite) }
    const produit = produits.find((p) => dansLunite(lot)({ especeId: p.especeId ?? '', unite: p.unite }))
    let garde = produit ? Math.min(attend, Math.max(0, besoins.get(produit) ?? 0)) : 0
    // Un lot sorti du stock n'est pas jugé ici : la feuille le signale déjà.
    if (libres.has(rang.recolteId)) garde = Math.min(garde, libres.get(rang.recolteId)!)
    garde = millieme(garde)
    if (produit) besoins.set(produit, millieme((besoins.get(produit) ?? 0) - garde))
    if (libres.has(rang.recolteId)) libres.set(rang.recolteId, millieme(libres.get(rang.recolteId)! - garde))
    if (garde >= attend) continue
    const reste = millieme(rang.quantite - attend + garde)
    if (reste > 0) await tx.affectationCommande.update({ where: { id: rang.id }, data: { quantite: reste } })
    else await tx.affectationCommande.delete({ where: { id: rang.id } })
    const cle = `${lot.especeId}|${lot.unite}`
    liberes.set(cle, { produit: produit?.produit ?? rang.recolte.espece.nom ?? lot.especeId, unite: lot.unite, quantite: millieme((liberes.get(cle)?.quantite ?? 0) + attend - garde) })
  }
  return [...liberes.values()]
}

/**
 * Rouverte par le retour d'un bon (`ajusterStatut`), la commande ne reprend de ses anciennes caisses
 * que ce que les lots ont encore de libre : livrée avec un autre lot, elle gardait ses 6 kg mis de
 * côté, réservés depuis à une autre commande, et le lot de 10 kg en portait 16 (contre-relecture du
 * 2027-01-01). Sous le verrou des affectations, pris avant celui de la commande.
 */
export const recalerCommandeRouverte = (tx: Prisma.TransactionClient, userId: string, id: string): Promise<LotsLiberes> => recalerAuLibre(tx, userId, id)

/** Retire d'une commande les lots que leurs dates corrigées empêchent de la servir ; `true` si elle en avait en caisse. */
export const retirerLotsPerdus = async (tx: Prisma.TransactionClient, userId: string, id: string, perdus: readonly number[]): Promise<boolean> =>
  (await recalerLots(tx, userId, id, false, perdus)).length > 0

/**
 * Blocage levé : les caisses de ces lots, gardées telles quelles pendant qu'il durait, servent de nouveau. Une
 * commande réduite entre-temps en aurait trop ; les caisses déjà prêtes passent avant elles. Chaque commande est
 * ramenée à son propre besoin, sans juger ce que les autres ont promis : la feuille signale un lot trop engagé.
 * Rend les clients dont une caisse a été réduite, pour que l'écran les nomme.
 */
export async function recalerApresLevee(tx: Prisma.TransactionClient, userId: string, lots: readonly number[]): Promise<string[]> {
  const commandes = await tx.commandeClient.findMany({ where: { userId, statut: { in: ['a_confirmer', 'confirmee'] }, affectations: { some: { recolteId: { in: [...lots] } } } }, select: { id: true, clientNom: true }, orderBy: [{ dateLivraison: 'asc' }, { id: 'asc' }] })
  const clients = new Set<string>()
  for (const { id, clientNom } of commandes) if ((await recalerLots(tx, userId, id, false, [], lots)).length) clients.add(clientNom)
  return [...clients]
}

/**
 * Recalage sur ce que les lots ont de libre. S'il rend des caisses, la commande n'est plus « Prête » :
 * reportée ou changée de jour, elle gardait cet état sans ses caisses (contre-relecture du 2027-01-01).
 */
async function recalerAuLibre(tx: Prisma.TransactionClient, userId: string, id: string): Promise<LotsLiberes> {
  const liberes = await recalerLots(tx, userId, id, true)
  if (liberes.length) await tx.commandeClient.updateMany({ where: { id, userId }, data: { preparation: 'a_preparer' } })
  return liberes
}

export async function modifierCommande(userId: string, id: string, contenu: ContenuCommande, lue: VersionLue): Promise<{ liberes: LotsLiberes }> {
  return prisma.$transaction(async (tx) => {
    await verrouillerAffectations(tx, userId)
    const commande = await verrouillerVersion(tx, userId, id, lue)
    if (!estAHonorer(commande.statut)) throw new ErreurCommande('Une commande livrée ou annulée ne se modifie plus. Rouvrez-la d’abord.', 409)
    const { donnees, lignes } = await preparer(tx, userId, contenu, commande.clientId)
    const { produits } = await lireSuivi(tx, userId, commande)
    refuserSousLeServi(produits, commande, donnees.clientId, lignes)
    // Un autre jour de livraison peut rendre actives des caisses qui ne comptaient plus (lot périmé à
    // l'ancienne date, réservé depuis à une autre commande), ou les périmer : elles se recalent alors.
    const autreJour = +donnees.dateLivraison !== +commande.dateLivraison
    if (memesLignes(commande.lignes, lignes)) {
      await tx.commandeClient.update({ where: { id }, data: { ...donnees, ...INCREMENT_VERSION } })
      return { liberes: autreJour ? await recalerAuLibre(tx, userId, id) : [] }
    }
    await tx.ligneCommandeClient.deleteMany({ where: { commandeId: id } })
    await tx.commandeClient.update({ where: { id }, data: { ...donnees, lignes: { create: lignes } } })
    // Ramenée à ce qui est déjà parti, elle est livrée. Sinon, elle se prépare de nouveau.
    await ajusterStatut(tx, userId, id)
    // Réduite ou privée d'un produit, elle ne garde pas de côté plus qu'elle ne demande.
    return { liberes: await recalerLots(tx, userId, id, autreJour) }
  })
}

export async function changerStatutCommande(userId: string, id: string, statut: StatutCommande, lue: VersionLue, motif: string | null = null): Promise<{ aReaffecter: LotsLiberes }> {
  return prisma.$transaction(async (tx) => {
    await verrouillerAffectations(tx, userId)
    const commande = await verrouillerVersion(tx, userId, id, lue)
    const { produits } = await lireSuivi(tx, userId, commande)
    // Un bon livré suffit : en « cagettes », aucune quantité ne se déduit.
    const entamee = commande.bons.some((b) => b.statut === 'livre'), reste = produits.some((p) => p.reste > 0)
    if (!estAHonorer(statut) && estAHonorer(commande.statut)) {
      const enAttente = commande.bons.find((b) => bonALivrer(b))
      if (enAttente) throw new ErreurCommande(`${nomDuBon(enAttente).replace(/^./, (l) => l.toUpperCase())} attend encore pour cette commande. ${enAttente.statut === 'brouillon' ? 'Supprimez-le ou livrez-le' : 'Marquez-le livré ou annulez-le'} d’abord.`, 409)
      if (statut === 'annulee' && entamee) throw new ErreurCommande('Une partie de cette commande est déjà livrée. Soldez son reste au lieu de l’annuler.', 409)
      if (statut === 'livree' && entamee && reste && !motif) throw new ErreurCommande('Indiquez pourquoi le reste ne sera pas livré', 400)
    }
    await tx.commandeClient.update({ where: { id }, data: { statut, soldeMotif: statut === 'livree' && entamee && reste ? motif : null, ...(estAHonorer(statut) && !estAHonorer(commande.statut) && { preparation: 'a_preparer' }), ...INCREMENT_VERSION } })
    // Rouverte, elle ne reprend de ses anciennes caisses que ce que les lots ont encore de libre.
    return { aReaffecter: estAHonorer(statut) && !estAHonorer(commande.statut) ? await recalerLots(tx, userId, id, true) : [] }
  })
}

/** Le reste part un autre jour. Les bons déjà faits gardent le leur ; les caisses se recalent sur ce qui est libre ce jour-là. */
export async function reporterCommande(userId: string, id: string, dateLivraison: string, lue: VersionLue): Promise<{ aReaffecter: LotsLiberes }> {
  return prisma.$transaction(async (tx) => {
    await verrouillerAffectations(tx, userId)
    const commande = await verrouillerVersion(tx, userId, id, lue)
    if (!estAHonorer(commande.statut)) throw new ErreurCommande('Cette commande est close. Rouvrez-la pour la reporter.', 409)
    await tx.commandeClient.update({ where: { id }, data: { dateLivraison: new Date(`${dateLivraison}T00:00:00Z`), ...INCREMENT_VERSION } })
    return { aReaffecter: await recalerAuLibre(tx, userId, id) }
  })
}
