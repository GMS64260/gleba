/**
 * Lecture de la trésorerie (évolution E61) : le solde du jour, ce qui est déjà
 * dû ou attendu, et les prévisions. La projection se calcule dans `tresorerie.ts`.
 *
 * Le solde du jour part d'un solde relevé, jamais d'une supposition :
 * - en banque, les lignes du relevé font foi jusqu'à la dernière importée ;
 *   ensuite, les règlements notés prennent le relais. Un règlement plus ancien
 *   que cette ligne et relié à rien est signalé, pas compté : l'argent est
 *   peut-être déjà dans le relevé. À l'inverse, une ligne reliée à rien est
 *   comptée et signalée : sa pièce est peut-être encore attendue ;
 * - en caisse, les règlements en espèces et les mouvements entre caisse et banque.
 */
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { CODE_FICHE_CHANGEE } from '@/lib/api/etat-vu'
import { formatMontantDevise, formatNombre } from '@/lib/format-utils'
import { jourAffiche, jourCivilStocke } from '@/lib/jour-civil'
import { estFamilleVirement, FAMILLE_ESPECES } from './banque/familles-virement'
import { cleFacture, cleMiroirReglement, cleSourceReglement, pieceDuDossier } from './cle-reglement'
import { deviseCouranteExploitation, monnaieFacture, nomDevise } from './devise-reglement'
import { CHARGES_EMPRUNT, lireEmprunts } from './emprunts.server'
import { chargerEncoursCompta, FIN_DES_TEMPS } from './encours'
import { chargerJournalEncaissements } from './journal-encaissements.server'
import { bucketModuleCompta } from './modules'
import { enCentimes, entierCentimes, ErreurReglement } from './monnaie'
import { collecteTvaFrancaise } from '@/lib/territoires'
import {
  ditOccurrence, joursPrevus, mois, NATURES_PREVISION, plusJours, reporterOccurrences, RYTHMES, vueOccurrence,
  type Flux, type GesteOccurrence, type OccurrenceTraitee, type Manque, type MouvementRealise, type NaturePrevision, type Poche, type PrevisionDemandee, type PrevisionLue, type Rythme, type SoldeDemande, type Tresorerie, type TypePieceTresorerie,
} from './tresorerie'

type Tx = Prisma.TransactionClient
const jourSql = (d: Date) => d.toISOString().slice(0, 10)
const versDate = (jour: string) => new Date(`${jour}T00:00:00.000Z`)
const debutDe = (jour: string) => { const [a, m, j] = jour.split('-').map(Number); return new Date(a, m - 1, j) }
const finDe = (jour: string) => { const [a, m, j] = jour.split('-').map(Number); return new Date(a, m - 1, j, 23, 59, 59, 999) }
const aujourdhui = () => jourCivilStocke(new Date())!
/** Sans échéance écrite, une vente est attendue trente jours après sa date (délai légal entre professionnels). */
const DELAI_VENTE = 30
/** Un chèque ou un virement peut mettre ce temps à passer à la banque : noté juste avant un solde, il n'y est peut-être pas. */
const DELAI_BANQUE = 10
const ESPECES = 'Espèces'

interface MouvementLu extends MouvementRealise { mode: string | null; rapproche: boolean; devise: string | null }

/** Argent sorti entre deux jours : règlements notés, puis dépenses pointées payées sans détail, au jour de la dépense. */
async function lireSorties(userId: string, debut: Date, fin: Date): Promise<MouvementLu[]> {
  const periode = { gte: debut, lte: fin }, dedans = (d: Date) => d >= debut && d <= fin
  const [reglements, depenses] = await Promise.all([
    prisma.reglement.findMany({
      where: { userId, dossier: { sens: 'decaissement' }, OR: [{ annuleLe: null, date: periode }, { natureAnnulation: 'rejet', OR: [{ date: periode }, { annuleLe: periode }] }] },
      include: { dossier: { include: { cibles: true } } },
    }),
    prisma.depenseManuelle.findMany({ where: { userId, comptable: true, paye: true, date: periode, montant: { not: 0 } }, select: { id: true, auto: true, sourceType: true, sourceId: true, sourceRef: true, date: true, montant: true, description: true, modeReglement: true } }),
  ])
  const cles = new Map(depenses.map((d) => [d.id, cleMiroirReglement('depense', d)]))
  const suivies = new Set((await prisma.cibleReglement.findMany({ where: { userId, cle: { in: [...cles.values()] } }, select: { cle: true } })).map((c) => c.cle))
  return [
    ...reglements.flatMap((r) => {
      if (r.dossier.historiqueDeclarePaye && !r.dossier.cibles.length) return []
      const lu = { libelle: `${r.dossier.libelle} · ${pieceDuDossier(r.dossier)}`, mode: r.modeReglement, rapproche: r.operationBancaireId !== null, devise: r.dossier.devise, poche: '' }, montant = entierCentimes(r.montantCentimes)
      return [
        ...(dedans(r.date) ? [{ ...lu, id: `reglement:${r.id}`, jour: jourCivilStocke(r.date)!, montant: -montant }] : []),
        // Le rejet a sa propre ligne à la banque : celle du paiement ne dit rien de lui.
        ...(r.annuleLe && dedans(r.annuleLe) ? [{ ...lu, rapproche: false, id: `reglement:${r.id}:rejet`, jour: jourCivilStocke(r.annuleLe)!, montant }] : []),
      ]
    }),
    ...depenses.filter((d) => !suivies.has(cles.get(d.id)!)).map((d) => ({
      id: `depense:${d.id}`, jour: jourCivilStocke(d.date)!, libelle: d.description, montant: -enCentimes(d.montant), mode: d.modeReglement, rapproche: false, devise: null, poche: '',
    })),
  ]
}

/** Argent entré : le journal des encaissements, et les prêts versés, qui ne sont pas des recettes. */
async function lireEntrees(userId: string, debut: Date, fin: Date): Promise<MouvementLu[]> {
  const [journal, prets] = await Promise.all([
    chargerJournalEncaissements(userId, debut, fin),
    prisma.reglement.findMany({ where: { userId, annuleLe: null, date: { gte: debut, lte: fin }, dossier: { sens: 'encaissement', cibles: { some: { type: 'Emprunt' } } } }, include: { dossier: { select: { libelle: true, devise: true } } } }),
  ])
  return [
    // Un avoir émis après le paiement ne dit pas que l'argent est rendu : il attend un remboursement noté.
    ...journal.mouvements.filter((m) => !m.id.startsWith('avoir:')).map((m) => ({ id: m.id, jour: m.jour, libelle: m.client ? `${m.libelle} · ${m.client}` : m.libelle, montant: m.ttc, mode: m.mode, rapproche: m.rapprochement === 'rapproche' && m.nature !== 'rejet', devise: m.monnaie, poche: '' })),
    ...prets.map((r) => ({ id: `pret:${r.id}`, jour: jourCivilStocke(r.date)!, libelle: r.dossier.libelle, montant: entierCentimes(r.montantCentimes), mode: r.modeReglement, rapproche: r.operationBancaireId !== null, devise: r.dossier.devise, poche: '' })),
  ]
}

export interface SoldeAu { total: number | null; /** Banque et caisse à part : l'une à découvert ne se cache pas derrière l'autre. */ banque: number; caisse: number; poches: Poche[]; horsReleve: number; realises: MouvementRealise[]; manques: Manque[] }

/** Ce que la ferme a en banque et en caisse à la fin de ce jour. `total` nul : aucun solde relevé avant lui. */
export async function chargerSoldeAu(userId: string, jour: string, devise: string): Promise<SoldeAu> {
  const [comptes, soldes] = await Promise.all([
    prisma.compteBancaire.findMany({ where: { userId, archive: false, OR: [{ connexionStripeId: null }, { connexionStripe: { modeTest: false } }] }, orderBy: { createdAt: 'asc' } }),
    prisma.soldeTresorerie.findMany({ where: { userId, remplaceLe: null, jour: { lte: versDate(jour) } }, orderBy: [{ jour: 'desc' }, { createdAt: 'desc' }] }),
  ])
  const manques: Manque[] = []
  const autres = comptes.filter((c) => c.devise !== devise)
  if (autres.length) manques.push({ cle: 'devise', texte: `${autres.map((c) => `« ${c.nom} »`).join(', ')} : ${autres.length > 1 ? 'comptes tenus' : 'compte tenu'} en ${[...new Set(autres.map((c) => nomDevise(c.devise)))].join(', ')}, non ${autres.length > 1 ? 'comptés' : 'compté'}.`, montant: null, lien: null })
  const suivis = comptes.filter((c) => c.devise === devise)
  const soldeDe = (compteId: string | null) => soldes.find((s) => s.compteId === compteId && s.devise === devise)
  const depart = new Map(suivis.map((c) => {
    const s = soldeDe(c.id)
    if (s) return [c.id, { id: s.id as string | null, jour: jourSql(s.jour), montant: entierCentimes(s.montantCentimes), apres: finDe(jourSql(s.jour)) }]
    // Stripe annonce lui-même son solde disponible, à l'instant de la dernière synchronisation.
    if (c.connexionStripeId && c.soldeCentimes !== null && c.soldeAu && c.soldeAu <= finDe(jour)) return [c.id, { id: null, jour: jourCivilStocke(c.soldeAu)!, montant: entierCentimes(c.soldeCentimes), apres: c.soldeAu }]
    return [c.id, null]
  }))
  const caisse = soldeDe(null)
  const operations = await prisma.operationBancaire.findMany({
    where: { userId, compteId: { in: suivis.map((c) => c.id) }, statut: { not: 'en_attente' }, date: { lte: finDe(jour) } },
    select: { id: true, compteId: true, date: true, libelle: true, montantCentimes: true, brutCentimes: true, famille: true },
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
  })
  const enAttente = await prisma.operationBancaire.groupBy({ by: ['compteId'], where: { userId, compteId: { in: suivis.map((c) => c.id) }, statut: 'en_attente', date: { lte: finDe(jour) } }, _sum: { montantCentimes: true } })
  const realises: MouvementRealise[] = [], releves = new Map<string, string>(), comptees: string[] = []
  const poches = suivis.map((c): Poche => {
    const d = depart.get(c.id)!, siennes = operations.filter((o) => o.compteId === c.id), dernier = siennes.at(-1)
    if (dernier) releves.set(c.id, jourCivilStocke(dernier.date)!)
    const depuis = d ? siennes.filter((o) => o.date > d.apres) : []
    for (const o of depuis) comptees.push(o.id)
    for (const o of depuis) realises.push({ id: `operation:${o.id}`, jour: jourCivilStocke(o.date)!, libelle: o.libelle, montant: entierCentimes(o.montantCentimes), poche: c.nom })
    const mouvements = depuis.reduce((s, o) => s + entierCentimes(o.montantCentimes), 0)
    return { id: c.id, nom: c.nom, type: c.connexionStripeId ? 'stripe' : 'banque', solde: d ? { id: d.id, jour: d.jour, montant: d.montant } : null, mouvements, actuel: d ? d.montant + mouvements : null, releveAu: releves.get(c.id) ?? null }
  })

  // Jour jusqu'où la banque a parlé : le dernier solde ou la dernière ligne, tous comptes de relevé confondus.
  const comptesReleve = poches.filter((p) => p.type === 'banque' && p.solde)
  const arrete = comptesReleve.map((p) => (p.releveAu && p.releveAu > p.solde!.jour ? p.releveAu : p.solde!.jour)).sort().at(-1) ?? null
  const premierSolde = comptesReleve.map((p) => p.solde!.jour).sort()[0] ?? null
  // Un compte sans ligne après son solde : ce qui a été noté juste avant n'y est peut-être pas encore passé.
  const sansSuite = comptesReleve.filter((p) => !p.releveAu || p.releveAu <= p.solde!.jour).map((p) => p.solde!.jour).sort().at(-1) ?? null
  const stripeAu = poches.filter((p) => p.type === 'stripe' && p.solde).map((p) => (p.releveAu && p.releveAu > p.solde!.jour ? p.releveAu : p.solde!.jour)).sort().at(-1) ?? null
  const depuis = [premierSolde && plusJours(premierSolde, 1), caisse && plusJours(jourSql(caisse.jour), 1), sansSuite && plusJours(sansSuite, 1 - DELAI_BANQUE)].filter((j): j is string => !!j).sort()[0]
  let horsReleve = 0, especes = 0
  if (depuis) {
    const debut = debutDe(depuis), fin = finDe(jour)
    const mouvements = debut > fin ? [] : (await Promise.all([lireEntrees(userId, debut, fin), lireSorties(userId, debut, fin)])).flat().filter((m) => (m.devise ?? devise) === devise)
    const signale = () => ({ nombre: 0, montant: 0 }), noter = (s: { nombre: number; montant: number }, montant: number) => { s.nombre++; s.montant += montant }
    const orphelins = signale(), avantSolde = signale(), chezStripe = signale()
    for (const m of mouvements) {
      if (m.mode === ESPECES && !m.rapproche) {
        if (!caisse || m.jour <= jourSql(caisse.jour)) continue
        especes += m.montant
        realises.push({ id: m.id, jour: m.jour, libelle: m.libelle, montant: m.montant, poche: 'Caisse' })
      } else if (arrete && !m.rapproche) {
        if (m.jour > arrete && m.mode === 'CB' && m.montant > 0 && stripeAu && m.jour <= stripeAu) noter(chezStripe, m.montant)
        else if (m.jour > arrete) {
          horsReleve += m.montant
          realises.push({ id: m.id, jour: m.jour, libelle: m.libelle, montant: m.montant, poche: 'Pas encore au relevé' })
        } else if (sansSuite && m.jour <= sansSuite && m.jour > plusJours(sansSuite, -DELAI_BANQUE)) noter(avantSolde, m.montant)
        else if (premierSolde && m.jour > premierSolde) noter(orphelins, m.montant)
      }
    }
    if (orphelins.nombre) manques.push({ cle: 'orphelins', texte: `${orphelins.nombre === 1 ? 'Un paiement noté' : `${orphelins.nombre} paiements notés`} avant la dernière ligne du relevé, sans lien avec lui : le solde n’en tient pas compte.`, montant: orphelins.montant, lien: '/comptabilite/banque' })
    if (avantSolde.nombre) manques.push({ cle: 'avant-solde', texte: `${avantSolde.nombre === 1 ? 'Un paiement noté' : `${avantSolde.nombre} paiements notés`} dans les dix jours avant ce solde. Un chèque ou un virement que la banque n’avait pas encore passé n’y est pas.`, montant: avantSolde.montant, lien: '/comptabilite/transactions' })
    if (chezStripe.nombre) manques.push({ cle: 'chez-stripe', texte: `${chezStripe.nombre === 1 ? 'Un encaissement par carte noté' : `${chezStripe.nombre} encaissements par carte notés`} sans lien avec Stripe : ${chezStripe.nombre === 1 ? 'il n’est pas ajouté' : 'ils ne sont pas ajoutés'} au solde, Stripe ${chezStripe.nombre === 1 ? 'le compte' : 'les compte'} déjà.`, montant: chezStripe.montant, lien: '/comptabilite/banque' })
    if (caisse) for (const o of operations) {
      // Un retrait sort de la banque et entre en caisse ; un dépôt fait l'inverse.
      if (o.famille !== FAMILLE_ESPECES || jourCivilStocke(o.date)! <= jourSql(caisse.jour)) continue
      especes -= entierCentimes(o.brutCentimes)
      realises.push({ id: `caisse:${o.id}`, jour: jourCivilStocke(o.date)!, libelle: o.libelle, montant: -entierCentimes(o.brutCentimes), poche: 'Caisse' })
    }
  }
  const montantCaisse = caisse ? entierCentimes(caisse.montantCentimes) : null
  poches.push({ id: null, nom: 'Caisse', type: 'caisse', solde: caisse ? { id: caisse.id, jour: jourSql(caisse.jour), montant: montantCaisse! } : null, mouvements: especes, actuel: montantCaisse === null ? null : montantCaisse + especes, releveAu: null })

  // Comptées dans le solde, mais reliées à rien : une pièce qu'elles règlent serait encore attendue.
  const nonReliees = comptees.length ? (await prisma.operationBancaire.findMany({ where: { userId, id: { in: comptees }, statut: 'comptabilisee', reglements: { none: { annuleLe: null } }, virementsEntrants: { none: {} }, virementsSortants: { none: {} } }, select: { famille: true } })).filter((o) => !estFamilleVirement(o.famille)).length : 0
  if (nonReliees) manques.push({ cle: 'a-rapprocher', texte: `${nonReliees === 1 ? 'Une ligne du relevé n’est reliée' : `${nonReliees} lignes du relevé ne sont reliées`} à aucune pièce. Si ${nonReliees === 1 ? 'elle règle' : 'l’une d’elles règle'} une facture, une dépense ou une échéance encore due, cet argent compte deux fois.`, montant: null, lien: '/comptabilite/banque' })
  const enAttenteStripe = enAttente.reduce((s, o) => s + entierCentimes(o._sum.montantCentimes ?? BigInt(0)), 0)
  if (enAttenteStripe !== 0) manques.push({ cle: 'stripe-en-attente', texte: 'En attente chez Stripe : compté quand Stripe le rend disponible.', montant: enAttenteStripe, lien: null })

  const avecSolde = poches.filter((p) => p.actuel !== null)
  for (const p of poches) {
    if (!p.solde && (p.type !== 'caisse' || avecSolde.length)) manques.push({ cle: `solde:${p.id ?? 'caisse'}`, texte: p.type === 'caisse' ? 'Aucun solde relevé pour la caisse : les espèces ne sont pas comptées.' : `Aucun solde relevé pour « ${p.nom} » : ce compte n’est pas compté.`, montant: null, lien: null })
    const dernier = p.solde && (p.releveAu && p.releveAu > p.solde.jour ? p.releveAu : p.solde.jour)
    if (p.type === 'banque' && dernier && dernier < plusJours(jour, -35)) manques.push({ cle: `ancien:${p.id}`, texte: `« ${p.nom} » : ni solde ni relevé depuis le ${dernier.split('-').reverse().join('/')}.`, montant: null, lien: '/comptabilite/banque' })
  }
  return {
    total: avecSolde.length ? avecSolde.reduce((s, p) => s + p.actuel!, 0) + horsReleve : null, poches, horsReleve,
    banque: avecSolde.reduce((s, p) => s + (p.type === 'caisse' ? 0 : p.actuel!), 0) + horsReleve, caisse: avecSolde.reduce((s, p) => s + (p.type === 'caisse' ? p.actuel! : 0), 0),
    realises: realises.sort((a, b) => b.jour.localeCompare(a.jour) || a.id.localeCompare(b.id)), manques,
  }
}

/** Clés stables de ces pièces : une vente automatique est réécrite, sa clé reste. */
async function clesDesPieces(db: Tx, userId: string, type: TypePieceTresorerie, ids: readonly number[]): Promise<Map<number, string>> {
  if (type === 'Facture') return new Map((await db.facture.findMany({ where: { userId, id: { in: [...ids] } }, select: { id: true } })).map((f) => [f.id, cleFacture(f.id)]))
  if (type === 'VenteProduit') return new Map((await db.venteProduit.findMany({ where: { userId, id: { in: [...ids] } }, select: { id: true } })).map((v) => [v.id, cleSourceReglement('vente', 'vente_produit', v.id)]))
  const select = { id: true, auto: true, sourceType: true, sourceId: true, sourceRef: true } as const
  return type === 'VenteManuelle'
    ? new Map((await db.venteManuelle.findMany({ where: { userId, id: { in: [...ids] } }, select })).map((v) => [v.id, cleMiroirReglement('vente', v)]))
    : new Map((await db.depenseManuelle.findMany({ where: { userId, id: { in: [...ids] } }, select })).map((d) => [d.id, cleMiroirReglement('depense', d)]))
}

/** Parmi ces clés, celles dont la pièce existe encore. */
async function clesVivantes(userId: string, cles: readonly string[]): Promise<Set<string>> {
  const vivantes = new Set<string>(), numeros = (prefixe: string) => cles.filter((c) => c.startsWith(prefixe)).map((c) => Number(c.slice(prefixe.length)))
  const sources = cles.filter((c) => c.startsWith('[')).map((c) => JSON.parse(c) as [string, string, string, string])
  const critere = (nature: string) => sources.filter((s) => s[0] === nature).map(([, sourceType, mode, ref]) => ({ auto: true, sourceType, ...(mode === 'ref' ? { sourceRef: ref } : { sourceId: Number(ref) }) }))
  const select = { id: true, auto: true, sourceType: true, sourceId: true, sourceRef: true } as const
  const produits = sources.filter((s) => s[1] === 'vente_produit').map((s) => Number(s[3]))
  const [factures, ventes, depenses, elevage] = await Promise.all([
    prisma.facture.findMany({ where: { userId, id: { in: numeros('facture:') } }, select: { id: true } }),
    prisma.venteManuelle.findMany({ where: { userId, OR: [{ id: { in: numeros('vente:manuel:') } }, ...critere('vente')] }, select }),
    prisma.depenseManuelle.findMany({ where: { userId, OR: [{ id: { in: numeros('depense:manuel:') } }, ...critere('depense')] }, select }),
    prisma.venteProduit.findMany({ where: { userId, id: { in: produits }, annule: false }, select: { id: true } }),
  ])
  for (const f of factures) vivantes.add(cleFacture(f.id))
  for (const v of ventes) vivantes.add(cleMiroirReglement('vente', v))
  for (const d of depenses) vivantes.add(cleMiroirReglement('depense', d))
  for (const v of elevage) vivantes.add(cleSourceReglement('vente', 'vente_produit', v.id))
  return vivantes
}

const cleOperation = (id: string) => 'operation:' + id
const LIENS = { recette: '/comptabilite/transactions?type=recettes', depense: '/comptabilite/transactions?type=depenses' }

export async function chargerTresorerie(userId: string): Promise<Tresorerie> {
  const jour = aujourdhui(), horizon = mois(jour).at(-1)!.au
  const exploitation = await prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true, regimeTva: true } })
  const devise = deviseCouranteExploitation(exploitation)
  const [solde, encours, emprunts, previsionsLues, attendues] = await Promise.all([
    chargerSoldeAu(userId, jour, devise),
    chargerEncoursCompta(userId, null, FIN_DES_TEMPS, devise),
    lireEmprunts(userId, jour),
    prisma.previsionTresorerie.findMany({ where: { userId }, include: { occurrences: true }, orderBy: [{ jour: 'asc' }, { createdAt: 'asc' }] }),
    prisma.dateAttendue.findMany({ where: { userId } }),
  ])
  const flux: Flux[] = [], aTraiter: Flux[] = [], manques = [...solde.manques]
  /** En retard : une sortie se paie aujourd'hui, une entrée attend qu'on lui donne un nouveau jour. */
  const poser = (f: Omit<Flux, 'enRetardDepuis'>, retardATraiter = false) => {
    if (f.montant === 0 || f.jour > horizon) return
    const enRetard = f.jour < jour
    const pose: Flux = { ...f, jour: enRetard ? jour : f.jour, enRetardDepuis: enRetard ? f.jour : null }
    if (enRetard && (f.montant > 0 || retardATraiter)) aTraiter.push(pose)
    if (!enRetard || f.montant < 0) flux.push(pose)
  }

  // ─── Pièces à encaisser et à payer ────────────────────────────────────
  const idsDe = (source: string) => encours.creances.items.filter((i) => i.source === source).map((i) => i.id)
  const [clesFactures, clesProduits, clesVentes, clesDepenses, echeances, ventes, depenses] = await Promise.all([
    clesDesPieces(prisma, userId, 'Facture', idsDe('Facture')), clesDesPieces(prisma, userId, 'VenteProduit', idsDe('VenteProduit')), clesDesPieces(prisma, userId, 'VenteManuelle', idsDe('VenteManuelle')),
    clesDesPieces(prisma, userId, 'DepenseManuelle', encours.dettes.items.map((d) => d.id)),
    prisma.facture.findMany({ where: { userId, id: { in: idsDe('Facture') } }, select: { id: true, dateEcheance: true } }),
    prisma.venteManuelle.findMany({ where: { userId, id: { in: idsDe('VenteManuelle') } }, select: { id: true, module: true } }),
    prisma.depenseManuelle.findMany({ where: { userId, id: { in: encours.dettes.items.map((d) => d.id) } }, select: { id: true, date: true, dateEcheance: true, description: true, fournisseurNom: true, module: true, sourceType: true, auto: true } }),
  ])
  const attendueLe = new Map(attendues.map((a) => [a.cle, jourSql(a.jour)]))
  const echeanceDe = new Map(echeances.map((f) => [f.id, jourCivilStocke(f.dateEcheance)])), moduleDe = new Map(ventes.map((v) => [v.id, v.module]))
  let autreDevise = 0
  for (const c of encours.creances.items) {
    const monnaie = c.source === 'Facture' ? monnaieFacture(c.emetteurSnapshot, c.date) : c.monnaie === undefined ? devise : c.monnaie
    if (monnaie !== devise) { autreDevise++; continue }
    const cle = (c.source === 'Facture' ? clesFactures : c.source === 'VenteProduit' ? clesProduits : clesVentes).get(c.id)
    if (!cle) continue
    const jourPiece = jourCivilStocke(c.date)!
    poser({
      cle, jour: attendueLe.get(cle) ?? (c.source === 'Facture' ? echeanceDe.get(c.id) : null) ?? plusJours(jourPiece, DELAI_VENTE), montant: enCentimes(c.montant), statut: 'engage',
      libelle: [c.numero, c.description, c.client].filter(Boolean).join(' · '), nature: 'piece', atelier: c.source === 'VenteProduit' ? 'elevage' : bucketModuleCompta(moduleDe.get(c.id) ?? null), lien: LIENS.recette, prevision: null, piece: { type: c.source, id: c.id, attendueLe: attendueLe.get(cle) ?? null },
    })
  }
  const depenseDe = new Map(depenses.map((d) => [d.id, d])), duPret = new Set<string>(CHARGES_EMPRUNT.map((c) => c.sourceType))
  for (const d of encours.dettes.items) {
    const piece = depenseDe.get(d.id), cle = clesDepenses.get(d.id)
    // Intérêts et assurance d'un prêt : comptés avec leur échéance.
    if (!piece || !cle || (piece.auto && duPret.has(piece.sourceType ?? ''))) continue
    if ((d.monnaie === undefined ? devise : d.monnaie) !== devise) { autreDevise++; continue }
    poser({
      cle, jour: attendueLe.get(cle) ?? jourCivilStocke(piece.dateEcheance) ?? jourCivilStocke(piece.date)!, montant: -enCentimes(d.montant), statut: 'engage',
      libelle: [piece.description, piece.fournisseurNom].filter(Boolean).join(' · '), nature: 'piece', atelier: bucketModuleCompta(piece.module), lien: LIENS.depense, prevision: null, piece: { type: 'DepenseManuelle', id: d.id, attendueLe: attendueLe.get(cle) ?? null },
    })
  }
  const dansLaDevise = (items: readonly { montant: number; monnaie?: string | null }[]) => items.reduce((s, i) => { if ((i.monnaie === undefined ? devise : i.monnaie) === devise) return s + enCentimes(i.montant); autreDevise++; return s }, 0)
  const aRendre = dansLaDevise(encours.aRendre.items), aRecuperer = dansLaDevise(encours.aRecuperer.items)
  if (aRendre > 0) poser({ cle: 'a-rendre', jour, montant: -aRendre, statut: 'engage', libelle: 'Trop-perçus à rendre à des clients', nature: 'piece', atelier: 'autre', lien: LIENS.recette, prevision: null, piece: null })
  if (aRecuperer > 0) manques.push({ cle: 'a-recuperer', texte: 'Trop versé à des fournisseurs : à récupérer, non compté.', montant: aRecuperer, lien: LIENS.depense })
  if (autreDevise) manques.push({ cle: 'pieces-devise', texte: `${autreDevise === 1 ? 'Une pièce impayée' : `${autreDevise} pièces impayées`} dans une autre devise, non ${autreDevise === 1 ? 'comptée' : 'comptées'}.`, montant: null, lien: null })

  // Cochée payée mais datée de plus tard : l'argent bougera à cette date.
  const demain = debutDe(plusJours(jour, 1)), finHorizon = finDe(horizon)
  const datesPlusTard = (await Promise.all([lireEntrees(userId, demain, finHorizon), lireSorties(userId, demain, finHorizon)])).flat().filter((m) => !m.rapproche && (m.devise ?? devise) === devise)
  for (const m of datesPlusTard) poser({ cle: `date:${m.id}`, jour: m.jour, montant: m.montant, statut: 'engage', libelle: m.libelle, nature: 'piece', atelier: 'autre', lien: m.montant < 0 ? LIENS.depense : LIENS.recette, prevision: null, piece: null })
  if (datesPlusTard.length) manques.push({ cle: 'payees-plus-tard', texte: `${datesPlusTard.length === 1 ? 'Une pièce est cochée payée' : `${datesPlusTard.length} pièces sont cochées payées`} à une date à venir : ${datesPlusTard.length === 1 ? 'elle compte ce jour-là' : 'elles comptent ce jour-là'}.`, montant: null, lien: '/comptabilite/transactions' })
  if (solde.banque < 0 && solde.caisse > 0) manques.push({ cle: 'banque-a-decouvert', texte: 'La banque est à découvert. L’argent de la caisse compte dans ce solde, il ne la renfloue pas tout seul.', montant: solde.banque, lien: null })

  // ─── Emprunts ─────────────────────────────────────────────────────────
  if (emprunts.emprunts.some((e) => e.devise !== devise && e.echeances.some((l) => l.etat !== 'payee'))) manques.push({ cle: 'emprunts-devise', texte: 'Un emprunt noté dans une autre devise n’est pas compté.', montant: null, lien: '/comptabilite/emprunts' })
  for (const e of emprunts.emprunts) {
    if (e.devise !== devise) continue
    const parts = e.ateliers, atelier = parts.length === 1 ? bucketModuleCompta(parts[0].atelier) : 'autre'
    for (const l of e.echeances) if (l.etat !== 'payee') poser({ cle: `echeance:${l.id}`, jour: l.date, montant: -enCentimes(l.reste), statut: 'engage', libelle: `Échéance · ${e.libelle}`, nature: 'emprunt', atelier, lien: '/comptabilite/emprunts', prevision: null, piece: null })
    const aVerser = e.verse ? enCentimes(e.verse.attendu) - enCentimes(e.verse.recu) : 0
    if (aVerser > 0) poser({ cle: `versement:${e.id}`, jour: e.dateDeblocage, montant: aVerser, statut: 'engage', libelle: `Versement du prêt · ${e.libelle}`, nature: 'emprunt', atelier, lien: '/comptabilite/emprunts', prevision: null, piece: null })
  }

  // ─── Prévisions ───────────────────────────────────────────────────────
  const reliees = previsionsLues.flatMap((p) => p.occurrences.flatMap((o) => (o.cle ? [o] : [])))
  const [vivantes, lignes] = await Promise.all([
    clesVivantes(userId, reliees.filter((o) => o.type !== 'OperationBancaire').map((o) => o.cle!)),
    prisma.operationBancaire.findMany({ where: { userId, id: { in: reliees.filter((o) => o.type === 'OperationBancaire').map((o) => o.reference!) } }, select: { id: true } }),
  ])
  for (const l of lignes) vivantes.add(cleOperation(l.id))
  let supprimees = 0
  const previsions = previsionsLues.map((p): PrevisionLue => {
    const nature = p.nature as NaturePrevision, rythme = p.rythme as Rythme, sens = p.sens as 'entree' | 'sortie', signe = sens === 'entree' ? 1 : -1
    const base = { jour: jourSql(p.jour), rythme, jusquAu: p.jusquAu ? jourSql(p.jusquAu) : null }, traitees = new Map(p.occurrences.map((o) => [jourSql(o.jour), o]))
    // Une charge régulière saisie après coup ne réclame pas ses échéances d'avant la saisie.
    const saisie = jourCivilStocke(p.createdAt)!, debut = rythme === 'unique' || base.jour > saisie ? base.jour : saisie
    if (p.devise === devise) for (const origine of joursPrevus(base, debut, horizon)) {
      const o = traitees.get(origine)
      if (o?.abandonnee) continue
      if (o?.cle) { if (vivantes.has(o.cle)) continue; supprimees++ }
      poser({
        cle: `prevision:${p.id}:${origine}`, jour: o?.nouveauJour ? jourSql(o.nouveauJour) : origine, montant: signe * entierCentimes(o?.montantCentimes ?? p.montantCentimes), statut: p.engagee ? 'engage' : 'prevu',
        libelle: p.libelle, nature, atelier: bucketModuleCompta(p.atelier), lien: null, prevision: { id: p.id, occurrence: origine, vu: vueOccurrence(o ? occurrenceServie(o) : null) }, piece: null,
      }, true)
    }
    return {
      id: p.id, sens, libelle: p.libelle, nature, montant: entierCentimes(p.montantCentimes), ...base, engagee: p.engagee, atelier: bucketModuleCompta(p.atelier), notes: p.notes, version: p.version,
      occurrences: p.occurrences.map(occurrenceServie).sort((a, b) => a.jour.localeCompare(b.jour)),
    }
  })
  if (supprimees) manques.push({ cle: 'pieces-supprimees', texte: `${supprimees === 1 ? 'Une prévision était reliée' : `${supprimees} prévisions étaient reliées`} à une pièce supprimée depuis : ${supprimees === 1 ? 'elle est de nouveau comptée' : 'elles sont de nouveau comptées'}.`, montant: null, lien: null })
  if (previsionsLues.some((p) => p.devise !== devise)) manques.push({ cle: 'previsions-devise', texte: 'Des prévisions saisies dans une autre devise ne sont pas comptées.', montant: null, lien: null })
  const retard = aTraiter.filter((f) => f.montant > 0)
  if (retard.length) manques.push({ cle: 'retard', texte: `${retard.length === 1 ? 'Une entrée d’argent en retard' : `${retard.length} entrées d’argent en retard`}, non ${retard.length === 1 ? 'comptée' : 'comptées'} tant qu’${retard.length === 1 ? 'elle n’a' : 'elles n’ont'} pas de nouveau jour.`, montant: retard.reduce((s, f) => s + f.montant, 0), lien: null })
  const prevue = (n: NaturePrevision) => previsions.some((p) => p.nature === n)
  if (!previsions.length) manques.push({ cle: 'aucune-prevision', texte: 'Aucune prévision saisie : seuls comptent les pièces impayées et les emprunts.', montant: null, lien: null })
  else {
    if (!prevue('prelevement')) manques.push({ cle: 'prelevement', texte: 'Aucun prélèvement personnel prévu.', montant: null, lien: null })
    if (!prevue('cotisations')) manques.push({ cle: 'cotisations', texte: 'Aucune cotisation sociale prévue.', montant: null, lien: null })
  }
  if (collecteTvaFrancaise(exploitation?.regimeTva ?? null) && !prevue('tva')) manques.push({ cle: 'tva', texte: 'Votre exploitation collecte la TVA et aucun paiement de TVA n’est prévu.', montant: null, lien: '/comptabilite/rapports?tab=tva' })
  const parJour = (a: Flux, b: Flux) => (a.enRetardDepuis ?? a.jour).localeCompare(b.enRetardDepuis ?? b.jour) || a.montant - b.montant || a.cle.localeCompare(b.cle)
  return { jour, devise, depart: { total: solde.total, poches: solde.poches, horsReleve: solde.horsReleve }, flux: flux.sort(parJour), aTraiter: aTraiter.sort(parJour), realises: solde.realises, previsions, manques }
}

// ─── Écritures ──────────────────────────────────────────────────────────
const deviseDe = async (db: Tx, userId: string) => deviseCouranteExploitation(await db.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }))

/** Un seul relevé, ou jour attendu, à la fois pour une ferme : le second lit ce que le premier vient d'écrire. */
const verrouiller = (tx: Tx, userId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'gleba:tresorerie:' + userId}))`
const enDevise = (centimes: number, devise: string) => (devise === 'EUR' || devise === 'XPF' ? formatMontantDevise(centimes / 100, devise) : `${formatNombre(centimes / 100, 2)} ${devise}`)
const releve = (s: { montantCentimes: bigint; devise: string; jour: Date }) => `${enDevise(Number(s.montantCentimes), s.devise)} au soir du ${jourAffiche(jourSql(s.jour))}`

/** Ce qui est enregistré à la place ; `compte` nomme celui d'une banque, que la fenêtre vise alors. */
type Releve = { id: string | null; compte?: { id: string; nom: string } }

/**
 * Un autre relevé de la même poche, au même soir, que la fenêtre ne montrait pas : 72,86 € saisis au téléphone
 * remplaçaient les 52,86 € recomptés au bureau, sans le dire (fiche du 2027-01-02). La personne le lit, puis décide.
 */
export class SoldeReleveAilleurs extends ErreurReglement {
  readonly code = CODE_FICHE_CHANGEE
  constructor(message: string, readonly actuel: Releve) {
    super(message, 409)
    this.name = 'SoldeReleveAilleurs'
  }
}

export async function enregistrerSolde(userId: string, auteur: string | null, d: SoldeDemande): Promise<string> {
  if (d.jour > aujourdhui()) throw new ErreurReglement('Un solde se relève au plus tard aujourd’hui.', 400)
  return prisma.$transaction(async (tx) => {
    await verrouiller(tx, userId)
    let compteId: string | null = null, devise: string = await deviseDe(tx, userId)
    const enPlace = () => tx.soldeTresorerie.findFirst({ where: { userId, compteId, jour: versDate(d.jour), remplaceLe: null }, orderBy: { createdAt: 'desc' } })
    if (d.poche.type === 'nouveau') {
      // Deux comptes de même nom s'additionneraient : le premier a pu être créé par un envoi dont la réponse s'est perdue.
      // Seuls ceux que la fenêtre aurait pu créer : ni un compte Stripe, ni un compte dans une autre devise, qui prendrait ce montant pour le sien.
      const nom = d.poche.nom.toLocaleLowerCase('fr')
      const ouvert = (await tx.compteBancaire.findMany({ where: { userId, archive: false, devise, connexionStripeId: null }, select: { id: true, nom: true }, orderBy: { createdAt: 'asc' } })).find((c) => c.nom.trim().toLocaleLowerCase('fr') === nom)
      if (ouvert) {
        compteId = ouvert.id
        const s = await enPlace()
        throw new SoldeReleveAilleurs(`Le compte « ${ouvert.nom} » existe déjà${s ? `, avec ${releve(s)}` : ''}. Rien n’a été enregistré. Enregistrez de nouveau pour ${s ? 'remplacer ce solde' : 'y noter ce solde'}, ou donnez un autre nom au nouveau compte.`, { id: s?.id ?? null, compte: ouvert })
      }
      compteId = (await tx.compteBancaire.create({ data: { userId, nom: d.poche.nom, devise } })).id
    }
    else if (d.poche.type === 'banque') {
      const compte = await tx.compteBancaire.findFirst({ where: { id: d.poche.id, userId, archive: false } })
      if (!compte) throw new ErreurReglement('Ce compte n’existe plus. Rechargez la page.', 404)
      compteId = compte.id
      devise = compte.devise
    }
    const montantCentimes = BigInt(enCentimes(d.montant))
    if (d.vu !== undefined) {
      const s = await enPlace()
      if (s && s.id !== d.vu && s.montantCentimes !== montantCentimes) throw new SoldeReleveAilleurs(`Un solde est déjà relevé, que cette fenêtre ne montrait pas : ${releve(s)}. Rien n’a été enregistré. S’il est faux, enregistrez de nouveau pour le remplacer.`, { id: s.id })
    }
    // Un solde corrigé garde l'ancien, daté de son remplacement.
    await tx.soldeTresorerie.updateMany({ where: { userId, compteId, jour: versDate(d.jour), remplaceLe: null }, data: { remplaceLe: new Date() } })
    return (await tx.soldeTresorerie.create({ data: { userId, compteId, jour: versDate(d.jour), montantCentimes, devise, auteur } })).id
  })
}

/**
 * Relevé renvoyé après une coupure : compte-t-il encore ? Remplacé depuis, l'annoncer « relevé » cachait le
 * montant qui a pris sa place.
 */
export async function soldeEncoreLa(corps: unknown, userId: string): Promise<boolean | { reste: string; actuel: Releve }> {
  const id = (corps as { data?: { id?: unknown } } | null)?.data?.id
  const s = typeof id === 'string' ? await prisma.soldeTresorerie.findFirst({ where: { id, userId }, include: { compte: { select: { id: true, nom: true } } } }) : null
  if (!s) return false
  if (!s.remplaceLe) return true
  const autre = await prisma.soldeTresorerie.findFirst({ where: { userId, compteId: s.compteId, jour: s.jour, remplaceLe: null }, orderBy: { createdAt: 'desc' } })
  if (!autre) return false
  return autre.montantCentimes === s.montantCentimes || {
    reste: `Votre relevé de ${enDevise(Number(s.montantCentimes), s.devise)} avait bien été enregistré, puis il a été remplacé : ${releve(autre)}. Rien n’a été changé. Si ce solde est faux, enregistrez de nouveau pour le remplacer.`,
    actuel: { id: autre.id, ...(s.compte ? { compte: s.compte } : {}) },
  }
}

export async function retirerSolde(userId: string, id: string): Promise<void> {
  const { count } = await prisma.soldeTresorerie.updateMany({ where: { id, userId, remplaceLe: null }, data: { remplaceLe: new Date() } })
  if (!count) throw new ErreurReglement('Ce solde a déjà été corrigé. Rechargez la page.', 404)
}

export async function enregistrerPrevision(userId: string, auteur: string | null, id: string | null, d: PrevisionDemandee, versionLue?: number): Promise<string> {
  return prisma.$transaction(async (tx) => {
    const data = {
      sens: NATURES_PREVISION[d.nature].sens, libelle: d.libelle, nature: d.nature, montantCentimes: BigInt(enCentimes(d.montant)), jour: versDate(d.jour), rythme: d.rythme,
      jusquAu: d.jusquAu ? versDate(d.jusquAu) : null, engagee: d.engagee, atelier: d.atelier, notes: d.notes || null,
    }
    if (!id) return (await tx.previsionTresorerie.create({ data: { ...data, userId, auteur, devise: await deviseDe(tx, userId) } })).id
    await tx.$queryRaw`SELECT id FROM previsions_tresorerie WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
    const p = await tx.previsionTresorerie.findFirst({ where: { id, userId }, include: { occurrences: true } })
    if (!p) throw new ErreurReglement('Cette prévision n’existe plus. Rechargez la page.', 404)
    if (versionLue !== undefined && versionLue !== p.version) throw new FicheModifieeAilleurs(p.libelle, p.version)
    if (p.sens !== data.sens && p.occurrences.some((o) => o.cle)) throw new ErreurReglement('Une échéance est déjà reliée à une pièce : une entrée ne peut plus devenir une sortie.')
    await tx.previsionTresorerie.update({ where: { id }, data: { ...data, ...INCREMENT_VERSION } })
    const change = d.jour !== jourSql(p.jour) || d.rythme !== p.rythme || d.jusquAu !== (p.jusquAu ? jourSql(p.jusquAu) : null)
    if (change && p.occurrences.length) {
      // Les échéances déjà traitées suivent la nouvelle date : leur pièce ne compte pas une seconde fois.
      const reportes = reporterOccurrences(p.occurrences.map((o) => jourSql(o.jour)), { jour: d.jour, rythme: d.rythme, jusquAu: d.jusquAu })
      await tx.occurrencePrevision.deleteMany({ where: { userId, previsionId: id } })
      const gardees = p.occurrences.flatMap((o) => {
        const jour = reportes.get(jourSql(o.jour))
        // Une prévision unique simplement déplacée prend la date qu'on vient de lui donner.
        return !jour || (d.rythme === 'unique' && !o.cle && !o.abandonnee) ? [] : [{ ...o, jour: versDate(jour) }]
      })
      if (gardees.length) await tx.occurrencePrevision.createMany({ data: gardees })
    }
    return id
  })
}

/**
 * `versionLue` : celle de la prévision que la question de l'écran nommait. Corrigée depuis sur un autre
 * poste (35 € devenus trois échéances de 127,50 €, fiche du 2026-12-31), elle n'est pas supprimée avec ses
 * nouvelles échéances. Contrôle sous verrou ; sans version (ancien onglet, script), comme avant.
 */
export async function supprimerPrevision(userId: string, id: string, versionLue?: number): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM previsions_tresorerie WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
    const p = await tx.previsionTresorerie.findFirst({ where: { id, userId }, select: { libelle: true, version: true } })
    if (!p) throw new ErreurReglement('Cette prévision n’existe plus. Rechargez la page.', 404)
    if (versionLue !== undefined && versionLue !== p.version) throw new FicheModifieeAilleurs(p.libelle, p.version)
    await tx.previsionTresorerie.deleteMany({ where: { id, userId } })
  })
}

/** Forme servie d'une échéance traitée : la liste, le flux et la comparaison du geste disent la même chose. */
const occurrenceServie = (o: { jour: Date; abandonnee: boolean; cle: string | null; nouveauJour: Date | null; montantCentimes: bigint | null }): OccurrenceTraitee => ({
  jour: jourSql(o.jour), etat: o.abandonnee ? 'abandonnee' : o.cle ? 'reliee' : 'deplacee', nouveauJour: o.nouveauJour ? jourSql(o.nouveauJour) : null,
  montant: o.montantCentimes === null ? null : entierCentimes(o.montantCentimes), piece: o.cle,
})
/** L'échéance n'est plus dans l'état que la fenêtre montrait : l'écran relit la trésorerie. */
export class EcheanceTraiteeAilleurs extends ErreurReglement {
  readonly code = CODE_FICHE_CHANGEE
  constructor(message: string) { super(message, 409); this.name = 'EcheanceTraiteeAilleurs' }
}

/** Déplacer, relier, abandonner ou rétablir une échéance prévue. Une pièce ne remplace qu'une seule échéance. */
export async function traiterOccurrence(userId: string, auteur: string | null, g: GesteOccurrence): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM previsions_tresorerie WHERE id = ${g.previsionId} AND user_id = ${userId} FOR UPDATE`
    const p = await tx.previsionTresorerie.findFirst({ where: { id: g.previsionId, userId } })
    const cible = { previsionId_jour: { previsionId: g.previsionId, jour: versDate(g.occurrence) } }
    // Le geste vaut pour le traitement que la fenêtre montrait : reliée à sa facture sur un autre poste
    // entre-temps, l'échéance n'est pas détachée par un report resté ouvert. Rien n'est écrit.
    if (p && g.vu !== undefined) {
      const enBase = await tx.occurrencePrevision.findFirst({ where: { userId, previsionId: g.previsionId, jour: versDate(g.occurrence) } })
      const servie = enBase ? occurrenceServie(enBase) : null
      // Déjà rétablie sur un autre poste : il n'y a plus rien à rétablir, et rien à refuser.
      if (g.geste === 'retablir' && !enBase) return
      if (g.vu !== vueOccurrence(servie)) throw new EcheanceTraiteeAilleurs(`Cette échéance de « ${p.libelle} » a été traitée depuis son affichage : elle est maintenant ${ditOccurrence(servie)}. Rien n’a été enregistré.`)
    }
    // Rétablir efface une trace : cela reste possible quand la prévision a changé de date depuis.
    if (p && g.geste === 'retablir') { await tx.occurrencePrevision.deleteMany({ where: { userId, previsionId: g.previsionId, jour: versDate(g.occurrence) } }); return }
    if (!p || !joursPrevus({ jour: jourSql(p.jour), rythme: p.rythme as Rythme, jusquAu: p.jusquAu ? jourSql(p.jusquAu) : null }, g.occurrence, g.occurrence).length) throw new ErreurReglement('Cette échéance n’existe plus. Rechargez la page.', 404)
    const vide = { nouveauJour: null, montantCentimes: null, abandonnee: false, cle: null, type: null, reference: null, auteur }
    let data: typeof vide | Prisma.OccurrencePrevisionUncheckedUpdateInput = { ...vide, abandonnee: true }
    if (g.geste === 'deplacer') {
      if (g.jour < aujourdhui()) throw new ErreurReglement('Choisissez un jour à venir.', 400)
      data = { ...vide, nouveauJour: versDate(g.jour), montantCentimes: BigInt(enCentimes(g.montant)) }
    }
    if (g.geste === 'relier') {
      if (g.type !== 'OperationBancaire' && (g.type === 'DepenseManuelle') !== (p.sens === 'sortie')) throw new ErreurReglement(p.sens === 'sortie' ? 'Une sortie d’argent se relie à une dépense.' : 'Une entrée d’argent se relie à une vente.', 400)
      const cle = g.type === 'OperationBancaire'
        ? (await tx.operationBancaire.findFirst({ where: { id: g.reference, userId, montantCentimes: p.sens === 'entree' ? { gt: 0 } : { lt: 0 } }, select: { id: true } })) && cleOperation(g.reference)
        : (await clesDesPieces(tx, userId, g.type, [Number(g.reference)].filter(Number.isInteger))).get(Number(g.reference))
      if (!cle) throw new ErreurReglement('Cette pièce n’existe plus. Rechargez la page.', 404)
      const prise = await tx.occurrencePrevision.findFirst({ where: { userId, cle }, include: { prevision: { select: { libelle: true } } } })
      if (prise && !(prise.previsionId === g.previsionId && jourSql(prise.jour) === g.occurrence)) throw new ErreurReglement(`Cette pièce remplace déjà une échéance de « ${prise.prevision.libelle} ».`)
      data = { ...vide, cle, type: g.type, reference: g.reference }
    }
    await tx.occurrencePrevision.upsert({ where: cible, create: { userId, previsionId: g.previsionId, jour: versDate(g.occurrence), ...(data as typeof vide) }, update: data })
  })
}

/** Jour où l'argent d'une pièce est attendu, quand son échéance ne dit plus vrai. `null` : revenir à l'échéance. */
export async function fixerDateAttendue(userId: string, auteur: string | null, d: { type: TypePieceTresorerie; id: number; jour: string | null; attendueLe?: string | null }): Promise<void> {
  if (d.jour && d.jour < aujourdhui()) throw new ErreurReglement('Choisissez un jour à venir.', 400)
  await prisma.$transaction(async (tx) => {
    await verrouiller(tx, userId)
    const cle = (await clesDesPieces(tx, userId, d.type, [d.id])).get(d.id)
    if (!cle) throw new ErreurReglement('Cette pièce n’existe plus. Rechargez la page.', 404)
    if (d.attendueLe !== undefined) {
      const donne = await tx.dateAttendue.findUnique({ where: { userId_cle: { userId, cle } } }), jour = donne ? jourSql(donne.jour) : null
      if (jour !== d.attendueLe && jour !== d.jour) throw new EcheanceTraiteeAilleurs(`Le jour attendu de cette pièce a changé depuis l’ouverture de la fenêtre : ${jour ? `elle est maintenant attendue le ${jourAffiche(jour)}` : 'elle est revenue à son échéance'}. Rien n’a été enregistré.`)
    }
    if (!d.jour) { await tx.dateAttendue.deleteMany({ where: { userId, cle } }); return }
    const data = { type: d.type, reference: String(d.id), jour: versDate(d.jour), auteur }
    await tx.dateAttendue.upsert({ where: { userId_cle: { userId, cle } }, create: { userId, cle, ...data }, update: data })
  })
}

export interface CandidatPrevision { type: GesteRelier['type']; reference: string; jour: string; libelle: string; montant: number }
type GesteRelier = Extract<GesteOccurrence, { geste: 'relier' }>

/** Pièces et lignes de relevé qui peuvent remplacer cette échéance : même sens, dates voisines, les montants proches d'abord. */
export async function candidatsPrevision(userId: string, previsionId: string, occurrence: string): Promise<{ candidats: CandidatPrevision[]; autres: number }> {
  const p = await prisma.previsionTresorerie.findFirst({ where: { id: previsionId, userId }, include: { occurrences: { where: { jour: versDate(occurrence) } } } })
  if (!p) throw new ErreurReglement('Cette prévision n’existe plus. Rechargez la page.', 404)
  // Déplacée, l'échéance se cherche autour de son nouveau jour, au montant alors attendu.
  const o = p.occurrences[0], attendu = o?.nouveauJour ? jourSql(o.nouveauJour) : occurrence, bornes = [occurrence, attendu].sort()
  const date = { gte: debutDe(plusJours(bornes[0], -60)), lte: finDe(plusJours(bornes[1], 60)) }, entree = p.sens === 'entree', vise = entierCentimes(o?.montantCentimes ?? p.montantCentimes)
  const miroir = { id: true, auto: true, sourceType: true, sourceId: true, sourceRef: true, date: true, description: true, montant: true } as const
  const [ventes, factures, depenses, lignes, prises] = await Promise.all([
    entree ? prisma.venteManuelle.findMany({ where: { userId, date, montant: { gt: 0 } }, select: { ...miroir, clientNom: true } }) : [],
    entree ? prisma.facture.findMany({ where: { userId, date, type: { not: 'avoir' }, statut: { in: ['emise', 'payee'] } }, select: { id: true, numero: true, date: true, clientNom: true, totalTTC: true } }) : [],
    entree ? [] : prisma.depenseManuelle.findMany({ where: { userId, date, comptable: true, montant: { gt: 0 }, NOT: { auto: true, sourceType: { in: CHARGES_EMPRUNT.map((c) => c.sourceType) } } }, select: { ...miroir, fournisseurNom: true } }),
    prisma.operationBancaire.findMany({ where: { userId, date, statut: { not: 'en_attente' }, montantCentimes: entree ? { gt: 0 } : { lt: 0 }, reglements: { none: { annuleLe: null } }, virementsEntrants: { none: {} }, virementsSortants: { none: {} } }, include: { compte: { select: { nom: true } } } }),
    prisma.occurrencePrevision.findMany({ where: { userId, cle: { not: null } }, select: { cle: true } }),
  ])
  const pris = new Set(prises.map((o) => o.cle)), libre = (cle: string) => !pris.has(cle)
  const candidats: CandidatPrevision[] = [
    ...ventes.filter((v) => libre(cleMiroirReglement('vente', v))).map((v) => ({ type: 'VenteManuelle' as const, reference: String(v.id), jour: jourCivilStocke(v.date)!, libelle: [v.description, v.clientNom].filter(Boolean).join(' · '), montant: enCentimes(v.montant) })),
    ...factures.filter((f) => libre(cleFacture(f.id))).map((f) => ({ type: 'Facture' as const, reference: String(f.id), jour: jourCivilStocke(f.date)!, libelle: `Facture ${f.numero} · ${f.clientNom}`, montant: enCentimes(f.totalTTC) })),
    ...depenses.filter((d) => libre(cleMiroirReglement('depense', d))).map((d) => ({ type: 'DepenseManuelle' as const, reference: String(d.id), jour: jourCivilStocke(d.date)!, libelle: [d.description, d.fournisseurNom].filter(Boolean).join(' · '), montant: enCentimes(d.montant) })),
    ...lignes.filter((l) => libre(cleOperation(l.id)) && !estFamilleVirement(l.famille)).map((l) => ({ type: 'OperationBancaire' as const, reference: l.id, jour: jourCivilStocke(l.date)!, libelle: `${l.compte.nom} · ${l.libelle}`, montant: Math.abs(entierCentimes(l.montantCentimes)) })),
  ]
  const ecart = (c: CandidatPrevision) => Math.abs(c.montant - vise) / vise + Math.abs(Date.parse(c.jour) - Date.parse(attendu)) / 86_400_000 / 60
  return { candidats: candidats.sort((a, b) => ecart(a) - ecart(b)).slice(0, 40), autres: Math.max(0, candidats.length - 40) }
}

export const libelleRythme = (r: string) => RYTHMES[r as Rythme] ?? r
