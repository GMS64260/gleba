/**
 * Suivi d'un lot : d'où il vient, ce qu'on en a fait, ce qu'il en reste et à qui
 * il est parti. Lecture seule, bornée à l'exploitation. Les quantités viennent
 * des mouvements de stock ; une vente ancienne, faite d'un bloc sur la fiche du
 * lot, vient de la fiche.
 */
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { quantiteBois } from '@/lib/commercial/stock-types'
import { cleFruits, libelleFruits, lireStockLie } from '@/lib/boutique/stock-lie'
import { stockDuLotFromage } from '@/lib/elevage/stock-fromage'
import { stockRestantLotOeufs } from '@/lib/elevage/stock-oeufs'
import { FENETRE_BILAN_LAIT_JOURS } from '@/lib/elevage/bilan-lait'
import { formatNombre } from '@/lib/format-utils'
import { verdictDarLegume } from '@/lib/recolte/dar'
import { chargerVerdictsDarFruits, chargerVerdictsDarTransformes } from '@/lib/verger/dar'
import { resteAvecBoutique, stockBoutiqueDuLot } from '@/lib/comptabilite/conciliation-recoltes'
import { chargerIdsRecoltesHorsStock } from '@/lib/stocks-helpers'
import { jourAffiche, jourCivilStocke } from '@/lib/jour-civil'
import { SUFFIXE_LOT_DESIGNE } from '@/lib/stocks/sortie-lots'
import { cibleDe, SELECT_LOT_CIBLE } from '@/lib/verger/cible'
import { messagesBlocages } from './blocage.server'
import { chargerLotsEnCaisse, chargerTicketsCaisse } from './caisse-lots'
import { cleLot, COLONNES, type RefLot, type TypeLot } from './blocage'
import { nomDuLot } from './nom-lot.server'
import { quantiteTrace, soldeLot, type ClientTrace, type EvenementBlocage, type Lien, type LotTrace, type PreparationTrace, type SortieTrace, type TraceLot } from './trace'

type Tx = Prisma.TransactionClient
const jour = (d: Date) => jourCivilStocke(d)!
const net = (n: number) => Math.round(n * 1000) / 1000
/** Lots que Gleba choisit lui-même, le plus ancien d'abord. */
const CHOISIS_PAR_GLEBA: readonly TypeLot[] = ['oeufs', 'ruche']
const CANAUX_AUTRES: Record<string, string> = {
  perte: 'Perte', consomme: 'Consommation de la ferme', utilise: 'Utilisé à la ferme', don: 'Don',
  caisse_perte: 'Perte au marché', caisse_don: 'Don au marché', caisse_personnel: 'Consommation de la ferme', caisse_transformation: 'Transformation',
  destruction: 'Destruction', autoconsommation: 'Consommation de la ferme', casse: 'Casse', ajustement: 'Ajustement', transformation: 'Transformation',
  sortie_perte: 'Perte', sortie_don: 'Don', sortie_autoconsommation: 'Consommation de la ferme', sortie_transformation: 'Transformation',
}

/** Quantités d'un lot et identifiants à suivre (les parts d'une récolte scindée comptent avec elle). */
async function lireLot(tx: Tx, userId: string, ref: RefLot): Promise<{ lot: LotTrace; ids: (number | string)[] } | null> {
  const nom = await nomDuLot(tx, userId, ref)
  if (!nom) return null
  const id = Number(ref.id)
  const lot = (v: Pick<LotTrace, 'date' | 'unite' | 'produit' | 'restant'>, ids: (number | string)[] = [id]) =>
    ({ lot: { ...ref, nom, ...v, produit: net(v.produit), restant: net(Math.max(0, v.restant)), enCaisse: 0, utilise: null }, ids })
  switch (ref.type) {
    case 'recolte': {
      const vise = await tx.recolte.findFirstOrThrow({ where: { id, userId }, select: { recolteOrigineId: true } })
      const racine = vise.recolteOrigineId ?? id
      const parts = await tx.recolte.findMany({ where: { userId, OR: [{ id: racine }, { recolteOrigineId: racine }] }, orderBy: { id: 'asc' }, select: { id: true, date: true, unite: true, quantite: true, statut: true, stockDisponibleCommercial: true, produitsBoutique: { where: { userId }, select: { stockDispo: true, unite: true } } } })
      // Publiée en boutique : son stock vit sur le produit quand le lot est hors du stock de la ferme. Une part
      // seulement confiée à la boutique laisse le reste à la ferme : les deux emplacements justifient le lot.
      // Les 6,125 kg restés à la ferme étaient dits « sans sortie enregistrée » (fiche du 2026-12-31).
      const confiees = parts.some((p) => p.statut === 'en_stock' && p.produitsBoutique.length)
      const horsStock = new Set(confiees ? await chargerIdsRecoltesHorsStock(userId, tx) : [])
      const restant = parts.filter((p) => p.statut === 'en_stock')
        .reduce((n, p) => n + (p.produitsBoutique.length
          ? resteAvecBoutique(p, stockBoutiqueDuLot(p.unite, p.produitsBoutique), horsStock.has(p.id))
          : p.stockDisponibleCommercial ?? p.quantite), 0)
      const r = lot({ date: jour(parts[0].date), unite: parts[0].unite ?? 'kg', produit: parts.reduce((n, p) => n + p.quantite, 0), restant }, parts.map((p) => p.id))
      return { ...r, lot: { ...r.lot, id: String(racine) } }
    }
    case 'fruit': {
      const r = await tx.recolteArbre.findFirstOrThrow({ where: { id, userId } })
      return lot({ date: jour(r.date), unite: 'kg', produit: r.quantite, restant: r.statut === 'en_stock' ? r.stockDisponibleCommercial ?? r.quantite : 0 })
    }
    case 'bois': {
      const b = await tx.productionBois.findFirstOrThrow({ where: { id, userId } }), q = quantiteBois(b)
      return lot({ date: jour(b.date), unite: q.unite, produit: q.quantite, restant: b.statut === 'en_stock' ? b.stockDisponibleCommercial ?? q.quantite : 0 })
    }
    case 'transforme': {
      const t = await tx.lotTransforme.findFirstOrThrow({ where: { id, userId } })
      return lot({ date: jour(t.date), unite: t.unite, produit: t.quantite, restant: t.stockDisponibleCommercial })
    }
    case 'oeufs': {
      const p = await tx.productionOeuf.findFirstOrThrow({ where: { id, userId }, include: { mouvementsStock: { select: { quantite: true } } } })
      return lot({ date: jour(p.date), unite: 'œufs', produit: Math.max(0, p.quantite - (p.casses ?? 0) - (p.sales ?? 0)), restant: stockRestantLotOeufs({ quantite: p.quantite, casses: p.casses, sales: p.sales, sorties: p.mouvementsStock }) })
    }
    case 'ruche': {
      const r = await tx.productionRuche.findFirstOrThrow({ where: { id, userId }, include: { mouvementsStock: { select: { quantite: true } } } })
      return lot({ date: jour(r.date), unite: r.unite, produit: r.quantite, restant: r.quantite - r.mouvementsStock.reduce((n, m) => n + m.quantite, 0) })
    }
    case 'fromage': {
      const f = await tx.lotFromage.findFirstOrThrow({ where: { id: ref.id, userId }, include: { mouvements: { select: { nbPieces: true, poidsKg: true, type: true } } } })
      return lot({ date: jour(f.dateFabrication), unite: 'pièces', produit: f.nbPieces, restant: stockDuLotFromage(f).restantPieces }, [f.id])
    }
    case 'lait': {
      const c = await tx.collecteLait.findFirstOrThrow({ where: { id: ref.id, userId } })
      // Rattachée à une fabrication, une traite y passe en entier ; sinon elle a rejoint le tank.
      return lot({ date: jour(c.date), unite: 'L', produit: Number(c.quantiteLitres), restant: 0 }, [c.id])
    }
  }
}

/** Sources et dérivés connus : lait et fromage, fruits et produits transformés. */
async function lireParente(tx: Tx, userId: string, ref: RefLot): Promise<{ sources: { ref: RefLot; utilise: LotTrace['utilise'] }[]; derives: { ref: RefLot; utilise: LotTrace['utilise'] }[] }> {
  const vide = { sources: [], derives: [] }
  if (ref.type === 'lait') {
    const c = await tx.collecteLait.findFirst({ where: { id: ref.id, userId, lotFromageId: { not: null } }, select: { lotFromageId: true, quantiteLitres: true } })
    return c ? { ...vide, derives: [{ ref: { type: 'fromage', id: c.lotFromageId! }, utilise: { quantite: Number(c.quantiteLitres), unite: 'L' } }] } : vide
  }
  if (ref.type === 'fromage') {
    const traites = await tx.collecteLait.findMany({ where: { userId, lotFromageId: ref.id }, orderBy: { date: 'asc' }, select: { id: true, quantiteLitres: true } })
    return { ...vide, sources: traites.map((c) => ({ ref: { type: 'lait', id: c.id }, utilise: { quantite: Number(c.quantiteLitres), unite: 'L' } })) }
  }
  if (ref.type !== 'fruit' && ref.type !== 'transforme') return vide
  const id = Number(ref.id), fruit = ref.type === 'fruit'
  const usages = await tx.mouvementStockCommercial.findMany({ where: { userId, ...(fruit ? { fruitId: id, transformationId: { not: null } } : { transformationId: id, fruitId: { not: null } }) }, orderBy: { id: 'asc' }, select: { fruitId: true, transformationId: true, quantite: true, unite: true } })
  const parLot = new Map<number, { quantite: number; unite: string }>()
  for (const u of usages) {
    const autre = (fruit ? u.transformationId : u.fruitId)!, deja = parLot.get(autre)
    parLot.set(autre, { quantite: net((deja?.quantite ?? 0) + u.quantite), unite: u.unite })
  }
  const lies = [...parLot].map(([autre, utilise]) => ({ ref: { type: fruit ? 'transforme' : 'fruit', id: String(autre) } as RefLot, utilise }))
  return fruit ? { ...vide, derives: lies } : { ...vide, sources: lies }
}

type Suivi = { ref: RefLot; ids: (number | string)[]; restant?: number; unite?: string }
/** Stock partagé (`type:référence`) que ce lot peut servir : les commandes y puisent sans nommer de lot. */
async function stockPartage(tx: Tx, userId: string, ref: RefLot): Promise<string | null> {
  if (ref.type === 'oeufs') return 'oeufs:stock'
  if (ref.type === 'ruche') return `ruche:${(await tx.productionRuche.findFirst({ where: { id: Number(ref.id), userId }, select: { produit: true } }))?.produit}`
  if (ref.type === 'fromage') return `fromage:${(await tx.lotFromage.findFirst({ where: { id: ref.id, userId }, select: { typeFromage: true } }))?.typeFromage.trim()}`
  if (ref.type !== 'fruit') return null
  const r = await tx.recolteArbre.findFirst({ where: { id: Number(ref.id), userId }, select: { effectifConcerne: true, arbre: { select: { id: true, nom: true, espece: true, variete: true } }, lotArbres: { select: SELECT_LOT_CIBLE } } })
  return r && `fruit:${cleFruits(libelleFruits(cibleDe(r)))}`
}
const SELECT_FICHE = { nom: true, email: true, telephone: true } as const
const contact = (nom: string | null | undefined, fiche?: { nom: string; email: string | null; telephone: string | null } | null, email?: string | null): ClientTrace | null => {
  const affiche = nom?.trim() || fiche?.nom
  return affiche ? { nom: affiche, email: email || fiche?.email || null, telephone: fiche?.telephone ?? null } : null
}

/** Mouvements du stock commercial : bons, factures, boutique, caisse, pertes et usages. */
async function sortiesCommerciales(tx: Tx, userId: string, { ref, ids }: Suivi): Promise<{ sorties: SortieTrace[]; parFiche: Map<number, number> }> {
  const colonne = COLONNES[ref.type], parFiche = new Map<number, number>()
  if (ref.type === 'lait') return { sorties: [], parFiche }
  const lot = cleLot(ref)
  const mouvements = await tx.mouvementStockCommercial.findMany({
    where: { userId, transformationId: null, OR: [
      { [ref.type === 'transforme' ? 'lotTransformeId' : colonne]: { in: ids } } as Prisma.MouvementStockCommercialWhereInput,
      // Produit de la boutique alimenté par cette récolte.
      ...(ref.type === 'recolte' ? [{ recolteId: null, produitBoutique: { recolteId: { in: ids as number[] } } }] : []),
    ] },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
    select: {
      id: true, nature: true, origineRetourId: true, quantite: true, unite: true, date: true, recolteId: true, fruitId: true, boisId: true, cleIdempotence: true,
      produitBoutique: { select: { recolteId: true } },
      document: { select: { id: true, type: true, numero: true, clientNom: true, clientEmail: true, client: { select: SELECT_FICHE } } },
      facture: { select: { id: true, numero: true, clientNom: true, clientEmail: true, client: { select: SELECT_FICHE } } },
      commandeBoutique: { select: { id: true, numero: true, statut: true, clientNom: true, clientEmail: true, clientTelephone: true } },
    },
  })
  for (const m of mouvements) {
    const fiche = m.recolteId ?? m.fruitId ?? m.boisId ?? m.produitBoutique?.recolteId
    if (fiche != null) parFiche.set(fiche, (parFiche.get(fiche) ?? 0) + m.quantite)
  }
  const tickets = await chargerTicketsCaisse(tx, userId, mouvements.filter((m) => !m.document && !m.facture && !m.commandeBoutique).map((m) => m.id))
  return { parFiche, sorties: mouvements.map((m): SortieTrace => {
    // Une commande de la boutique, une consommation ou un comptage prennent le lot le plus ancien : personne ne l'a désigné.
    const choisi = m.commandeBoutique || (/^(consommation|comptage):/.test(m.cleIdempotence ?? '') && !m.cleIdempotence!.endsWith(SUFFIXE_LOT_DESIGNE))
    const lien: Lien = CHOISIS_PAR_GLEBA.includes(ref.type) || choisi || (ref.type === 'recolte' && m.recolteId == null) ? 'a_verifier' : 'certain'
    const base = { cle: `mouvement:${m.id}`, lot, date: jour(m.date), quantite: m.quantite, unite: ref.type === 'oeufs' ? 'œufs' : ref.type === 'fromage' ? 'pièces' : m.unite, lien, aRemettre: false }
    if (m.document) return { ...base, genre: 'vente', canal: 'Bon de livraison', reference: m.document.numero, href: `/comptabilite/factures?tab=livraisons&document=${m.document.id}`, client: contact(m.document.clientNom, m.document.client, m.document.clientEmail) }
    if (m.facture) return { ...base, genre: 'vente', canal: 'Facture', reference: m.facture.numero, href: `/comptabilite/factures?id=${m.facture.id}`, client: contact(m.facture.clientNom, m.facture.client, m.facture.clientEmail) }
    if (m.commandeBoutique) return { ...base, genre: 'vente', canal: 'Boutique en ligne', reference: m.commandeBoutique.numero, href: '/boutique?tab=commandes', aRemettre: !['livree', 'annulee'].includes(m.commandeBoutique.statut), client: { nom: m.commandeBoutique.clientNom, email: m.commandeBoutique.clientEmail, telephone: m.commandeBoutique.clientTelephone } }
    if (m.nature !== 'livraison') return { ...base, genre: 'autre', canal: CANAUX_AUTRES[m.nature] ?? 'Autre sortie', reference: null, href: null, client: null }
    const ticket = tickets.get(m.id)
    return { ...base, genre: 'vente', canal: 'Caisse du marché', reference: ticket?.numero || null, href: null, client: ticket?.client ?? null }
  }) }
}

/**
 * Commandes de la boutique sur un produit publié depuis une récolte : elles ne
 * laissent pas de mouvement de lot. Ni payée ni livrée, une commande n'a rien
 * sorti : elle est en préparation.
 */
async function commandesDuProduit(tx: Tx, userId: string, { ref, ids }: Suivi, dejaVues: ReadonlySet<string>): Promise<{ sorties: SortieTrace[]; attendues: PreparationTrace[] }> {
  const sorties: SortieTrace[] = [], attendues: PreparationTrace[] = []
  if (ref.type !== 'recolte') return { sorties, attendues }
  const lignes = await tx.ligneCommandeBoutique.findMany({
    where: { mouvementsStock: { none: {} }, commande: { userId, statut: { not: 'annulee' } }, OR: [
      { produit: { recolteId: { in: ids as number[] } } },
      { commande: { venteManuelle: { lignes: { some: { recolteId: { in: ids as number[] } } } } } },
    ] },
    orderBy: { id: 'asc' },
    select: { id: true, nom: true, quantite: true, unite: true, produit: { select: { recolteId: true } }, commande: { select: { numero: true, statut: true, paiementStatut: true, venteManuelleId: true, createdAt: true, clientNom: true, clientEmail: true, clientTelephone: true, venteManuelle: { select: { lignes: { select: { recolteId: true, libelle: true } } } } } } },
  })
  for (const l of lignes) {
    const c = l.commande, comptables = (c.venteManuelle?.lignes ?? []).filter((v) => v.libelle === l.nom || v.libelle.startsWith(`${l.nom} `))
    const nommee = comptables.some((v) => v.recolteId != null && (ids as number[]).includes(v.recolteId))
    // La ligne comptable garde la récolte du jour de la vente : elle tranche quand elle existe.
    if (!nommee && (comptables.some((v) => v.recolteId != null) || !(ids as number[]).includes(l.produit?.recolteId ?? 0))) continue
    if (dejaVues.has(c.numero)) continue
    if (c.statut !== 'livree' && c.paiementStatut !== 'Confirmé' && c.venteManuelleId == null) {
      attendues.push({ cle: `commande:${l.id}`, lot: cleLot(ref), canal: 'Boutique en ligne', reference: c.numero, href: '/boutique?tab=commandes', quantite: l.quantite, unite: l.unite, client: c.clientNom })
      continue
    }
    sorties.push({ cle: `commande:${l.id}`, lot: cleLot(ref), genre: 'vente' as const, canal: 'Boutique en ligne', reference: c.numero, href: '/boutique?tab=commandes', date: jour(c.createdAt), quantite: l.quantite, unite: l.unite, lien: nommee ? 'certain' as const : 'a_verifier' as const, aRemettre: c.statut !== 'livree', client: { nom: c.clientNom, email: c.clientEmail, telephone: c.clientTelephone } })
  }
  return { sorties, attendues }
}

/** Ventes et sorties saisies dans leur atelier, sans passer par le stock commercial. */
async function sortiesNatives(tx: Tx, userId: string, { ref, ids }: Suivi, parFiche: ReadonlyMap<number, number>): Promise<SortieTrace[]> {
  const lot = cleLot(ref), sansDocument = { mouvementsCommerciaux: { none: {} } }
  const SELECT_VENTE = { id: true, client: true, facture: { select: { id: true, numero: true, clientNom: true, clientEmail: true, client: { select: SELECT_FICHE } } } } as const
  type Vente = Prisma.VenteProduitGetPayload<{ select: typeof SELECT_VENTE }>
  const vente = (v: Vente | null | undefined, hrefVente: string) => ({
    genre: 'vente' as const, canal: 'Vente directe', reference: v?.facture?.numero ?? (v ? `Vente ${v.id}` : null),
    href: v?.facture ? `/comptabilite/factures?id=${v.facture.id}` : hrefVente, client: v ? contact(v.facture?.clientNom ?? v.client, v.facture?.client, v.facture?.clientEmail) : null,
  })
  const autre = (type: string) => ({ genre: 'autre' as const, canal: CANAUX_AUTRES[type] ?? 'Autre sortie', reference: null, href: null, client: null })
  const HREF_VENTES = '/elevage?tab=production&sub=ventes'
  switch (ref.type) {
    case 'fruit': case 'bois': case 'recolte': {
      const where = { userId, id: { in: ids as number[] }, statut: { not: 'en_stock' } }
      const fiches = ref.type === 'fruit' ? await tx.recolteArbre.findMany({ where, include: { facture: { select: { numero: true } } } })
        : ref.type === 'bois' ? (await tx.productionBois.findMany({ where, include: { facture: { select: { numero: true } } } })).map((b) => ({ ...b, quantite: quantiteBois(b).quantite }))
          : (await tx.recolte.findMany({ where })).map((r) => ({ ...r, facture: null }))
      const clients = await tx.client.findMany({ where: { userId, id: { in: fiches.flatMap((f) => f.clientId ?? []) } }, select: { id: true, ...SELECT_FICHE } })
      const factures = ref.type === 'recolte' ? await tx.facture.findMany({ where: { userId, id: { in: fiches.flatMap((f) => f.factureId ?? []) } }, select: { id: true, numero: true } }) : []
      const unite = ref.type === 'fruit' ? 'kg' : null
      return fiches.flatMap((f): SortieTrace[] => {
        // La fiche porte sa production entière : ce que ses mouvements ont déjà sorti ne compte pas deux fois.
        const quantite = net(f.quantite - (parFiche.get(f.id) ?? 0))
        if (quantite <= 0) return []
        const sorti = ('dateSortie' in f && f.dateSortie) || f.dateVente || f.date
        const base = { cle: `fiche:${ref.type}:${f.id}`, lot, date: jour(sorti), quantite, unite: unite ?? ('unite' in f && f.unite ? String(f.unite) : ref.type === 'recolte' ? 'kg' : quantiteBois(f as unknown as Parameters<typeof quantiteBois>[0]).unite), lien: 'consommationId' in f && f.consommationId != null ? 'a_verifier' as const : 'certain' as const, aRemettre: false }
        if (f.statut !== 'vendu') return [{ ...base, ...autre(f.statut) }]
        const numero = f.facture?.numero ?? factures.find((x) => x.id === f.factureId)?.numero ?? null
        return [{ ...base, genre: 'vente' as const, canal: 'Vente directe', reference: numero, href: f.factureId ? `/comptabilite/factures?id=${f.factureId}` : null, client: contact(f.clientNom, clients.find((c) => c.id === f.clientId)) }]
      })
    }
    case 'oeufs': {
      const mouvements = await tx.mouvementStockOeuf.findMany({ where: { userId, productionId: { in: ids as number[] }, ...sansDocument }, orderBy: { date: 'asc' } })
      // Le registre des œufs garde sa vente dans un repère écrit par Gleba (`marqueurVenteOeufs`).
      const venteDe = (notes: string | null) => Number(/^\[vente-produit:(\d+)\]/.exec(notes ?? '')?.[1] ?? 0)
      const ventes = await tx.venteProduit.findMany({ where: { userId, id: { in: mouvements.map((m) => venteDe(m.notes)).filter(Boolean) } }, select: SELECT_VENTE })
      return mouvements.map((m) => ({ cle: `oeufs:${m.id}`, lot, date: jour(m.date), quantite: m.quantite, unite: 'œufs', lien: m.type === 'vente' ? 'a_verifier' as const : 'certain' as const, aRemettre: false, ...(m.type === 'vente' ? vente(ventes.find((v) => v.id === venteDe(m.notes)), HREF_VENTES) : autre(m.type)) }))
    }
    case 'ruche': {
      const mouvements = await tx.mouvementStockRuche.findMany({ where: { userId, productionId: { in: ids as number[] }, ...sansDocument }, orderBy: { date: 'asc' }, include: { production: { select: { unite: true } }, venteProduit: { select: SELECT_VENTE } } })
      return mouvements.map((m) => ({ cle: `ruche:${m.id}`, lot, date: jour(m.date), quantite: m.quantite, unite: m.production.unite, lien: 'a_verifier' as const, aRemettre: false, ...(m.type === 'vente' ? vente(m.venteProduit, HREF_VENTES) : autre(m.type)) }))
    }
    case 'fromage': {
      const mouvements = await tx.mouvementFromage.findMany({ where: { userId, lotFromageId: ref.id, ...sansDocument }, orderBy: { date: 'asc' }, include: { venteProduit: { select: SELECT_VENTE } } })
      return mouvements.map((m) => ({ cle: `fromage:${m.id}`, lot, date: jour(m.date), quantite: m.nbPieces || Number(m.poidsKg), unite: m.nbPieces ? 'pièces' : 'kg', lien: 'certain' as const, aRemettre: false, ...(m.type === 'sortie_vente' ? vente(m.venteProduit, HREF_VENTES) : autre(m.type)) }))
    }
    default: return []
  }
}

/**
 * Bons, devis, factures et commandes qui comptent sur ces lots sans les avoir
 * encore sortis. Un lot vidé ne sert plus les commandes d'un stock partagé.
 */
async function preparationsOuvertes(tx: Tx, userId: string, lots: readonly Suivi[], produits: ReadonlyMap<number, string>): Promise<PreparationTrace[]> {
  const cles = new Map<string, string>(lots.flatMap((l) => (['lait', 'oeufs', 'ruche'].includes(l.ref.type) ? [] : l.ids.map((id) => [`${l.ref.type}:${id}`, cleLot(l.ref)] as [string, string]))))
  for (const [id, lot] of produits) cles.set(`boutique:${id}`, lot)
  const partages = new Map<string, string[]>()
  for (const l of lots) {
    const stock = (l.restant ?? 0) > 0 ? await stockPartage(tx, userId, l.ref) : null
    if (stock) partages.set(stock, [...(partages.get(stock) ?? []), cleLot(l.ref)])
  }
  // Œufs et ruche se préparent sur l'article commun, sans désigner de lot.
  for (const stock of partages.keys()) if (/^(oeufs|ruche):/.test(stock)) cles.set(stock, '')
  if (!cles.size) return []
  const articles = [...cles.keys()].map((c) => ({ articleStockType: c.split(':')[0], articleStockId: c.slice(c.indexOf(':') + 1) }))
  const recoltes = lots.flatMap((l) => (l.ref.type === 'recolte' ? l.ids.map(Number) : []))
  const [documents, factures, misDeCote, commandes] = await Promise.all([
    tx.ligneDocumentCommercial.findMany({
      where: { OR: articles, document: { userId, factureId: null, bonLivraison: { is: null }, OR: [{ type: 'devis', statut: { in: ['brouillon', 'emis', 'accepte'] } }, { type: 'livraison', statut: { in: ['brouillon', 'emis'] } }] } },
      select: { id: true, articleStockType: true, articleStockId: true, quantite: true, unite: true, document: { select: { id: true, type: true, numero: true, clientNom: true } } }, orderBy: { id: 'asc' },
    }),
    tx.ligneFacture.findMany({ where: { OR: articles, facture: { userId, type: 'facture', statut: 'brouillon' } }, select: { id: true, articleStockType: true, articleStockId: true, quantite: true, unite: true, facture: { select: { id: true, numero: true, clientNom: true } } }, orderBy: { id: 'asc' } }),
    recoltes.length ? tx.affectationCommande.findMany({ where: { recolteId: { in: recoltes }, commande: { userId, statut: { notIn: ['livree', 'annulee'] } } }, orderBy: { createdAt: 'asc' }, select: { id: true, recolteId: true, quantite: true, recolte: { select: { unite: true } }, commande: { select: { clientNom: true, dateLivraison: true } } } }) : [],
    partages.size ? tx.ligneCommandeBoutique.findMany({
      where: { mouvementsStock: { none: {} }, stockLieType: { in: [...new Set([...partages.keys()].map((c) => c.split(':')[0]))] }, commande: { userId, statut: { notIn: ['livree', 'annulee'] } } },
      select: { id: true, quantite: true, unite: true, stockLieType: true, stockLieRef: true, stockLieConditionnement: true, commande: { select: { numero: true, clientNom: true } } }, orderBy: { id: 'asc' },
    }) : [],
  ])
  const lotsDe = (l: { articleStockType: string | null; articleStockId: string | null }) => {
    const cle = `${l.articleStockType}:${l.articleStockId}`, lot = cles.get(cle)
    return lot ? [{ lot }] : (partages.get(cle) ?? []).map((partage) => ({ lot: partage, possible: true }))
  }
  const unites: Record<string, string> = { oeufs: 'œufs', fromage: 'pièces', fruit: 'kg' }
  return [
    ...documents.flatMap((l) => lotsDe(l).map((lot) => ({ cle: `document:${l.id}`, ...lot, canal: l.document.type === 'devis' ? 'Devis' : 'Bon de livraison', reference: l.document.numero, href: `/comptabilite/factures?tab=${l.document.type === 'devis' ? 'devis' : 'livraisons'}&document=${l.document.id}`, quantite: l.quantite, unite: l.unite, client: l.document.clientNom }))),
    ...factures.flatMap((l) => lotsDe(l).map((lot) => ({ cle: `facture:${l.id}`, ...lot, canal: 'Facture', reference: l.facture.numero, href: `/comptabilite/factures?id=${l.facture.id}`, quantite: l.quantite, unite: l.unite, client: l.facture.clientNom }))),
    ...misDeCote.map((a) => ({ cle: `commande:${a.id}`, lot: cles.get(`recolte:${a.recolteId}`)!, canal: 'Commande', reference: `à livrer le ${jourAffiche(a.commande.dateLivraison)}`, href: '/maraichage/planification/commandes', quantite: a.quantite, unite: a.recolte.unite ?? 'kg', client: a.commande.clientNom })),
    ...commandes.flatMap((l) => {
      const lie = lireStockLie(l)
      return lie ? (partages.get(`${lie.type}:${lie.ref}`) ?? []).map((lot) => ({ cle: `ligne-boutique:${l.id}:${lot}`, lot, possible: true, canal: 'Boutique en ligne', reference: l.commande.numero, href: '/boutique?tab=commandes', quantite: net(l.quantite * lie.conditionnement), unite: unites[lie.type] ?? (lots.find((x) => cleLot(x.ref) === lot)?.unite ?? 'kg'), client: l.commande.clientNom })) : []
    }),
  ]
}

const evenement = (b: Prisma.BlocageLotGetPayload<object>): EvenementBlocage => {
  const type = b.type as TypeLot, id = b[COLONNES[type]]
  return { id: b.id, nom: b.nom, date: jour(b.date), motif: b.motif, auteur: b.auteur, avecDerives: b.avecDerives, leveLe: jourCivilStocke(b.leveLe), motifLevee: b.motifLevee, auteurLevee: b.auteurLevee, type, lot: id != null ? { type, id: String(id) } : null }
}

const LEVEES_AFFICHEES = 200
/** Journal des blocages de l'exploitation, en cours d'abord. `types` : ateliers ouverts au lecteur. */
export async function journalBlocages(userId: string, types: readonly TypeLot[]): Promise<EvenementBlocage[]> {
  const lire = (where: Prisma.BlocageLotWhereInput, take?: number) => prisma.blocageLot.findMany({ where: { userId, type: { in: [...types] }, ...where }, orderBy: { createdAt: 'desc' }, take })
  // Un blocage en cours se voit toujours ; les levées, elles, s'accumulent.
  const [enCours, leves] = await Promise.all([lire({ leveLe: null }), lire({ leveLe: { not: null } }, LEVEES_AFFICHEES)])
  return [...enCours, ...leves].map(evenement)
}

/** `null` : lot inconnu dans ce compte. `clientsVisibles` faux : les noms et contacts sont retirés, les quantités restent. */
export async function chargerTraceLot(userId: string, demande: RefLot, clientsVisibles: boolean): Promise<TraceLot | null> {
  return prisma.$transaction(async (tx) => {
    const lu = await lireLot(tx, userId, demande)
    if (!lu) return null
    const ref: RefLot = { type: lu.lot.type, id: lu.lot.id }
    const parente = await lireParente(tx, userId, ref)
    const charger = async (liste: typeof parente.sources) => (await Promise.all(liste.map(async (l) => {
      const r = await lireLot(tx, userId, l.ref)
      return r && { ...r, lot: { ...r.lot, utilise: l.utilise } }
    }))).filter((r) => r != null)
    const [sources, derives] = await Promise.all([charger(parente.sources), charger(parente.derives)])
    const suivis = [lu, ...derives].map((l) => ({ ref: { type: l.lot.type, id: l.lot.id } as RefLot, ids: l.ids, restant: l.lot.restant, unite: l.lot.unite }))

    const sorties: SortieTrace[] = [], attendues: PreparationTrace[] = []
    const produits = new Map<number, string>()
    for (const s of suivis) {
      const commerciales = await sortiesCommerciales(tx, userId, s)
      const commandes = await commandesDuProduit(tx, userId, s, new Set(commerciales.sorties.flatMap((c) => (c.canal === 'Boutique en ligne' && c.reference ? [c.reference] : []))))
      sorties.push(...commerciales.sorties, ...commandes.sorties, ...await sortiesNatives(tx, userId, s, commerciales.parFiche))
      attendues.push(...commandes.attendues)
      if (s.ref.type === 'recolte') for (const p of await tx.produitBoutique.findMany({ where: { userId, recolteId: { in: s.ids as number[] } }, select: { id: true } })) produits.set(p.id, cleLot(s.ref))
    }
    const [ouvertes, enCaisse] = await Promise.all([
      preparationsOuvertes(tx, userId, suivis, produits),
      chargerLotsEnCaisse(tx, userId, [...suivis.flatMap((s) => s.ids.map((id) => ({ type: s.ref.type as string, id: String(id) }))), ...[...produits.keys()].map((id) => ({ type: 'boutique', id: String(id) }))]),
    ])
    const preparations = [...ouvertes, ...attendues]
    const lots = [lu, ...derives]
    for (const c of enCaisse) {
      const porteur = c.type === 'boutique' ? lots.find((l) => cleLot(l.lot) === produits.get(Number(c.id))) : lots.find((l) => l.lot.type === c.type && l.ids.map(String).includes(c.id))
      if (!porteur) continue
      porteur.lot.enCaisse = net(porteur.lot.enCaisse + c.quantite)
      preparations.push({ cle: `caisse:${c.reference}:${c.type}:${c.id}`, lot: `${porteur.lot.type}:${porteur.lot.id}`, canal: 'Caisse du marché', reference: c.marche, href: '/caisse', quantite: c.quantite, unite: c.unite, client: null })
    }

    // Blocages en cours, avec ceux que les sources font suivre, et tout leur journal.
    const retenus: Record<string, string> = {}
    for (const s of suivis) {
      const message = (await messagesBlocages(tx, userId, s.ref.type, [s.ref.id])).get(s.ref.id)
      if (message) retenus[cleLot(s.ref)] = message
      // Cueilli pendant le délai d'un traitement, parfois noté bien après la vente : le lot le dit, parti ou non
      // (fiche du 2027-01-01).
      else if (s.ref.type === 'recolte') {
        const r = await tx.recolte.findFirst({ where: { id: Number(s.ref.id), userId }, select: { id: true, date: true, cultureId: true, culture: { select: { plancheId: true, planche: { select: { parcelleGeoId: true } } } } } })
        const delai = r && await verdictDarLegume(tx, userId, { id: r.id, date: r.date, cultureId: r.cultureId, plancheId: r.culture?.plancheId ?? null, parcelleId: r.culture?.planche?.parcelleGeoId ?? null })
        if (delai?.blocages.length) retenus[cleLot(s.ref)] = delai.blocages.join(' ')
      } else if (s.ref.type === 'fruit' || s.ref.type === 'transforme') {
        const id = Number(s.ref.id)
        const fruits = s.ref.type === 'fruit' ? await tx.recolteArbre.findMany({ where: { id, userId }, select: { id: true, arbreId: true, lotArbresId: true, parcelleId: true, date: true } }) : []
        const delai = (s.ref.type === 'fruit' ? await chargerVerdictsDarFruits(tx, userId, fruits) : await chargerVerdictsDarTransformes(tx, userId, [id])).get(id)
        if (delai?.blocages.length) retenus[cleLot(s.ref)] = delai.blocages.join(' ')
      }
    }
    const journal = await tx.blocageLot.findMany({ where: { userId, OR: [...lots, ...sources].map((l) => ({ [COLONNES[l.lot.type]]: { in: l.ids } })) as Prisma.BlocageLotWhereInput[] }, orderBy: { createdAt: 'desc' } })

    const inconnus: string[] = []
    for (const l of lots) {
      if (l.lot.type === 'lait') continue
      const transforme = l.lot.type === 'fruit' ? derives.filter((d) => d.lot.type === 'transforme').reduce((n, d) => n + (d.lot.utilise?.quantite ?? 0), 0) : 0
      const { inexplique } = soldeLot(l.lot, sorties.filter((s) => s.unite === l.lot.unite || l.lot.type !== 'fromage'), transforme)
      if (inexplique > 0.0005) inconnus.push(`${l.lot.nom} : ${quantiteTrace(inexplique, l.lot.unite)} sans sortie enregistrée (perte, consommation ou vente non saisie).`)
      else if (inexplique < -0.0005) inconnus.push(`${l.lot.nom} : ${quantiteTrace(-inexplique, l.lot.unite)} de plus sortis que produits. Vérifiez la quantité du lot.`)
    }
    if (ref.type === 'lait' && !derives.length) {
      const debut = new Date(lu.lot.date), fin = new Date(debut.getTime() + FENETRE_BILAN_LAIT_JOURS * 86_400_000)
      const [livraisons, ventes] = await Promise.all([
        tx.livraisonLait.findMany({ where: { userId, date: { gte: debut, lt: fin } }, orderBy: { date: 'asc' }, select: { date: true, litres: true, laiterie: true } }),
        tx.venteProduit.findMany({ where: { userId, type: 'lait', annule: false, date: { gte: debut, lt: fin } }, orderBy: { date: 'asc' }, select: { date: true, quantite: true, unite: true, client: true } }),
      ])
      inconnus.push(`Cette traite n’est rattachée à aucune fabrication : ${quantiteTrace(lu.lot.produit, 'L')} ont pu partir du tank.`)
      for (const l of livraisons) inconnus.push(`Possible : livraison du ${jourAffiche(l.date)}${l.laiterie && clientsVisibles ? ` à ${l.laiterie}` : ''}, ${formatNombre(Number(l.litres), 2)} L.`)
      for (const v of ventes) inconnus.push(`Possible : vente de lait du ${jourAffiche(v.date)}${v.client && clientsVisibles ? ` à ${v.client}` : ''}, ${quantiteTrace(v.quantite, v.unite)}.`)
    }
    return {
      lot: lu.lot, sources: sources.map((s) => s.lot), derives: derives.map((d) => d.lot),
      sorties: sorties.map((s) => (clientsVisibles ? s : { ...s, client: null })).sort((a, b) => a.date.localeCompare(b.date)),
      preparations: preparations.map((p) => (clientsVisibles ? p : { ...p, client: null })),
      blocages: journal.map(evenement), retenus, inconnus, clientsVisibles,
    }
  }, { timeout: 20_000 })
}
