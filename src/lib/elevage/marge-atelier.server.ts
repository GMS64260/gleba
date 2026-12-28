/**
 * Recettes et charges de l'élevage, chacune rattachée à l'espèce ou au lot d'où
 * elle vient. Les recettes sont les pièces mêmes du total comptable (ventes et
 * factures, avoirs en négatif) : leur somme est la part de l'élevage dans les
 * revenus de l'année, quoi qu'on rattache.
 */
import { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { arrondiEuros, lignesAuCentime } from '@/lib/comptabilite/arrondi'
import { repartirAuProrata } from '@/lib/comptabilite/categorie-fec'
import { commandeDeLEcriture } from '@/lib/comptabilite/cle-reglement'
import { avecDeviseVersee, chargerMonnaiesDepenses, SELECT_IDENTITE_DEPENSE } from '@/lib/comptabilite/devise-ecritures'
import { deviseCouranteExploitation, monnaieFacture } from '@/lib/comptabilite/devise-reglement'
import { monnaieVente, SELECT_CONTEXTE_FISCAL_VENTE } from '@/lib/comptabilite/devise-vente'
import { bucketModuleCompta } from '@/lib/comptabilite/modules'
import { ErreurReglement } from '@/lib/comptabilite/monnaie'
import { compteAchat } from '@/lib/comptabilite/plan-comptable-agricole'
import { decimalesMontant } from '@/lib/comptabilite/prix-unitaire'
import { repartirAvoirSurOrigine } from '@/lib/comptabilite/repartition-avoir'
import { lignesParAtelier } from '@/lib/comptabilite/repartition-charges'
import { chargerCles } from '@/lib/comptabilite/repartition-charges.server'
import { chargerPartsVentesEnLigne, SELECT_VENTE_EN_LIGNE } from '@/lib/comptabilite/ventes-en-ligne'
import { ateliersDeFacture, ateliersDeVente } from '@/lib/comptabilite/ventilation-revenus'
import { jourCivilStocke } from '@/lib/jour-civil'
import { achatsImmobilises, situationBiens } from '@/lib/comptabilite/immobilisations.server'
import { chargerFacturesRevenus, whereDepensesComptables, whereVentesRevenus } from '@/lib/kpi/compta'
import {
  FENETRE_MAX, INCONNU, LIBELLES_PRODUIT, partsDeProduction, produitDe, rattacherParProduction,
  type AffectationDemandee, type LigneElevage, type PartEspece, type Production, type Rattachement,
} from './marge-atelier'
import { libelleTypeVente } from './types-vente'

const JOUR = 86_400_000
const numeroJour = (d: Date) => Math.floor(Date.parse(jourCivilStocke(d)!) / JOUR)
const direct = (especeId: string | null | undefined, lotId: number | null | undefined, raison: string): Rattachement | null =>
  especeId ? { lien: 'direct', parts: [{ especeId, lotId: lotId ?? null, part: 100 }], raison } : null

/** Coûts internes que l'atelier compte déjà par le soin ou la ration : leur écriture n'est pas une charge de plus. */
const INTERNES = new Set(['soin_animal', 'consommation_aliment'])
const COMPTES = { alimentation: compteAchat('aliments').num, soins: compteAchat('veterinaire').num } as const
export type PosteAnalytique = keyof typeof COMPTES
const AU_DELA: Record<PosteAnalytique, string> = { alimentation: 'Dépense, au-delà des rations notées', soins: 'Dépense, au-delà des soins notés' }

async function chargerProductions(userId: string, debut: Date, fin: Date) {
  const date = { gte: new Date(debut.getTime() - FENETRE_MAX * JOUR), lte: fin }
  const animal = { select: { especeAnimaleId: true, lotId: true } }, lot = { select: { especeAnimaleId: true } }
  const [oeufs, lait, ruche, viande] = await Promise.all([
    prisma.productionOeuf.findMany({ where: { userId, date }, select: { date: true, quantite: true, lotId: true, animal, lot } }),
    prisma.collecteLait.findMany({ where: { userId, date, ecarteAttente: false, ecarteManuel: false }, select: { date: true, quantiteLitres: true, lotId: true, animal, lot } }),
    prisma.productionRuche.findMany({ where: { userId, date }, select: { date: true, quantite: true, unite: true, lotId: true, animal, lot } }),
    prisma.abattage.findMany({ where: { userId, date, annule: false, destination: 'vente' }, select: { date: true, quantite: true, poidsCarcasse: true, lotId: true, animal, lot } }),
  ])
  type Lue = { date: Date; lotId: number | null; animal: { especeAnimaleId: string; lotId: number | null } | null; lot: { especeAnimaleId: string } | null }
  const production = (r: Lue, quantite: number): Production => ({ jour: numeroJour(r.date), especeId: r.animal?.especeAnimaleId ?? r.lot?.especeAnimaleId ?? null, lotId: r.lotId ?? r.animal?.lotId ?? null, quantite })
  const traites = lait.map((c) => production(c, Number(c.quantiteLitres)))
  return {
    oeufs: oeufs.map((o) => production(o, o.quantite)), lait: traites, fromage: traites,
    ruche: ruche.map((r) => production(r, r.unite === 'g' ? r.quantite / 1000 : r.quantite)),
    viande: viande.map((a) => production(a, a.poidsCarcasse ?? a.quantite)),
  }
}

/** Ce que les ventes d'atelier disent de leur origine : animal, abattage, lot de fromage, portée réservée. */
async function chargerOrigines(userId: string, ventes: readonly { sourceType: string | null; sourceId: number | null; sourceRef: string | null }[], factures: readonly number[]) {
  const ids = (type: string) => ventes.flatMap((v) => (v.sourceType === type && v.sourceId != null ? [v.sourceId] : []))
  const reservations = [...new Set(ventes.flatMap((v) => (v.sourceType === 'reservation_elevage' && v.sourceRef ? [v.sourceRef.split(':')[0]] : [])))]
  const animal = { select: { especeAnimaleId: true, lotId: true } }, lot = { select: { especeAnimaleId: true } }
  const [produits, abattages, reservees] = await Promise.all([
    prisma.venteProduit.findMany({ where: { userId, OR: [{ id: { in: ids('vente_produit') } }, { factureId: { in: [...factures] } }] }, select: { id: true, type: true, description: true, prixTotal: true, factureId: true, animal, lotFromageId: true, lotFromage: { select: { numeroLot: true } } } }),
    prisma.abattage.findMany({ where: { userId, OR: [{ id: { in: ids('abattage') } }, { factureId: { in: [...factures] } }] }, select: { id: true, prixVente: true, factureId: true, lotId: true, animal, lot } }),
    reservations.length ? prisma.reservationElevage.findMany({ where: { userId, id: { in: reservations } }, select: { id: true, naissanceId: true } }) : [],
  ])
  const naissances = reservees.length ? await prisma.naissanceAnimale.findMany({ where: { userId, id: { in: reservees.flatMap((r) => (r.naissanceId ? [r.naissanceId] : [])) } }, select: { id: true, lotId: true, lot, mere: animal } }) : []
  const fromages = [...new Set(produits.flatMap((p) => (p.lotFromageId ? [p.lotFromageId] : [])))]
  const traites = fromages.length ? await prisma.collecteLait.findMany({ where: { userId, lotFromageId: { in: fromages } }, select: { lotFromageId: true, quantiteLitres: true, lotId: true, animal, lot } }) : []
  const laitDe = new Map<string, Production[]>()
  for (const t of traites) laitDe.set(t.lotFromageId!, [...(laitDe.get(t.lotFromageId!) ?? []), { jour: 0, especeId: t.animal?.especeAnimaleId ?? t.lot?.especeAnimaleId ?? null, lotId: t.lotId ?? t.animal?.lotId ?? null, quantite: Number(t.quantiteLitres) }])
  const naissanceDe = new Map(naissances.map((n) => [n.id, n]))
  return {
    produits: new Map(produits.map((p) => [p.id, p])), abattages: new Map(abattages.map((a) => [a.id, a])), laitDe,
    reservations: new Map(reservees.map((r) => [r.id, r.naissanceId ? naissanceDe.get(r.naissanceId) : undefined])),
  }
}

/** Animaux achetés dont la fiche ne dit plus l'arrivée : l'écran ne les compte pas par leur fiche, leur achat les compte ici. */
async function chargerAchatsSansArrivee(userId: string, depenses: readonly { sourceType: string | null; sourceId: number | null }[], debut: Date, fin: Date) {
  const ids = (type: string) => depenses.flatMap((d) => (d.sourceType === type && d.sourceId != null ? [d.sourceId] : []))
  const hors = (r: { dateArrivee: Date | null }) => !r.dateArrivee || r.dateArrivee < debut || r.dateArrivee > fin
  const [lots, animaux] = await Promise.all([
    prisma.lotAnimaux.findMany({ where: { userId, id: { in: ids('achat_animal') } }, select: { id: true, dateArrivee: true, especeAnimaleId: true } }),
    prisma.animal.findMany({ where: { userId, id: { in: ids('achat_animal_individuel') } }, select: { id: true, dateArrivee: true, especeAnimaleId: true, lotId: true } }),
  ])
  return new Map<string, { especeId: string | null; lotId: number | null }>([
    ...lots.filter(hors).map((l) => [`achat_animal:${l.id}`, { especeId: l.especeAnimaleId, lotId: l.id }] as const),
    ...animaux.filter(hors).map((a) => [`achat_animal_individuel:${a.id}`, { especeId: a.especeAnimaleId, lotId: a.lotId }] as const),
  ])
}

/** `analytiques` : valeur des rations et des soins que l'atelier compte déjà ; les achats de ce poste ne pèsent que pour ce qui la dépasse. */
export async function chargerLignesElevage(userId: string, annee: number, analytiques: Partial<Record<PosteAnalytique, number>> = {}) {
  const debut = new Date(annee, 0, 1), fin = new Date(annee, 11, 31, 23, 59, 59, 999)
  const [lues, facturesLues, depensesLues, exploitation, affectations, cles] = await Promise.all([
    prisma.venteManuelle.findMany({ where: whereVentesRevenus(userId, debut, fin), select: { ...SELECT_VENTE_EN_LIGNE, ...SELECT_CONTEXTE_FISCAL_VENTE, date: true, description: true, module: true }, orderBy: [{ date: 'asc' }, { id: 'asc' }] }),
    chargerFacturesRevenus(userId, debut, fin),
    prisma.depenseManuelle.findMany({ where: whereDepensesComptables(userId, debut, fin), select: { ...SELECT_IDENTITE_DEPENSE, date: true, description: true, montant: true, categorie: true, module: true }, orderBy: [{ date: 'asc' }, { id: 'asc' }] }),
    prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }),
    prisma.affectationElevage.findMany({ where: { userId }, orderBy: { rang: 'asc' } }),
    chargerCles(userId),
  ])
  const devise = deviseCouranteExploitation(exploitation), decimales = decimalesMontant(devise)
  const toutes = await avecDeviseVersee(userId, lues, devise)
  // Deux devises ne s'additionnent jamais : l'écran dit quand il en laisse de côté.
  const ventes = lignesAuCentime(toutes.filter((v) => monnaieVente(v, devise) === devise), 'montant')
  const factures = facturesLues.filter((f) => monnaieFacture(f.emetteurSnapshot, f.date) === devise)
  const monnaies = await chargerMonnaiesDepenses(userId, depensesLues, devise)
  const depenses = depensesLues.filter((d) => monnaies.get(d.id) === devise)
  const parts = await chargerPartsVentesEnLigne(prisma, userId, ventes)
  const pieces = [...new Set(factures.flatMap((f) => { const id = f.type === 'avoir' ? f.factureOrigineId : f.id; return id != null && ateliersDeFacture(f).some((a) => a.module === 'elevage') ? [id] : [] }))]
  // Un avoir ou une annulation revient à l'atelier de la vente qu'il défait : c'est le jour de celle-ci qui compte.
  const annulees = [...new Set(ventes.flatMap((v) => { const c = v.auto && v.montant < 0 ? commandeDeLEcriture(v) : null; return c == null ? [] : [c] }))]
  const [productions, origines, datesPieces, datesCommandes] = await Promise.all([
    chargerProductions(userId, debut, fin), chargerOrigines(userId, ventes, pieces),
    prisma.facture.findMany({ where: { userId, id: { in: pieces } }, select: { id: true, date: true } }),
    annulees.length ? prisma.venteManuelle.findMany({ where: { userId, auto: true, sourceType: 'commande_boutique', sourceId: { in: annulees } }, select: { sourceId: true, date: true } }) : [],
  ])
  const jourPiece = new Map(datesPieces.map((f) => [f.id, numeroJour(f.date)])), jourCommande = new Map(datesCommandes.map((v) => [v.sourceId!, numeroJour(v.date)]))

  const decisions = new Map<string, { parts: PartEspece[]; par: string | null; le: string }>()
  for (const a of affectations) {
    const d = decisions.get(a.cle) ?? { parts: [], par: a.auteur, le: a.createdAt.toISOString() }
    // Lot ou espèce supprimés depuis : la part reste, sans eux.
    d.parts.push({ especeId: a.especeId, lotId: a.lotId, part: a.part })
    decisions.set(a.cle, d)
  }
  const parVenteProduit = (id: number, jour: number): { rattachement: Rattachement; famille: string; libelle: string | null } => {
    const p = origines.produits.get(id)
    if (!p) return { rattachement: INCONNU, famille: 'Autre', libelle: null }
    const famille = libelleTypeVente(p.type), libelle = p.description
    const parAnimal = direct(p.animal?.especeAnimaleId, p.animal?.lotId, 'La vente nomme l’animal.')
    if (parAnimal) return { rattachement: parAnimal, famille, libelle }
    const lait = p.lotFromageId ? origines.laitDe.get(p.lotFromageId) ?? [] : [], partsLait = partsDeProduction(lait)
    if (partsLait.length > 0) {
      const sur = partsLait.length === 1 && lait.every((t) => t.especeId !== null)
      return { famille, libelle, rattachement: { lien: sur ? 'direct' : 'propose', parts: partsLait, raison: `${sur ? 'Lait' : 'Au prorata du lait'} du lot de fromage ${p.lotFromage!.numeroLot}.` } }
    }
    return { rattachement: rattacherParProduction(p.type, jour, productions), famille, libelle }
  }
  const parAbattage = (id: number): Rattachement => {
    const a = origines.abattages.get(id)
    return direct(a?.animal?.especeAnimaleId ?? a?.lot?.especeAnimaleId, a?.lotId ?? a?.animal?.lotId, 'Animal ou lot abattu.') ?? { ...INCONNU, raison: 'L’abattage ne nomme ni animal ni lot.' }
  }
  const familleDe = (categorie: string | null | undefined) => { const produit = produitDe(categorie); return categorie && Object.hasOwn(PRECIS, categorie) ? PRECIS[categorie] : produit ? LIBELLES_PRODUIT[produit] : 'Autre' }

  const lignes: LigneElevage[] = []
  const ajouter = (l: Omit<LigneElevage, 'valide' | 'rattachement'>, rattachement: Rattachement) => {
    if (l.montant === 0) return
    const decision = decisions.get(l.cle)
    lignes.push({ ...l, rattachement: decision ? { lien: 'valide', parts: decision.parts, raison: 'Choix enregistré.' } : rattachement, valide: decision ? { par: decision.par, le: decision.le } : null })
  }

  for (const v of ventes) {
    const jour = jourCivilStocke(v.date)!, type = v.auto ? v.sourceType : null
    const commande = v.auto ? commandeDeLEcriture(v) : null, n = (commande != null ? jourCommande.get(commande) : undefined) ?? numeroJour(v.date)
    const base = commande != null ? `commande_boutique:${commande}` : type === 'reservation_elevage' && v.sourceRef ? `reservation_elevage:${v.sourceRef.split(':')[0]}`
      : type && ['vente_produit', 'abattage', 'paie_lait'].includes(type) && v.sourceId != null ? `${type}:${v.sourceId}` : `vente:${v.id}`
    const canal = commande != null ? 'Boutique' : type === 'caisse' ? 'Marché' : type === 'caisse_avoir' ? 'Retour au marché' : type === 'paie_lait' ? 'Laiterie' : type === 'reservation_elevage' ? 'Réservation' : type === 'abattage' ? 'Abattage' : type === 'vente_produit' ? 'Vente directe' : 'Saisie en comptabilité'
    const detail = parts.get(v.id)
    if (detail) {
      detail.forEach((p, i) => {
        if (p.module === 'elevage') ajouter({ cle: `${base}:${i}`, sens: 'recette', jour, canal, libelle: p.libelle ?? v.description, famille: familleDe(p.categorie), montant: p.montant }, rattacherParProduction(p.categorie, n, productions))
      })
      continue
    }
    const montant = ateliersDeVente(v).find((a) => a.module === 'elevage')?.montant
    if (montant === undefined) continue
    const ligne = { cle: base, sens: 'recette' as const, jour, canal, libelle: v.description, montant }
    if (type === 'vente_produit' && v.sourceId != null) { const o = parVenteProduit(v.sourceId, n); ajouter({ ...ligne, famille: o.famille }, o.rattachement) }
    else if (type === 'abattage' && v.sourceId != null) ajouter({ ...ligne, famille: LIBELLES_PRODUIT.viande }, parAbattage(v.sourceId))
    else if (type === 'paie_lait') ajouter({ ...ligne, famille: LIBELLES_PRODUIT.lait }, rattacherParProduction('lait', n, productions))
    else if (type === 'reservation_elevage') {
      const naissance = origines.reservations.get(v.sourceRef?.split(':')[0] ?? '')
      ajouter({ ...ligne, famille: LIBELLES_PRODUIT.animal }, direct(naissance?.mere?.especeAnimaleId ?? naissance?.lot?.especeAnimaleId, naissance?.lotId ?? naissance?.mere?.lotId, 'Portée réservée.') ?? { ...INCONNU, raison: 'La réservation ne nomme pas de portée.' })
    } else ajouter({ ...ligne, famille: familleDe(v.categorie) }, rattacherParProduction(v.categorie, n, productions))
  }

  const parFacture = <T extends { factureId: number | null }>(liste: Iterable<T>, id: number) => [...liste].filter((x) => x.factureId === id)
  for (const f of factures) {
    const montant = ateliersDeFacture(f).find((a) => a.module === 'elevage')?.montant
    if (!montant) continue
    const jour = jourCivilStocke(f.date)!, piece = (f.type === 'avoir' ? f.factureOrigineId : f.id) ?? f.id, n = jourPiece.get(piece) ?? numeroJour(f.date)
    const canal = `${f.type === 'avoir' ? 'Avoir' : 'Facture'} ${f.numero}`
    // Les ventes que porte la pièce disent leur origine ; ses lignes prises au stock, leur produit.
    const portees = [
      ...parFacture(origines.produits.values(), piece).map((p) => ({ cle: `vente_produit:${p.id}`, poids: p.prixTotal, ...parVenteProduit(p.id, n) })),
      ...parFacture(origines.abattages.values(), piece).map((a) => ({ cle: `abattage:${a.id}`, poids: a.prixVente ?? 0, rattachement: parAbattage(a.id), famille: LIBELLES_PRODUIT.viande as string, libelle: null })),
    ]
    // Hors stock, une ligne redit la vente que porte la pièce : elle ne pèse que ce qu'elle a de plus.
    const rendus = f.type === 'avoir' ? partsRendues(f, f.lignesRangees) : null
    const siennes = f.lignesRangees.map((l, i) => ({ ...l, rendu: rendus?.[i] ?? 0 })).filter((l) => l.atelier === 'elevage'), nommee = (l: (typeof siennes)[number]) => Boolean(l.articleStockType || (portees.length === 0 && l.categorieComptable))
    const reste = arrondiEuros(siennes.filter((l) => !nommee(l)).reduce((s, l) => s + l.montantTTC, 0) - portees.reduce((s, p) => s + p.poids, 0))
    const elements = [
      ...portees,
      ...(reste > 0 ? [{ cle: `facture:${piece}`, poids: reste, rattachement: INCONNU, famille: 'Autre', libelle: null }] : []),
      ...siennes.filter(nommee).map((l) => {
        const categorie = l.articleStockType && l.articleStockType !== 'boutique' ? l.articleStockType : l.categorieComptable
        return { cle: `ligne_facture:${l.id}`, poids: l.montantTTC, rattachement: rattacherParProduction(categorie, n, productions), famille: familleDe(categorie), libelle: l.description }
      }),
    ].filter((e) => e.poids > 0)
    if (rendus) {
      // L'avoir ne défait que ce qu'il nomme : sa ligne désigne celle de la facture, ou la vente du même montant.
      const rendu = new Map<string, number>(), rendre = (cle: string, montant: number) => rendu.set(cle, (rendu.get(cle) ?? 0) + montant), sansNom = elements.filter((e) => !e.cle.startsWith('ligne_facture:'))
      for (const l of siennes.filter((x) => x.rendu > 0)) {
        if (nommee(l)) { rendre(`ligne_facture:${l.id}`, l.rendu); continue }
        const pareilles = sansNom.filter((e) => Math.abs(e.poids - l.montantTTC) < 0.005), cibles = pareilles.length === 1 ? pareilles : sansNom
        repartirAuProrata(l.rendu, cibles.map((e) => e.poids)).forEach((part, i) => rendre(cibles[i].cle, part))
      }
      if ([...rendu.values()].some((r) => r > 0)) elements.splice(0, elements.length, ...elements.flatMap((e) => ((rendu.get(e.cle) ?? 0) > 0 ? [{ ...e, poids: rendu.get(e.cle)! }] : [])))
    }
    if (elements.length === 0) { ajouter({ cle: `facture:${piece}`, sens: 'recette', jour, canal, libelle: f.objet || f.clientNom, famille: 'Autre', montant }, INCONNU); continue }
    const montants = repartirAuProrata(montant, elements.map((e) => e.poids))
    elements.forEach((e, i) => ajouter({ cle: e.cle, sens: 'recette', jour, canal, libelle: e.libelle || f.objet || f.clientNom, famille: e.famille, montant: montants[i] }, e.rattachement))
  }

  // Charges comptables de l'élevage que ni l'achat d'un animal, ni un soin, ni une ration ne comptent déjà.
  const sansArrivee = await chargerAchatsSansArrivee(userId, depenses, debut, fin)
  const especes = await prisma.especeAnimale.findMany({ where: { OR: [{ lots: { some: { userId } } }, { animaux: { some: { userId } } }] }, select: { id: true, nom: true } })
  const seule: Rattachement = especes.length === 1 ? { lien: 'deduit', parts: [{ especeId: especes[0].id, lotId: null, part: 100 }], raison: 'Seule espèce de la ferme.' } : { ...INCONNU, raison: 'Cette charge ne nomme pas d’espèce.' }
  // Un bien durable pèse par son usure de l'année, comme dans Coûts de production, et non par son prix d'achat.
  const auSoir = jourCivilStocke(fin < new Date() ? fin : new Date())!, situation = await situationBiens(userId, annee, auSoir), portes = await achatsImmobilises(userId, debut, fin, situation.parAchat)
  const partElevage = (centimes: number, ateliers: (typeof situation.biens)[number]['ateliers']) => repartirAuProrata(arrondiEuros(centimes / 100), ateliers.map((p) => p.part)).reduce((s, m, i) => s + (ateliers[i].atelier === 'elevage' ? m : 0), 0)
  for (const { bien, montant } of situation.dotations) ajouter({ cle: `bien:${bien.id}`, sens: 'charge', jour: auSoir, canal: 'Bien durable', libelle: `Usure de l’année · ${bien.libelle}`, famille: 'Usure des biens', montant: partElevage(montant, bien.ateliers) }, seule)
  for (const { bien, net } of situation.sorties) ajouter({ cle: `bien-sorti:${bien.id}`, sens: 'charge', jour: bien.cedeLe!, canal: 'Bien durable', libelle: `Valeur restante à la sortie · ${bien.libelle}`, famille: 'Usure des biens', montant: partElevage(net, bien.ateliers) }, seule)
  const charges = depenses.flatMap((d) => {
    const compte = compteAchat(d.categorie), animal = d.auto && d.sourceId != null ? sansArrivee.get(`${d.sourceType}:${d.sourceId}`) : undefined
    if (INTERNES.has(d.sourceType ?? '') || (d.auto && ['achat_animal', 'achat_animal_individuel'].includes(d.sourceType ?? '') && !animal)) return []
    const poste = (Object.keys(COMPTES) as PosteAnalytique[]).find((p) => COMPTES[p] === compte.num), choisi = bucketModuleCompta(d.module)
    const part = lignesParAtelier({ montant: arrondiEuros(d.montant * (1 - (portes.get(d.id) ?? 0))) }, choisi === 'autre' && poste ? 'elevage' : choisi, cles.get(d.id), decimales).find((p) => p.atelier === 'elevage')
    return part ? [{ d, compte, poste, montant: part.montant, canal: cles.has(d.id) ? 'Charge partagée' : animal ? 'Achat d’animaux' : 'Dépense', rattachement: animal ? direct(animal.especeId, animal.lotId, 'Achat de cet animal ou de ce lot.')! : seule }] : []
  })
  // 800 € de vétérinaire et 5 € de soins notés : l'espèce soignée porte 5 €, les 795 € qui restent attendent un choix.
  // Un aliment encore en stock ne renchérit pas l'œuf : il pèse sur l'élevage, pas sur l'espèce.
  for (const poste of Object.keys(COMPTES) as PosteAnalytique[]) {
    const siennes = charges.filter((c) => c.poste === poste), achats = siennes.reduce((s, c) => s + c.montant, 0), notes = analytiques[poste] ?? 0
    if (notes <= 0 || achats <= 0) continue
    const restes = repartirAuProrata(Math.max(0, arrondiEuros(achats - notes)), siennes.map((c) => c.montant))
    siennes.forEach((c, i) => { c.montant = restes[i]; c.rattachement = { ...INCONNU, raison: 'Acheté au-delà de ce qui est noté : encore en stock, ou reste à noter.' }; if (c.canal === 'Dépense') c.canal = AU_DELA[poste] })
  }
  for (const c of charges) ajouter({ cle: `depense:${c.d.id}`, sens: 'charge', jour: jourCivilStocke(c.d.date)!, canal: c.canal, libelle: c.d.description, famille: c.compte.lib, montant: c.montant }, c.rattachement)
  return { lignes, devise, decimales, especes, autreDevise: ventes.length < toutes.length || factures.length < facturesLues.length || depenses.length < depensesLues.length, productions }
}

/** Ce qu'un avoir rend à chaque ligne de sa facture : celle qu'il nomme au même taux, sinon toutes au prorata, comme aux comptes. */
function partsRendues(avoir: { totalTTC: number; lignes: readonly { description: string; tauxTVA: number; montantTTC: number }[] }, origine: readonly { description: string; tauxTVA: number; montantTTC: number }[]): number[] {
  const nom = (l: { description: string }) => l.description.trim().toLocaleLowerCase('fr'), parts = origine.map(() => 0)
  for (const l of avoir.lignes) {
    const memes = origine.flatMap((o, i) => (nom(o) === nom(l) && Math.abs(o.tauxTVA - l.tauxTVA) < 0.001 ? [i] : []))
    if (memes.length !== 1) return repartirAvoirSurOrigine(avoir, origine)
    parts[memes[0]] += l.montantTTC
  }
  return avoir.lignes.length ? parts : repartirAvoirSurOrigine(avoir, origine)
}

const PRECIS: Record<string, string> = { produits_ruche: 'Miel et ruche', miel: 'Miel', cire: 'Cire', propolis: 'Propolis', pollen: 'Pollen', gelee_royale: 'Gelée royale', transformation: 'Produits transformés', transformations: 'Produits transformés', produits_transformes: 'Produits transformés' }

/** Enregistre un choix pour des lignes de l'année, valide leurs propositions ou retire un choix. */
export async function affecterLignes(userId: string, auteur: string | null, { annee, cles, parts }: AffectationDemandee): Promise<number> {
  const { lignes } = await chargerLignesElevage(userId, annee)
  const parCle = new Map(lignes.map((l) => [l.cle, l])), demandees = [...new Set(cles)]
  if (demandees.some((c) => !parCle.has(c))) throw new ErreurReglement('Une de ces ventes a changé entre-temps. Rechargez la page.', 409)
  if (parts) {
    const especes = [...new Set(parts.flatMap((p) => (p.especeId ? [p.especeId] : [])))], lots = [...new Set(parts.flatMap((p) => (p.lotId ? [p.lotId] : [])))]
    const [connues, siens] = await Promise.all([
      prisma.especeAnimale.count({ where: { id: { in: especes }, OR: [{ lots: { some: { userId } } }, { animaux: { some: { userId } } }] } }),
      prisma.lotAnimaux.findMany({ where: { userId, id: { in: lots } }, select: { id: true, especeAnimaleId: true } }),
    ])
    if (connues !== especes.length || siens.length !== lots.length || parts.some((p) => p.lotId && siens.find((l) => l.id === p.lotId)?.especeAnimaleId !== p.especeId)) throw new ErreurReglement('Cette espèce ou ce lot n’est pas dans votre élevage. Rechargez la page.', 409)
  }
  const aEcrire = parts === null ? [] : demandees.flatMap((cle) => {
    const choix = parts ?? (parCle.get(cle)!.rattachement.lien === 'propose' ? parCle.get(cle)!.rattachement.parts : null)
    if (!choix) throw new ErreurReglement('Une de ces lignes n’a pas de proposition : choisissez l’espèce.', 409)
    return choix.map((p, rang) => ({ userId, cle, rang, especeId: p.especeId, lotId: p.lotId, part: p.part, auteur }))
  })
  try {
    await prisma.$transaction([
      prisma.affectationElevage.deleteMany({ where: { userId, cle: { in: demandees } } }),
      ...(aEcrire.length ? [prisma.affectationElevage.createMany({ data: aEcrire })] : []),
    ])
  } catch (e) {
    // Deux validations en même temps : la seconde relit au lieu de doubler les parts.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ErreurReglement('Ces lignes viennent d’être rattachées ailleurs. Rechargez la page.', 409)
    throw e
  }
  return demandees.length
}
