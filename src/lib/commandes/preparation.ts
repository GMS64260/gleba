/**
 * Feuille de préparation d'un jour de livraison (évolution du 2026-12-27) : ce
 * qu'il faut prendre en stock, cueillir ou trouver, puis le détail par client.
 *
 * Mettre un lot de côté est une intention : aucune vente, aucune sortie de
 * stock. Le bon de livraison reprend ces lots, et lui seul les sort.
 */
import { CODE_LOT_CHANGE } from '@/lib/api/lot-change'
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { INCREMENT_VERSION, type VersionLue } from '@/lib/api/version-fiche'
import { numeroLotRecolte } from '@/lib/etiquettes/caisse'
import { aujourdhuiPiece } from '@/lib/facture-regles'
import { jourPeremptionFr } from '@/lib/recolte/peremption'
import type { UniteQuantite } from '@/lib/recolte/projection'
import { formatQuantite } from '@/lib/recolte/quantites'
import { estAuMillieme } from '@/lib/stocks/milliemes'
import { recolteDeLigne } from './livraisons'
import { estAHonorer, type ContenuPreparation } from './regles'
import { ErreurCommande, chargerBesoins, lireAHonorer, retenuDe, verrouillerVersion, type CommandeVue } from './service'
import { SELECT_LOT_JUGE, chargerLotsEcartes } from './lots-ecartes'
import { chargerLots, recolteATemps } from './stock-promis'
import { verrouillerAffectations } from './verrou'

export type ProduitFeuille = {
  cle: string
  especeId: string | null
  nom: string
  unite: UniteQuantite
  total: number
  /** Déjà mis de côté. */
  enStock: number
  /** En stock, libre à cette date, pas encore mis de côté. */
  aChoisir: number
  aCueillir: number
  /** Part de `aCueillir` que ni un lot libre ni une récolte prévue ne couvre. `null` : produit que Gleba ne suit pas. */
  introuvable: number | null
  /** Ce qui manque pour toute la journée, quand la feuille ne montre qu'une tournée. */
  manqueJour: number
}
export type LotProposable = {
  id: number
  numero: string
  especeId: string
  unite: UniteQuantite
  jusquAu: string | null
  /** Jour de récolte : le lot ne se propose pas pour une livraison d'avant. */
  recolteLe: string
  libre: number
  /** Mis de côté pour d'autres commandes. */
  reserves: { commandeId: string; clientNom: string; quantite: number }[]
}
export type FeuillePreparation = {
  aujourdhui: string
  jour: string
  /** Jours qui portent une commande confirmée. */
  jours: { jour: string; commandes: number }[]
  tournees: string[]
  tournee: string | null
  produits: ProduitFeuille[]
  commandes: CommandeVue[]
  lots: LotProposable[]
}

const millieme = (n: number) => Math.round(n * 1000) / 1000
const somme = (ns: number[]) => millieme(ns.reduce((s, n) => s + n, 0))
const memeUnite = (a: { especeId: string | null; unite: string }) => (b: { especeId: string | null; unite: string }) => a.especeId === b.especeId && a.unite === b.unite

export async function chargerPreparation(userId: string, voulu: { jour?: string | null; tournee?: string | null } = {}, maintenant: Date = new Date()): Promise<FeuillePreparation> {
  const aujourdhui = aujourdhuiPiece(maintenant)
  const toutes = await lireAHonorer(userId, aujourdhui)
  // Une commande en retard se prépare aujourd'hui.
  const jourDe = (c: CommandeVue) => (c.dateLivraison < aujourdhui ? aujourdhui : c.dateLivraison)
  const confirmees = toutes.filter((c) => c.statut === 'confirmee' && c.suivi.some((p) => p.reste > 0))
  const jours = [...new Set(confirmees.map(jourDe))].sort().map((jour) => ({ jour, commandes: confirmees.filter((c) => jourDe(c) === jour).length }))
  const jour = voulu.jour || jours[0]?.jour || aujourdhui
  const duJour = confirmees.filter((c) => jourDe(c) === jour)
  const tournees = [...new Set(duJour.flatMap((c) => c.tournee ?? []))].sort((a, b) => a.localeCompare(b, 'fr'))
  const tournee = voulu.tournee && tournees.includes(voulu.tournee) ? voulu.tournee : null
  const commandes = duJour.filter((c) => !tournee || c.tournee === tournee)

  const { besoins, ferme } = await chargerBesoins(userId, toutes, aujourdhui)
  // Un lot vendu ou jeté en partie depuis ne sert plus tout ce qu'on y avait mis de
  // côté : ce qui en reste va aux commandes confirmées, dans l'ordre des livraisons.
  const tenus = new Map<string, number>()
  const ordre = [...toutes].sort((a, b) => Number(b.statut === 'confirmee') - Number(a.statut === 'confirmee') || (jourDe(a) < jourDe(b) ? -1 : jourDe(a) > jourDe(b) ? 1 : 0))
  for (const l of ferme.lots) {
    let reste = l.libre
    for (const c of ordre) {
      const part = Math.min(reste, retenuDe(c, l))
      if (part > 0) tenus.set(`${c.id}|${l.id}`, part)
      reste = millieme(reste - part)
    }
  }
  const produits = new Map<string, ProduitFeuille>()
  for (const c of commandes) {
    for (const p of c.suivi) {
      if (p.reste <= 0) continue
      const cle = `${p.especeId ?? p.produit}|${p.unite}`
      const ligne = produits.get(cle) ?? { cle, especeId: p.especeId, nom: p.produit, unite: p.unite, total: 0, enStock: 0, aChoisir: 0, aCueillir: 0, introuvable: null, manqueJour: 0 }
      const enStock = Math.min(p.reste, somme(ferme.lots.filter(memeUnite(p)).map((l) => tenus.get(`${c.id}|${l.id}`) ?? 0)))
      ligne.total = millieme(ligne.total + p.reste)
      ligne.enStock = millieme(ligne.enStock + enStock)
      ligne.aCueillir = millieme(ligne.aCueillir + p.reste - enStock)
      produits.set(cle, ligne)
    }
  }
  for (const p of produits.values()) {
    if (!p.especeId) continue
    p.manqueJour = besoins.find((b) => b.jour === jour && memeUnite(p)(b))?.manque ?? 0
    p.introuvable = Math.min(p.aCueillir, p.manqueJour)
    const libre = somme(ferme.lots.filter(memeUnite(p)).filter((l) => l.jusquAu === null || l.jusquAu >= jour).filter((l) => recolteATemps(l, jour, aujourdhui)).map((l) => Math.max(0, l.libre - somme(toutes.map((c) => retenuDe(c, l))))))
    p.aChoisir = Math.min(libre, millieme(p.aCueillir - p.introuvable))
    p.aCueillir = millieme(p.aCueillir - p.aChoisir)
  }

  const proposables = ferme.lots.filter((l) => l.physique > 0 && commandes.some((c) => c.suivi.some(memeUnite(l)) || c.lots.some((x) => x.recolteId === l.id)))
  const fiches = new Map((await prisma.recolte.findMany({
    where: { userId, id: { in: proposables.map((l) => l.id) } },
    select: { id: true, recolteOrigineId: true, date: true, especeId: true, espece: { select: { nom: true } }, culture: { select: { planche: { select: { nom: true } } } } },
  })).map((r) => [r.id, r]))
  return {
    aujourdhui, jour, jours, tournees, tournee, commandes,
    produits: [...produits.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'fr')),
    lots: proposables.map((l) => {
      const fiche = fiches.get(l.id)!
      return {
        id: l.id, especeId: l.especeId, unite: l.unite, jusquAu: l.jusquAu, recolteLe: l.recolteLe, libre: l.libre,
        numero: numeroLotRecolte({ ...fiche, planche: fiche.culture?.planche?.nom, espece: fiche.espece.nom || fiche.especeId }),
        reserves: toutes.map((c) => ({ commandeId: c.id, clientNom: c.clientNom, quantite: retenuDe(c, l) })).filter((r) => r.quantite > 0),
      }
      // Le plus proche de sa date part le premier ; sans date, après.
    }).sort((a, b) => ((a.jusquAu ?? '9999') < (b.jusquAu ?? '9999') ? -1 : (a.jusquAu ?? '9999') > (b.jusquAu ?? '9999') ? 1 : a.id - b.id)),
  }
}

/** État, responsable et lots mis de côté d'une commande, d'un seul geste. */
export async function enregistrerPreparation(userId: string, id: string, contenu: ContenuPreparation, lue: VersionLue): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // Deux feuilles ouvertes ne mettent pas le même kilo de côté pour deux clients.
    await verrouillerAffectations(tx, userId)
    const commande = await verrouillerVersion(tx, userId, id, lue)
    if (!estAHonorer(commande.statut)) throw new ErreurCommande('Cette commande est close : elle ne se prépare plus.', 409)
    await verifierLots(tx, userId, id, contenu)
    // L'écran montre ce qui attend : ce qu'un bon livré a déjà sorti de ces lots s'y ajoute, caisse par caisse
    // et avant elles. Ajouté à la première, il faisait porter à une caisse à livrer le nom d'une autre.
    const choisis = new Set(contenu.lots.map((l) => l.recolteId))
    const parties = commande.bons.filter((b) => b.statut === 'livre').flatMap((b) => b.lignes).flatMap((l) => {
      const recolteId = recolteDeLigne(l)
      return recolteId !== null && choisis.has(recolteId) ? [{ recolteId, quantite: l.quantite, caisse: l.caisse }] : []
    })
    const maintenant = Date.now()
    await tx.affectationCommande.deleteMany({ where: { commandeId: id } })
    await tx.affectationCommande.createMany({
      data: [...parties, ...contenu.lots].map((l, rang) => ({
        commandeId: id, recolteId: l.recolteId, quantite: millieme(l.quantite), caisse: l.caisse,
        // Les caisses se relisent dans cet ordre : écrites au même instant, rien ne le garantissait.
        createdAt: new Date(maintenant + rang),
      })),
    })
    await tx.commandeClient.update({ where: { id }, data: { preparation: contenu.preparation, responsable: contenu.responsable, ...INCREMENT_VERSION } })
  })
}

async function verifierLots(tx: Prisma.TransactionClient, userId: string, id: string, { lots }: ContenuPreparation) {
  if (!lots.length) return
  const aujourdhui = aujourdhuiPiece(new Date())
  const { lots: ferme } = await chargerLots(userId, aujourdhui, tx)
  const commandes = await lireAHonorer(userId, aujourdhui, tx)
  const commande = commandes.find((c) => c.id === id)
  if (!commande) throw new ErreurCommande('Commande introuvable', 404)
  const parLot = new Map<number, number>()
  for (const l of lots) parLot.set(l.recolteId, millieme((parLot.get(l.recolteId) ?? 0) + l.quantite))
  // Bloqué pendant que la feuille était ouverte : « plus en stock » envoyait chercher une caisse bien présente.
  const absents = [...parLot.keys()].filter((id) => !ferme.some((f) => f.id === id))
  for (const motif of (await chargerLotsEcartes(tx, userId, absents.length ? await tx.recolte.findMany({ where: { userId, id: { in: absents } }, select: SELECT_LOT_JUGE }) : [])).values()) {
    throw new ErreurCommande(`Un des lots choisis ne peut pas être livré. ${motif.replace(/[.\s]+$/, '')}. Mettez sa caisse à l’écart et choisissez un autre lot.`, 409)
  }
  const choisis = [...parLot].map(([lotId, quantite]) => {
    const lot = ferme.find((f) => f.id === lotId)
    if (!lot) throw new ErreurCommande('Un des lots choisis n’est plus en stock. Rechargez la feuille, puis choisissez-en un autre.', 409)
    if (lots.some((l) => l.recolteId === lotId && l.especeLue !== undefined && l.especeLue !== lot.especeId)) {
      throw new ErreurCommande('Un des lots choisis a été rangé sous une autre espèce depuis l’ouverture de cette feuille : rien n’est enregistré. La feuille vient d’être relue, vérifiez les lots de chaque produit, puis enregistrez à nouveau.', 409, CODE_LOT_CHANGE)
    }
    const demande = commande.suivi.find(memeUnite(lot))
    if (!demande) throw new ErreurCommande('Un des lots choisis ne correspond à aucun produit de cette commande.', 400)
    if (lot.unite !== 'kg' && lots.some((l) => l.recolteId === lotId && !Number.isInteger(l.quantite))) throw new ErreurCommande('Les pièces, les bottes et les tiges se comptent : indiquez un nombre entier', 400)
    // 0,0004 kg, saisi pour 0,4, s'arrondissait à zéro : la caisse disparaissait et la commande restait
    // « Prête » (fiche du 2026-12-31). Refusé ici, avant que la préparation précédente ne soit remplacée.
    if (lot.unite === 'kg' && lots.some((l) => l.recolteId === lotId && !estAuMillieme(l.quantite))) throw new ErreurCommande(`« ${demande.produit} » : un poids se note au gramme près, soit trois chiffres après la virgule. Corrigez la quantité de la caisse.`, 400)
    if (lot.jusquAu && lot.jusquAu < commande.dateLivraison) {
      throw new ErreurCommande(`Un lot de « ${demande.produit} » se vend jusqu’au ${jourPeremptionFr(lot.jusquAu)}, avant cette livraison. Choisissez-en un autre.`, 409)
    }
    // Pesé pour le lendemain : invendable le jour de la livraison, il n'est pas mis de côté pour elle.
    if (!recolteATemps(lot, commande.dateLivraison, aujourdhui)) {
      throw new ErreurCommande(`Un lot de « ${demande.produit} » est daté du ${jourPeremptionFr(lot.recolteLe)}, après cette livraison. Choisissez-en un autre, ou corrigez la date de la récolte.`, 409)
    }
    const autres = commandes.filter((c) => c.id !== id).map((c) => ({ clientNom: c.clientNom, quantite: retenuDe(c, lot) })).filter((a) => a.quantite > 0)
    const reste = Math.max(0, millieme(lot.libre - somme(autres.map((a) => a.quantite))))
    if (quantite > reste + 1e-6) {
      const pris = autres.length ? ` : ${autres.map((a) => `${formatQuantite(a.quantite, lot.unite)} pour ${a.clientNom}`).join(', ')}` : ''
      throw new ErreurCommande(`Il reste ${formatQuantite(reste, lot.unite)} de libre dans ce lot de « ${demande.produit} »${pris}. Réduisez la quantité ou prenez un autre lot.`, 409)
    }
    return { lot, demande, quantite }
  })
  for (const demande of new Set(choisis.map((c) => c.demande))) {
    const pris = somme(choisis.filter((c) => c.demande === demande).map((c) => c.quantite))
    if (pris > demande.reste + 1e-6) throw new ErreurCommande(`Vous mettez de côté ${formatQuantite(pris, demande.unite)} de « ${demande.produit} » pour ${formatQuantite(demande.reste, demande.unite)} à livrer. Réduisez la quantité.`, 400)
  }
}
