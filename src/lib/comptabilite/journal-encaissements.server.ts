/** Lecture du journal des encaissements (E62) ; les règles sont dans `journal-encaissements.ts`. */
import type { Prisma } from '@prisma/client'
import prisma from '@/lib/prisma'
import { chargerFacturesParId } from '@/lib/kpi/compta'
import { jourCivilStocke } from '@/lib/jour-civil'
import { collecteTvaFrancaise } from '@/lib/territoires'
import { reglementDepuisModePaiement } from '@/lib/validations/reglement'
import { formatJourPiece } from '@/lib/facture-regles'
import { cleFacture, cleMiroirReglement, estAcompteReservation, estCibleEmprunt, pieceDuDossier, venteAnnuleePar } from './cle-reglement'
import { deviseCouranteExploitation, monnaieFacture } from './devise-reglement'
import { deviseDossier } from './devise-ecritures'
import { monnaieVente } from './devise-vente'
import { LIGNES_DETAIL } from './detail-vente'
import { bucketModuleCompta } from './modules'
import { enCentimes, entierCentimes } from './monnaie'
import { estFamilleVirement, FAMILLE_ESPECES, FAMILLES_VIREMENT } from './banque/familles-virement'
import { chargerHistoriqueRegimeTva, regimeTvaAu } from './regime-tva-historique'
import { schemaContexteFiscal } from './schema-contexte-fiscal'
import { repartirVentesEnLigne } from './ventes-en-ligne'
import { ateliersDeFacture, ateliersDeVente } from './ventilation-revenus'
import { ventilerTTC } from './ventilation-ttc'
import { chargerAvoirsParOrigine } from './avoirs-precedents.server'
import { repartirAvoirSurOrigine } from './repartition-avoir'
import { deroulerPiece, repartirCentimes, repartirMouvements, type AvoirDePiece, type EtatTaxe, type MouvementRecette, type NatureMouvement, type PieceReglee } from './journal-encaissements'

/** Argent déplacé entre deux poches de la ferme : ni recette ni dépense. */
export interface TransfertInterne { id: string; jour: string; libelle: string; montant: number; monnaie: string; de: string; vers: string }
/** Règlement saisi par erreur puis annulé : il n'a compté à aucune date. */
export interface SaisieAnnulee { id: string; jour: string; annuleLe: string; piece: string; libelle: string; montant: number; monnaie: string; motif: string | null }
/** Argent entré en banque que rien, dans Gleba, n'explique encore. */
export interface CreditSansPiece { id: string; jour: string; libelle: string; compte: string; montant: number; reste: number; monnaie: string; aVerifier: boolean }

export interface JournalEncaissements {
  mouvements: MouvementRecette[]
  transferts: TransfertInterne[]
  annulees: SaisieAnnulee[]
  creditsSansPiece: CreditSansPiece[]
}

const ORIGINES: Record<string, string> = {
  recolte: 'Vente de légumes', recolte_arbre: 'Vente de fruits', production_bois: 'Vente de bois', vente_produit: 'Vente d’élevage',
  abattage: 'Vente de viande', paie_lait: 'Paie de lait', commande_boutique: 'Commande de boutique', caisse: 'Ticket de caisse',
  caisse_avoir: 'Retour en caisse', reservation_elevage: 'Réservation d’élevage',
}

const lireVentes = (userId: string, where: Prisma.VenteManuelleWhereInput) => prisma.venteManuelle.findMany({
  where: { AND: [{ userId }, where] },
  include: { lignes: LIGNES_DETAIL, client: { select: { nom: true, userId: true } } },
})
type Vente = Awaited<ReturnType<typeof lireVentes>>[number]
type Facture = Awaited<ReturnType<typeof chargerFacturesParId>>[number]
type AvoirLu = AvoirDePiece & { id: number; numero: string; date: Date }
type Fiche = PieceReglee & { piece: string; jourPiece: string | null; origine: string; libelle: string; client: string | null; acompte: boolean; avoirs?: AvoirLu[] }

/** Pièce à écriture automatique : son dossier la désigne par sa source, sa ligne peut être régénérée. */
function critereVente(cle: string): Prisma.VenteManuelleWhereInput | null {
  if (cle.startsWith('vente:manuel:')) return { id: Number(cle.slice('vente:manuel:'.length)) }
  if (!cle.startsWith('["vente"')) return null
  const [, sourceType, mode, reference] = JSON.parse(cle) as string[]
  return { auto: true, sourceType, ...(mode === 'ref' ? { sourceRef: reference } : { sourceId: Number(reference) }) }
}

export async function chargerJournalEncaissements(userId: string, debut: Date, fin: Date): Promise<JournalEncaissements> {
  const periode = { gte: debut, lte: fin }
  const dedans = (d: Date) => d >= debut && d <= fin
  const [exploitation, historique, reglements, ventesPeriode, facturesPayees, avoirsPeriode, virements, operations] = await Promise.all([
    prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true, regimeTva: true } }),
    chargerHistoriqueRegimeTva(prisma, userId),
    prisma.reglement.findMany({
      where: { userId, dossier: { sens: 'encaissement' }, OR: [{ date: periode }, { annuleLe: periode }] },
      select: { dossierId: true },
    }),
    lireVentes(userId, { date: periode, paye: true }),
    prisma.facture.findMany({
      where: { userId, statut: 'payee', type: { not: 'avoir' }, OR: [{ datePaiement: periode }, { datePaiement: null, date: periode }] },
      select: { id: true, date: true, datePaiement: true, modePaiement: true },
    }),
    // Avoir de la période : à rembourser si sa facture est pointée payée, à déduire de ce qu'elle a déjà reçu sinon.
    prisma.facture.findMany({
      where: { userId, type: 'avoir', statut: { in: ['emise', 'payee'] }, date: periode, factureOrigineId: { not: null } },
      select: { id: true, numero: true, date: true, totalTTC: true, factureOrigineId: true, factureOrigineRef: { select: { statut: true, date: true, datePaiement: true, modePaiement: true } } },
    }),
    prisma.virementBancaire.findMany({
      where: { userId, OR: [{ operationSortie: { date: periode } }, { operationEntree: { date: periode } }] },
      include: { operationSortie: { include: { compte: { select: { nom: true, devise: true } } } }, operationEntree: { include: { compte: { select: { nom: true } } } } },
    }),
    prisma.operationBancaire.findMany({
      where: { userId, date: periode, statut: 'comptabilisee', virementsSortants: { none: {} }, virementsEntrants: { none: {} },
        compte: { OR: [{ connexionStripeId: null }, { connexionStripe: { modeTest: false } }] },
        OR: [{ brutCentimes: { gt: 0 } }, { famille: { in: [...FAMILLES_VIREMENT, FAMILLE_ESPECES] } }] },
      include: { compte: { select: { nom: true, devise: true } }, reglements: { where: { annuleLe: null, partieBancaire: 'principal' }, select: { montantCentimes: true } } },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    }),
  ])
  const deviseCourante = deviseCouranteExploitation(exploitation)
  const regimeAu = (date: Date) => regimeTvaAu(historique, date, exploitation?.regimeTva)

  // ─── Pièces : leurs dossiers, puis elles ──────────────────────────────
  const clesFactures = facturesPayees.map((f) => cleFacture(f.id))
  const clesVentes = new Map(ventesPeriode.map((v) => [v.id, cleMiroirReglement('vente', v)]))
  const clesAvoirs = new Set(avoirsPeriode.map((a) => cleFacture(a.factureOrigineId!)))
  const cibles = await prisma.cibleReglement.findMany({
    where: { userId, cle: { in: [...new Set([...clesFactures, ...clesVentes.values(), ...clesAvoirs])] } }, select: { cle: true, dossierId: true },
  })
  // Dès qu'un règlement est détaillé, sa cible existe et prend seule le relais du pointage.
  const suivies = new Set(cibles.map((c) => c.cle))
  const dossiers = await prisma.dossierReglement.findMany({
    where: { userId, id: { in: [...new Set([...reglements.map((r) => r.dossierId), ...cibles.flatMap((c) => (clesAvoirs.has(c.cle) ? [c.dossierId] : []))])] } },
    include: {
      cibles: { where: { userId } },
      reglements: { where: { userId }, orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }], include: { operationBancaire: { select: { libelle: true, date: true, compte: { select: { nom: true } } } } } },
    },
  })
  const factureDuDossier = (d: (typeof dossiers)[number]) => d.cibles.find((c) => c.type === 'Facture')
  const criteres = dossiers.flatMap((d) => (factureDuDossier(d) ? [] : d.cibles.flatMap((c) => critereVente(c.cle) ?? [])))
  const [factures, ventesDesDossiers] = await Promise.all([
    chargerFacturesParId(userId, [
      ...dossiers.flatMap((d) => { const f = factureDuDossier(d); return f ? [Number(f.reference)] : [] }),
      ...facturesPayees.filter((f) => !suivies.has(cleFacture(f.id))).map((f) => f.id),
      ...avoirsPeriode.map((a) => a.factureOrigineId!),
    ]),
    criteres.length ? lireVentes(userId, { OR: criteres }) : Promise.resolve([]),
  ])
  const avoirsEmis = await chargerAvoirsParOrigine(prisma, userId, factures.map((f) => f.id))
  const avoirsLus = new Map((await chargerFacturesParId(userId, [...avoirsEmis.values()].flat().map((a) => a.id))).map((a) => [a.id, a]))
  const parFacture = new Map(factures.map((f) => [f.id, f]))
  const taxesFactures = new Map((await prisma.facture.findMany({ where: { userId, id: { in: [...parFacture.keys(), ...avoirsLus.keys()] } }, select: { id: true, totalTVA: true } })).map((f) => [f.id, f.totalTVA]))
  // Une vente correctrice se lit sur la vente qu'elle corrige : seule celle-ci porte la clé du dossier.
  const estCorrection = (v: Vente) => v.sourceType === 'caisse_avoir' || (v.auto && venteAnnuleePar(v) !== null)
  const ventes = [...new Map([...ventesPeriode, ...ventesDesDossiers].map((v) => [v.id, v])).values()]
  const reparties = new Map((await repartirVentesEnLigne(prisma, userId, ventes)).map((v) => [v.id, v]))
  const parCle = new Map(ventes.filter((v) => !estCorrection(v)).map((v) => [cleMiroirReglement('vente', v), v]))
  const commandes = new Map((await prisma.commandeBoutique.findMany({
    where: { userId, id: { in: ventes.filter((v) => v.sourceType === 'commande_boutique' && v.sourceId != null && !v.clientNom).map((v) => v.sourceId!) } },
    select: { id: true, clientNom: true },
  })).map((c) => [c.id, c.clientNom]))

  // ─── Ce que chaque pièce dit d'elle-même ──────────────────────────────
  const taxeDeVente = (v: Pick<Vente, 'date' | 'montantTVA' | 'sourceType' | 'auto' | 'tvaInferee'>): { taxe: number | null; etatTaxe: EtatTaxe } => {
    const fige = schemaContexteFiscal.safeParse((v as { contexteFiscal?: unknown }).contexteFiscal)
    const regime = fige.success ? fige.data.regimeTva : regimeAu(v.date)
    // Les taux de la TGC ne sont pas gérés : ne rien affirmer.
    if (regime === 'tgc') return { taxe: null, etatTaxe: 'inconnue' }
    if (!collecteTvaFrancaise(regime)) return { taxe: 0, etatTaxe: 'connue' }
    const totaux = (v as { totauxParTauxTva?: unknown }).totauxParTauxTva as Record<string, { tva?: number }> | null | undefined
    if (totaux && Object.keys(totaux).length) return { taxe: enCentimes(Object.values(totaux).reduce((n, t) => n + (t.tva ?? 0), 0)), etatTaxe: 'connue' }
    // Commande de boutique d'avant le contexte figé : son taux se précise à la main (EC04).
    if (v.montantTVA == null || (v.sourceType === 'commande_boutique' && !fige.success && v.auto)) return { taxe: null, etatTaxe: 'inconnue' }
    return { taxe: enCentimes(v.montantTVA), etatTaxe: v.tvaInferee ? 'presumee' : 'connue' }
  }
  type Module = PieceReglee['ateliers'][number]['module']
  /** Montant de chaque atelier, avec la taxe de ses lignes quand elles sont connues. */
  const enParts = (parts: ReadonlyArray<{ module: Module; montant: number }>, lignes: ReadonlyArray<{ atelier: string; montantTVA: number }> = []) => parts.map((p) => ({
    module: p.module, montant: enCentimes(p.montant),
    ...(parts.length > 1 && lignes.length ? { taxe: lignes.reduce((n, l) => n + (bucketModuleCompta(l.atelier) === p.module ? enCentimes(l.montantTVA) : 0), 0) } : {}),
  }))
  const uniteDe = (monnaie: string | null) => (monnaie === 'XPF' ? 100 : 1)
  const ficheVente = (v: Vente): Fiche => ({
    ttc: enCentimes(v.montant), ...taxeDeVente(v), ateliers: enParts(ateliersDeVente(reparties.get(v.id) ?? v), v.lignes), unite: uniteDe(monnaieVente(v, deviseCourante)),
    piece: v.numeroPiece || (v.auto ? '' : 'VM-' + v.id), jourPiece: jourCivilStocke(v.date),
    origine: (v.auto && v.sourceType ? ORIGINES[v.sourceType] : null) ?? 'Vente saisie', libelle: v.description,
    client: v.clientNom || (v.client?.userId === userId ? v.client.nom : null) || (v.sourceId != null ? commandes.get(v.sourceId) ?? null : null),
    acompte: estAcompteReservation(v),
  })
  // Vente d'élevage rendue et remboursée : son écriture a disparu, elle dit encore d'où venait l'argent (FB-0GSK8S).
  const sansPiece = dossiers.flatMap((d) => (factureDuDossier(d) || d.cibles.some((c) => parCle.has(c.cle)) ? [] : d.cibles.filter((c) => c.type === 'VenteProduit').map((c) => Number(c.reference))))
  const rendues = new Map((sansPiece.length ? await prisma.venteProduit.findMany({ where: { userId, id: { in: sansPiece }, annule: true } }) : []).map((v) => [v.id, v]))
  const ficheRendue = (v: { date: Date; prixTotal: number; tauxTVA: number; type: string; description: string | null; client: string | null }): Fiche => ({
    ttc: enCentimes(v.prixTotal), ...taxeDeVente({ date: v.date, montantTVA: ventilerTTC(v.prixTotal, v.tauxTVA).montantTVA, sourceType: 'vente_produit', auto: true, tvaInferee: false }),
    ateliers: enParts([{ module: 'elevage', montant: v.prixTotal }]), piece: '', jourPiece: jourCivilStocke(v.date), origine: 'Vente d’élevage annulée',
    libelle: v.description || 'Vente ' + v.type, client: v.client, acompte: false,
  })
  /** Ce que chaque avoir retire à la facture, atelier par atelier : mêmes parts que les revenus et le FEC. */
  const avoirsDe = (f: Facture): AvoirLu[] => (avoirsEmis.get(f.id) ?? []).map((a, rang, tous) => {
    const taxe = enCentimes(taxesFactures.get(a.id) ?? 0), parts = ateliersDeFacture(avoirsLus.get(a.id)!)
    const rendus = repartirAvoirSurOrigine(a, f.lignesRangees, tous.slice(0, rang))
    // La taxe suit les lignes que l'avoir rend : du 20 % crédité seul n'enlève rien à l'atelier au 5,5 %.
    const taxes = repartirCentimes(taxe, parts.map((p) => f.lignesRangees.reduce((n, l, i) => n + (l.atelier === p.module && l.montantTTC ? (rendus[i] * l.montantTVA) / l.montantTTC : 0), 0)))
    return { id: a.id, numero: avoirsLus.get(a.id)!.numero, date: a.date, jour: jourCivilStocke(a.date)!, ttc: enCentimes(a.totalTTC), taxe, ateliers: parts.map((p, i) => ({ module: p.module, montant: -enCentimes(p.montant), taxe: taxes[i] })) }
  })
  const ficheFacture = (f: Facture): Fiche => ({
    avoirs: avoirsDe(f),
    ttc: enCentimes(f.totalTTC), taxe: enCentimes(taxesFactures.get(f.id) ?? 0), etatTaxe: 'connue', ateliers: enParts(ateliersDeFacture(f), f.lignesRangees), unite: uniteDe(monnaieFacture(f.emetteurSnapshot, f.date)),
    piece: f.numero, jourPiece: jourCivilStocke(f.date), origine: 'Facture', libelle: f.objet || 'Facture ' + f.numero, client: f.clientNom, acompte: f.type === 'acompte',
  })
  const mouvement = (o: Omit<MouvementRecette, 'motif' | 'banque'> & Partial<Pick<MouvementRecette, 'motif' | 'banque'>>): MouvementRecette => ({ motif: null, banque: null, ...o })
  const decrire = ({ piece, jourPiece, origine, libelle, client, etatTaxe }: Fiche) => ({ piece, jourPiece, origine, libelle, client, etatTaxe })

  const mouvements: MouvementRecette[] = []
  const annulees: SaisieAnnulee[] = []

  // 1. Règlements notés un à un. Un paiement rejeté est entré, puis reparti au jour du rejet.
  for (const d of dossiers) {
    // Détail entièrement annulé d'une pièce déclarée payée : elle a repris son pointage (`annulerReglement`).
    if (d.historiqueDeclarePaye && d.cibles.length === 0) continue
    // Un prêt reçu entre en banque sans être une recette : isolé avec les transferts.
    if (d.cibles.some(estCibleEmprunt)) continue
    const cible = factureDuDossier(d)
    const facture = cible ? parFacture.get(Number(cible.reference)) : undefined
    const vente = facture ? undefined : d.cibles.map((c) => parCle.get(c.cle)).find((v) => v)
    const rendue = facture || vente ? undefined : d.cibles.map((c) => (c.type === 'VenteProduit' ? rendues.get(Number(c.reference)) : undefined)).find((v) => v)
    const lue = facture ? ficheFacture(facture) : vente ? ficheVente(vente) : rendue ? { ...ficheRendue(rendue), unite: uniteDe(d.devise) } : null
    const fiche: Fiche = lue ? { ...lue, piece: lue.piece || pieceDuDossier(d) } : {
      ttc: entierCentimes(d.montantReferenceCentimes), taxe: null, etatTaxe: 'inconnue', ateliers: [],
      piece: pieceDuDossier(d), jourPiece: jourCivilStocke(d.datePiece), origine: 'Pièce supprimée', libelle: d.libelle, client: d.tiers, acompte: false,
    }
    for (const r of d.reglements) if (r.annuleLe && r.natureAnnulation !== 'rejet' && (dedans(r.annuleLe) || dedans(r.date))) annulees.push({
      id: r.id, jour: jourCivilStocke(r.date)!, annuleLe: jourCivilStocke(r.annuleLe)!, piece: fiche.piece, libelle: fiche.libelle,
      montant: entierCentimes(r.montantCentimes), monnaie: d.devise, motif: r.motifAnnulation,
    })
    const faits = d.reglements.flatMap((r) => {
      const montant = entierCentimes(r.montantCentimes)
      if (!r.annuleLe) return [{ r, date: r.date, montant, rejet: false }]
      return r.natureAnnulation === 'rejet' ? [{ r, date: r.date, montant, rejet: false }, { r, date: r.annuleLe, montant: -montant, rejet: true }] : []
    }).sort((a, b) => a.date.getTime() - b.date.getTime())
    const etapes = deroulerPiece(fiche.avoirs ?? [], faits.map((f) => ({ ...f, jour: jourCivilStocke(f.date)! })))
    repartirMouvements(fiche, etapes.map((e) => e.montant), etapes.map((e) => e.deduits)).forEach((part, i) => {
      const { avoir, fait } = etapes[i]
      // Déjà payée en partie, la facture change de taxe ou d'atelier avec l'avoir, sans qu'un centime bouge.
      if (avoir && dedans(avoir.date) && (part.taxe || part.ateliers.some((a) => a.ttc || a.taxe))) mouvements.push(mouvement({
        ...decrire(fiche), piece: avoir.numero, jourPiece: avoir.jour, origine: 'Avoir', libelle: `Taxe et ateliers corrigés, facture ${fiche.piece}`,
        id: `avoir:${avoir.id}`, jour: avoir.jour, nature: 'avoir', certitude: 'avoir', mode: 'Sans versement', monnaie: deviseDossier(d.devise),
        ttc: 0, taxe: part.taxe, ateliers: part.ateliers, rapprochement: 'sans_objet',
      }))
      if (!fait) return
      const { r, date, montant, rejet, jour } = fait
      if (!dedans(date)) return
      const nature: NatureMouvement = rejet ? 'rejet' : montant < 0 ? 'remboursement' : fiche.acompte || (fiche.jourPiece !== null && jour < fiche.jourPiece) ? 'acompte' : 'encaissement'
      mouvements.push(mouvement({
        ...decrire(fiche), id: `reglement:${r.id}${rejet ? ':rejet' : ''}`, jour, nature, certitude: 'detaille', mode: r.modeReglement,
        monnaie: deviseDossier(d.devise), ttc: montant, taxe: part.taxe, ateliers: part.ateliers,
        rapprochement: r.operationBancaire ? 'rapproche' : r.modeReglement === 'Espèces' ? 'caisse' : 'a_rapprocher',
        banque: r.operationBancaire ? `${r.operationBancaire.compte.nom} · ${formatJourPiece(r.operationBancaire.date)} · ${r.operationBancaire.libelle}` : null,
      }))
    })
  }

  // 2. Ventes pointées payées sans règlement noté : reçues le jour de la vente, comme au FEC.
  for (const v of ventesPeriode) {
    if (suivies.has(clesVentes.get(v.id)!) || v.montant === 0) continue
    const fiche = ficheVente(v)
    const mode = v.modeReglement && v.modeReglement !== 'À crédit' ? v.modeReglement : null
    const [part] = repartirMouvements(fiche, [fiche.ttc])
    mouvements.push(mouvement({
      ...decrire(fiche), id: `vente:${v.id}`, jour: fiche.jourPiece!, nature: fiche.ttc < 0 ? 'remboursement' : fiche.acompte ? 'acompte' : 'encaissement',
      certitude: mode ? 'declare' : 'a_qualifier', motif: mode ? null : v.modeReglement ? 'Pointée payée et « à crédit » à la fois.' : 'Pointée payée, sans mode de règlement.',
      mode, monnaie: monnaieVente(v, deviseCourante), ttc: fiche.ttc, taxe: part.taxe, ateliers: part.ateliers, rapprochement: mode === 'Espèces' ? 'caisse' : 'sans_detail',
    }))
  }

  // 3. Factures pointées payées sans règlement noté : reçues au jour du paiement, nettes des avoirs déjà émis.
  for (const p of facturesPayees) {
    const f = parFacture.get(p.id)
    if (suivies.has(cleFacture(p.id)) || !f) continue
    const fiche = ficheFacture(f), jour = p.datePaiement ?? p.date
    const deja = (fiche.avoirs ?? []).filter((a) => a.date <= jour)
    const recu = fiche.ttc - deja.reduce((n, a) => n + a.ttc, 0)
    if (recu <= 0) continue
    const mode = reglementDepuisModePaiement(p.modePaiement)
    const manque = [!p.datePaiement && 'le jour du paiement', !mode && 'le mode de règlement'].filter(Boolean)
    const [part] = repartirMouvements(fiche, [recu], [deja])
    mouvements.push(mouvement({
      ...decrire(fiche), id: `facture:${p.id}`, jour: jourCivilStocke(jour)!, nature: fiche.acompte ? 'acompte' : 'encaissement',
      certitude: manque.length ? 'a_qualifier' : 'declare', motif: manque.length ? `Facture pointée payée : il manque ${manque.join(' et ')}.` : null,
      mode, monnaie: monnaieFacture(f.emetteurSnapshot, f.date), ttc: recu, taxe: part.taxe, ateliers: part.ateliers, rapprochement: mode === 'Espèces' ? 'caisse' : 'sans_detail',
    }))
  }
  for (const a of avoirsPeriode) {
    const f = parFacture.get(a.factureOrigineId!), paiement = a.factureOrigineRef!.datePaiement ?? a.factureOrigineRef!.date
    if (!f || a.factureOrigineRef!.statut !== 'payee' || suivies.has(cleFacture(f.id)) || a.date <= paiement) continue
    const fiche = ficheFacture(f), rendu = -enCentimes(a.totalTTC)
    const tous = fiche.avoirs ?? [], rang = tous.findIndex((x) => x.id === a.id), avant = tous.slice(0, rang)
    const [, part] = repartirMouvements(fiche, [avant.reduce((n, x) => n - x.ttc, fiche.ttc), rendu], [avant, tous.slice(0, rang + 1)])
    mouvements.push(mouvement({
      ...decrire(fiche), piece: a.numero, jourPiece: jourCivilStocke(a.date), origine: 'Avoir', libelle: `Avoir sur la facture ${f.numero}`,
      id: `avoir:${a.id}`, jour: jourCivilStocke(a.date)!, nature: 'remboursement', certitude: 'a_qualifier',
      motif: 'Avoir émis après le paiement : aucun remboursement n’est noté.', mode: null, monnaie: monnaieFacture(f.emetteurSnapshot, f.date),
      ttc: rendu, taxe: part.taxe, ateliers: part.ateliers, rapprochement: 'sans_detail',
    }))
  }

  // 4. Entre deux poches de la ferme : isolé, jamais compté.
  const transferts: TransfertInterne[] = virements.map((v) => ({
    id: v.id, jour: jourCivilStocke(v.operationSortie.date)!, libelle: v.operationSortie.libelle, montant: Math.abs(entierCentimes(v.operationSortie.brutCentimes)),
    monnaie: v.operationSortie.compte.devise, de: v.operationSortie.compte.nom, vers: v.operationEntree.compte.nom,
  }))
  for (const d of dossiers) if (d.cibles.some(estCibleEmprunt)) for (const r of d.reglements) if (!r.annuleLe && dedans(r.date)) transferts.push({
    id: r.id, jour: jourCivilStocke(r.date)!, libelle: d.libelle, montant: Math.abs(entierCentimes(r.montantCentimes)), monnaie: d.devise,
    de: d.tiers || 'Prêteur', vers: r.operationBancaire?.compte.nom ?? (r.modeReglement === 'Espèces' ? 'Caisse' : 'Banque'),
  })
  const creditsSansPiece: CreditSansPiece[] = []
  for (const o of operations) {
    const brut = entierCentimes(o.brutCentimes), especes = o.famille === FAMILLE_ESPECES
    if (especes || estFamilleVirement(o.famille)) {
      const autre = especes ? 'Caisse' : 'Autre compte'
      transferts.push({ id: o.id, jour: jourCivilStocke(o.date)!, libelle: o.libelle, montant: Math.abs(brut), monnaie: o.compte.devise,
        de: brut > 0 ? autre : o.compte.nom, vers: brut > 0 ? o.compte.nom : autre })
      continue
    }
    const reste = brut - o.reglements.reduce((n, r) => n + Math.abs(entierCentimes(r.montantCentimes)), 0)
    if (reste > 0) creditsSansPiece.push({ id: o.id, jour: jourCivilStocke(o.date)!, libelle: o.libelle, compte: o.compte.nom, montant: brut, reste, monnaie: o.compte.devise, aVerifier: o.aVerifier })
  }
  const parJour = (a: { jour: string; id: string }, b: { jour: string; id: string }) => a.jour.localeCompare(b.jour) || a.id.localeCompare(b.id)
  return { mouvements: mouvements.sort(parJour), transferts: transferts.sort(parJour), annulees: annulees.sort(parJour), creditsSansPiece }
}
