/** Commandes des clients (#14) : lecture avec la couverture par les récoltes, et écritures. */
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION, versionFichePerimee, type VersionLue } from '@/lib/api/version-fiche'
import { aujourdhuiPiece } from '@/lib/facture-regles'
import { getRecoltesPrevuesDetail } from '@/lib/planification'
import { peremptionDepassee } from '@/lib/recolte/peremption'
import { UNITES_QUANTITE, uniteQuantiteRecolte, type UniteQuantite } from '@/lib/recolte/projection'
import { rendementEffectif, chargerSurchargesRendement } from '@/lib/recolte/rendement-effectif'
import { visibiliteReferentiel } from '@/lib/referentiel-communaute'
import { chargerIdsRecoltesHorsStock } from '@/lib/stocks-helpers'
import { anneeIso, besoinsParSemaine, etalerRecolte, lundiDe, lundiDeSemaineIso, type Apport, type BesoinSemaine, type Quantite } from './couverture'
import { bonALivrer, estAHonorer, type ContenuCommande, type StatutCommande } from './regles'

/** Même clé, autre contenu : le premier envoi avait bien été enregistré. */
export const CODE_COMMANDE_DEJA_CREEE = 'COMMANDE_DEJA_CREEE'

export class ErreurCommande extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message)
  }
}

const RELATIONS = {
  lignes: { orderBy: { ordre: 'asc' }, include: { espece: { select: { nom: true } } } },
  bon: { select: { id: true, numero: true, statut: true } },
} satisfies Prisma.CommandeClientInclude
type CommandeLue = Prisma.CommandeClientGetPayload<{ include: typeof RELATIONS }>

export type CommandeVue = {
  id: string
  clientId: number | null
  clientNom: string
  dateLivraison: string
  statut: StatutCommande
  notes: string | null
  version: number
  enRetard: boolean
  /** Bon de livraison né de la commande ; annulé ou retourné, il ne compte plus. */
  bon: { id: string; numero: string; statut: string } | null
  lignes: { especeId: string | null; produit: string; quantite: number; unite: UniteQuantite }[]
}
export type ProduitProposable = { especeId: string; nom: string; unite: UniteQuantite }
/** `previsionInconnue` : une culture créée doit en donner, mais son espèce n'a pas de rendement. */
export type BesoinVu = BesoinSemaine & { nom: string; previsionInconnue: boolean }
export type TableauCommandes = {
  aujourdhui: string
  semaines: { lundi: string; besoins: BesoinVu[]; commandes: CommandeVue[] }[]
  produits: ProduitProposable[]
}

function vue(commande: CommandeLue, aujourdhui: string): CommandeVue {
  const dateLivraison = commande.dateLivraison.toISOString().slice(0, 10)
  return {
    id: commande.id,
    clientId: commande.clientId,
    clientNom: commande.clientNom,
    dateLivraison,
    statut: commande.statut as StatutCommande,
    notes: commande.notes,
    version: commande.version,
    enRetard: estAHonorer(commande.statut) && dateLivraison < aujourdhui,
    bon: commande.bon && !['annule', 'retourne'].includes(commande.bon.statut) ? commande.bon : null,
    lignes: commande.lignes.map((l) => ({
      especeId: l.especeId,
      // Le nom du moment suit la fiche ; celui de la commande reste si elle a disparu.
      produit: l.especeId ? l.espece?.nom ?? l.especeId : l.produit,
      quantite: l.quantite,
      unite: l.unite as UniteQuantite,
    })),
  }
}

const uniteConnue = (unite: string | null): UniteQuantite =>
  UNITES_QUANTITE.includes(unite as UniteQuantite) ? (unite as UniteQuantite) : 'kg'

/** Légumes récoltés encore à la ferme et vendables aujourd'hui, hors lots mis en vente dans la boutique. */
async function chargerStocks(userId: string, aujourdhui: string): Promise<Quantite[]> {
  const enBoutique = await chargerIdsRecoltesHorsStock(userId)
  const lots = await prisma.recolte.findMany({
    where: { userId, statut: 'en_stock', id: { notIn: enBoutique } },
    select: { especeId: true, unite: true, quantite: true, stockDisponibleCommercial: true, datePeremption: true },
  })
  return lots
    .filter((lot) => !peremptionDepassee(lot.datePeremption, `${aujourdhui}T12:00:00Z`))
    .map((lot) => ({
      especeId: lot.especeId,
      unite: uniteConnue(lot.unite),
      quantite: lot.stockDisponibleCommercial ?? lot.quantite,
    }))
}

/** Récoltes attendues des cultures CRÉÉES : une suggestion de rotation n'est pas une promesse. */
async function chargerApports(userId: string, annees: number[], enCours: string): Promise<{ apports: Apport[]; inconnus: Map<string, string> }> {
  const apports: Apport[] = []
  /** Par espèce sans rendement, la première semaine où elle se récolte ; une récolte finie ne promet plus rien. */
  const inconnus = new Map<string, string>()
  for (const annee of annees) {
    const { recoltesCreees } = await getRecoltesPrevuesDetail(userId, annee, 'semaine')
    for (const { especeId, unite, quantite, rendementInconnu, periodeNum, fin } of recoltesCreees) {
      const lundi = lundiDeSemaineIso(annee, periodeNum)
      const finie = (fin && lundiDe(fin) > lundi ? lundiDe(fin) : lundi) < enCours
      if (rendementInconnu && !finie && lundi < (inconnus.get(especeId) ?? '9999')) inconnus.set(especeId, lundi)
      apports.push(...etalerRecolte({ especeId, unite, quantite, lundi }, fin))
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

export async function chargerTableauCommandes(userId: string, maintenant: Date = new Date()): Promise<TableauCommandes> {
  const aujourdhui = aujourdhuiPiece(maintenant)
  const enCours = lundiDe(aujourdhui)
  const lues = await prisma.commandeClient.findMany({
    where: { userId, statut: { in: ['a_confirmer', 'confirmee'] } },
    include: RELATIONS,
    orderBy: [{ dateLivraison: 'asc' }, { createdAt: 'asc' }],
    take: 500,
  })
  const commandes = lues.map((c) => vue(c, aujourdhui))
  // Au moins l'année en cours et la suivante : leurs cultures font la liste des
  // produits. Deux ans devant au plus, une date saisie de travers ne lance pas dix
  // calculs. L'année d'avant pour une récolte d'automne qui dure jusqu'en hiver.
  const premiere = anneeIso(enCours)
  const derniere = Math.min(premiere + 2, Math.max(premiere + 1, ...commandes.map((c) => anneeIso(lundiDe(c.dateLivraison)))))
  const annees = Array.from({ length: derniere - premiere + 2 }, (_, i) => premiere - 1 + i)
  const [stocks, { apports, inconnus }] = await Promise.all([chargerStocks(userId, aujourdhui), chargerApports(userId, annees, enCours)])

  const besoins = besoinsParSemaine(
    commandes.flatMap((c) =>
      c.lignes.flatMap((l) =>
        l.especeId
          ? [{ especeId: l.especeId, unite: l.unite, quantite: l.quantite, lundi: lundiDe(c.dateLivraison), confirmee: c.statut === 'confirmee' }]
          : [],
      ),
    ),
    apports,
    stocks,
    enCours,
  )
  const noms = new Map(commandes.flatMap((c) => c.lignes.flatMap((l) => (l.especeId ? [[l.especeId, l.produit] as const] : []))))
  const semaines = new Map<string, TableauCommandes['semaines'][number]>()
  for (const commande of commandes) {
    const lundi = lundiDe(commande.dateLivraison) < enCours ? enCours : lundiDe(commande.dateLivraison)
    const semaine = semaines.get(lundi) ?? {
      lundi,
      besoins: (besoins.get(lundi) ?? [])
        .map((b) => ({ ...b, nom: noms.get(b.especeId) ?? b.especeId, previsionInconnue: (inconnus.get(b.especeId) ?? '9999') <= lundi }))
        .sort((a, b) => Number(b.verdict === 'manque') - Number(a.verdict === 'manque') || a.nom.localeCompare(b.nom, 'fr')),
      commandes: [],
    }
    semaine.commandes.push(commande)
    semaines.set(lundi, semaine)
  }
  const produits = await chargerProduits(
    userId,
    new Set([
      ...stocks.filter((s) => s.quantite > 0).map((s) => s.especeId),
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
    include: RELATIONS,
    orderBy: [{ dateLivraison: 'desc' }, { createdAt: 'desc' }],
    take: 100,
  })
  return lues.map((c) => vue(c, aujourdhui))
}

export async function lireCommande(userId: string, id: string): Promise<CommandeVue> {
  const commande = await prisma.commandeClient.findFirst({ where: { id, userId }, include: RELATIONS })
  if (!commande) throw new ErreurCommande('Commande introuvable', 404)
  return vue(commande, aujourdhuiPiece(new Date()))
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
    },
    lignes: contenu.lignes.map((l, ordre) => {
      const nom = l.especeId ? noms.get(l.especeId) : l.produit
      if (!nom) throw new ErreurCommande('Un des produits choisis n’existe plus. Choisissez-le de nouveau.', 400)
      return { ordre, especeId: l.especeId, produit: nom, quantite: l.quantite, unite: l.unite }
    }),
  }
}

/** La commande enregistrée dit-elle encore ce que l'écran envoie ? Une espèce se compare par son identifiant. */
function memeSaisie(
  existante: Prisma.CommandeClientGetPayload<{ include: { lignes: true } }>,
  contenu: ContenuCommande,
  confirmee: boolean,
): boolean {
  const lignes = (ls: { especeId: string | null; produit: string; quantite: number; unite: string }[]) =>
    JSON.stringify(ls.map((l) => [l.especeId ?? l.produit, !l.especeId, l.quantite, l.unite]))
  return existante.clientId === contenu.clientId
    && existante.dateLivraison.toISOString().slice(0, 10) === contenu.dateLivraison
    && (existante.notes || null) === (contenu.notes || null)
    && lignes(existante.lignes) === lignes(contenu.lignes)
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
async function verrouiller(tx: Prisma.TransactionClient, userId: string, id: string, lue: VersionLue) {
  await tx.$queryRaw`SELECT id FROM commandes_clients WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
  const commande = await tx.commandeClient.findFirst({ where: { id, userId } })
  if (!commande) throw new ErreurCommande('Commande introuvable', 404)
  if (versionFichePerimee(lue, commande)) throw new FicheModifieeAilleurs('Commande', commande.version)
  return commande
}

/**
 * Le bon livré solde la commande entière : passée de 3 à 30 kg après l'émission
 * d'un bon de 3 kg, elle se fermait sur 3 kg (revue du 2026-12-27). Tant que le
 * bon attend sa livraison, client et quantités ne changent plus ; la date et la
 * note restent libres.
 */
async function refuserSiBonEnCours(tx: Prisma.TransactionClient, commande: { id: string; clientId: number | null; bonId: string | null }, clientId: number, lignes: { especeId: string | null; produit: string; quantite: number; unite: string }[]) {
  if (!commande.bonId) return
  const bon = await tx.documentCommercial.findUnique({ where: { id: commande.bonId }, select: { numero: true, statut: true } })
  if (!bon || !bonALivrer(bon)) return
  const actuelles = await tx.ligneCommandeClient.findMany({ where: { commandeId: commande.id }, orderBy: { ordre: 'asc' } })
  // Une espèce se compare par son identifiant : son nom a pu changer depuis.
  const empreinte = (ls: { especeId: string | null; produit: string; quantite: number; unite: string }[]) =>
    JSON.stringify(ls.map((l) => [l.especeId ?? l.produit, !l.especeId, l.quantite, l.unite]))
  if (clientId === commande.clientId && empreinte(actuelles) === empreinte(lignes)) return
  throw new ErreurCommande(
    bon.statut === 'brouillon'
      ? 'Un bon de livraison en brouillon reprend déjà cette commande. Supprimez ce brouillon, changez la commande, puis préparez le bon de nouveau.'
      : `Le bon de livraison ${bon.numero} est déjà émis pour cette commande. Annulez-le avant de changer le client, les produits ou les quantités.`,
    409,
  )
}

export async function modifierCommande(userId: string, id: string, contenu: ContenuCommande, lue: VersionLue): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const commande = await verrouiller(tx, userId, id, lue)
    if (!estAHonorer(commande.statut)) throw new ErreurCommande('Une commande livrée ou annulée ne se modifie plus. Rouvrez-la d’abord.', 409)
    const { donnees, lignes } = await preparer(tx, userId, contenu, commande.clientId)
    await refuserSiBonEnCours(tx, commande, donnees.clientId, lignes)
    await tx.ligneCommandeClient.deleteMany({ where: { commandeId: id } })
    await tx.commandeClient.update({ where: { id }, data: { ...donnees, ...INCREMENT_VERSION, lignes: { create: lignes } } })
  })
}

export async function changerStatutCommande(userId: string, id: string, statut: StatutCommande, lue: VersionLue): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await verrouiller(tx, userId, id, lue)
    await tx.commandeClient.update({ where: { id }, data: { statut, ...INCREMENT_VERSION } })
  })
}
