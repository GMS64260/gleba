import prisma from '@/lib/prisma'
import type { Devise } from '@/lib/territoires'
import { arrondiEuros, lignesAuCentime } from './arrondi'
import { construireImpayees } from './impayees'
import { lireFacturesNeesDUneVente } from './facture-nee-d-une-vente'
import { reglementDepuisModePaiement } from '@/lib/validations/reglement'
import { monnaieVente } from './devise-vente'
import { projeterDevisesImpayees } from './ventilation-impayees'
import { avecDeviseVersee, chargerMonnaiesDepenses, chargerMonnaiesVentesBrutes, monnaieVenteBrute } from './devise-ecritures'
import {
  enrichirFacturesReglements,
  enrichirMiroirsReglements,
  enrichirVentesElevageReglements,
} from './projection-reglements'
/** Somme due à un fournisseur ou par lui, avec sa devise figée quand elle est demandée. */
export type DetteCompta = { id: number; montant: number; monnaie?: Devise | null }
/** Pour réclamer son dû : une créance se montre quel que soit son exercice, même datée de demain (à Nouméa, demain a déjà commencé). */
export const FIN_DES_TEMPS = new Date('9999-12-31T23:59:59Z')

/**
 * Même périmètre pour les créances et leurs trois représentations comptables.
 * Avec `deviseCourante`, chaque vente manuelle porte sa devise figée
 * (`monnaie`) pour la ventilation par devise ; sans, elle n'en porte pas.
 */
export async function chargerEncoursCompta(userId: string, debut: Date | null, fin: Date, deviseCourante?: Devise | null) {
  const date = { ...(debut ? { gte: debut } : {}), lte: fin }
  const lues = await Promise.all([
    prisma.facture.findMany({ where: { userId, date, statut: { in: ['emise', 'payee'] } } }),
    prisma.venteProduit.findMany({ where: { userId, date, annule: false, factureId: null } }),
    prisma.venteManuelle.findMany({ where: { userId, date }, include: { client: { select: { nom: true, userId: true } } } }),
    prisma.depenseManuelle.findMany({ where: { userId, date, comptable: true } }),
  ])
  // Au centime avant les règlements et les sommes (FB-88N2JL).
  const factures = lignesAuCentime(lues[0], 'totalTTC'), ventes = lignesAuCentime(lues[1], 'prixTotal')
  // Un ticket de caisse ne porte que le numéro de la fiche : le nom de l'acheteur s'y lit.
  const nommees = lues[2].map(({ client, ...m }) => ({ ...m, clientNom: m.clientNom || (client?.userId === userId ? client.nom : null) }))
  const manuelles = lignesAuCentime(deviseCourante !== undefined ? await avecDeviseVersee(userId, nommees, deviseCourante) : nommees, 'montant'), depenses = lignesAuCentime(lues[3], 'montant')
  // Les avoirs d'un autre exercice peuvent aussi corriger une facture de la
  // période : l'identité d'origine fait foi, pas la date du miroir.
  const avoirsManquants = factures.filter((f) => f.type !== 'avoir').length
    ? lignesAuCentime(await prisma.facture.findMany({
        where: {
          userId,
          type: 'avoir',
          statut: { in: ['emise', 'payee'] },
          date: { lte: fin },
          factureOrigineId: { in: factures.filter((f) => f.type !== 'avoir').map((f) => f.id) },
          id: { notIn: factures.map((f) => f.id) },
        },
      }), 'totalTTC')
    : []
  const [fs, vs, ms, ds] = await Promise.all([
    enrichirFacturesReglements(userId, [...factures, ...avoirsManquants], fin),
    enrichirVentesElevageReglements(userId, ventes, fin),
    enrichirMiroirsReglements(userId, 'vente', manuelles, fin),
    enrichirMiroirsReglements(userId, 'depense', depenses, fin),
  ])
  // Devise d'une vente d'élevage : celle de son écriture ou de ses versements, comme les autres ventes.
  const monnaiesElevage = deviseCourante !== undefined
    ? await chargerMonnaiesVentesBrutes(userId, vs.map((v) => ({ sourceType: 'vente_produit' as const, id: v.id, factureId: null })), deviseCourante)
    : null
  const monnaieElevage = (id: number) => monnaiesElevage ? { monnaie: monnaieVenteBrute(monnaiesElevage, { sourceType: 'vente_produit', id }, deviseCourante ?? null) } : {}
  const credits = new Map<number, number>()
  for (const f of fs)
    if (f.type === 'avoir' && f.factureOrigineId)
      credits.set(f.factureOrigineId, (credits.get(f.factureOrigineId) ?? 0) + f.totalTTC)
  // Payée à la vente, sans versement détaillé : le FEC de l'année du paiement a tenu pour reçu le montant
  // net des avoirs de cette année-là (`encaissementsDeclares`). Un avoir plus récent est à rendre au client.
  const parId = new Map(fs.map((f) => [f.id, f])), avoirsTardifs = new Map<number, number>()
  for (const a of fs) {
    const f = a.type === 'avoir' && a.factureOrigineId ? parId.get(a.factureOrigineId) : undefined
    if (!f || f.statut !== 'payee' || f.montantRegle != null || !reglementDepuisModePaiement(f.modePaiement)) continue
    const paiement = f.datePaiement ?? f.date
    if (paiement <= fin && a.date.getFullYear() > paiement.getFullYear()) avoirsTardifs.set(f.id, (avoirsTardifs.get(f.id) ?? 0) + a.totalTTC)
  }
  const neesDUneVente = await lireFacturesNeesDUneVente(prisma, userId, [...avoirsTardifs.keys()])
  const facturesProjetees = fs.map((f) => {
    const statut =
      f.type !== 'avoir' && f.montantRegle != null
        ? Math.round((f.totalTTC - (credits.get(f.id) ?? 0) - f.montantRegle) * 100) > 0
          ? 'emise'
          : 'payee'
        : f.statut === 'payee' && f.datePaiement && f.datePaiement > fin
          ? 'emise'
          : f.statut
    return { ...f, statut, date: f.date.toISOString() }
  })
  const creances = construireImpayees({
    factures: facturesProjetees,
    ventes: vs
      .filter((v) => (v.montantRegle != null ? (v.resteAPayer ?? 0) > 0 : !v.paye))
      .map((v) => ({ ...v, date: v.date.toISOString(), ...monnaieElevage(v.id) })),
    ventesManuelles: ms
      .filter((m) => (m.montantRegle != null ? (m.resteAPayer ?? 0) > 0 : !m.paye))
      .map((m) => ({
        ...m, date: m.date.toISOString(), client: m.clientNom,
        ...(deviseCourante !== undefined ? { monnaie: monnaieVente(m, deviseCourante) } : {}),
      })),
  })
  const monnaiesVentes = ms.map((m) => ({ id: m.id, ...(deviseCourante !== undefined ? { monnaie: monnaieVente(m, deviseCourante) } : {}) }))
  // Reçu pour une vente annulée, ou au-delà d'un avoir : une dette envers le client, comme son
  // compte 411 créditeur au FEC. La copie d'une vente d'élevage se lit sur cette vente.
  const aRendre = projeterDevisesImpayees([
    ...facturesProjetees.filter((f) => f.type !== 'avoir').map((f) => ({
      id: f.id, source: 'Facture', date: f.date, montant: arrondiEuros(f.montantRegle != null ? f.montantRegle + (credits.get(f.id) ?? 0) - f.totalTTC
        : neesDUneVente.has(f.id) ? avoirsTardifs.get(f.id)! : 0),
    })),
    ...vs.map((v) => ({ id: v.id, source: 'VenteProduit', ...monnaieElevage(v.id), montant: v.montantRegle == null ? 0 : arrondiEuros(v.montantRegle - v.prixTotal) })),
    ...ms.filter((m) => !(m.auto && m.sourceType === 'vente_produit')).map((m) => ({ id: m.id, source: 'VenteManuelle', montant: m.aRendre })),
  ].filter((i) => i.montant > 0), { factures: facturesProjetees, ventesManuelles: monnaiesVentes })
  const dettesRestantes = ds
    .filter((d) => (d.montantRegle != null ? (d.resteAPayer ?? 0) > 0 : !d.paye))
    .filter((d) => (d.resteAPayer ?? d.montant) > 0)
  // Devise d'une dette : celle de son dossier de règlement (figée), sinon la
  // devise courante (lot devise-totaux-api, tour 2).
  const monnaiesDettes = deviseCourante !== undefined
    ? await chargerMonnaiesDepenses(userId, dettesRestantes, deviseCourante)
    : null
  const dettes = dettesRestantes.map((d) => ({
    id: d.id,
    montant: d.resteAPayer ?? d.montant,
    ...(monnaiesDettes ? { monnaie: monnaiesDettes.get(d.id) ?? null } : {}),
  }))
  // Payé au-delà de l'achat : une somme à récupérer, comme le compte 401 débiteur du FEC (C19).
  const tropVerses = ds.filter((d) => d.montantRegle != null && arrondiEuros(d.montantRegle - d.montant) > 0)
  const monnaiesTropVerses = deviseCourante !== undefined && tropVerses.length ? await chargerMonnaiesDepenses(userId, tropVerses, deviseCourante) : null
  const aRecuperer = tropVerses.map((d) => ({
    id: d.id, montant: arrondiEuros(d.montantRegle! - d.montant),
    ...(monnaiesTropVerses ? { monnaie: monnaiesTropVerses.get(d.id) ?? null } : {}),
  }))
  return {
    creances: {
      ...creances,
      items: projeterDevisesImpayees(creances.items, {
        factures: facturesProjetees,
        ventesManuelles: monnaiesVentes,
      }),
    },
    aRendre: { total: arrondiEuros(aRendre.reduce((n, i) => n + i.montant, 0)), items: aRendre },
    aRecuperer: { total: arrondiEuros(aRecuperer.reduce((n, i) => n + i.montant, 0)), items: aRecuperer as DetteCompta[] },
    dettes: {
      total: Math.round(dettes.reduce((n, d) => n + d.montant, 0) * 100) / 100,
      nombre: dettes.length,
      /** Dettes une à une ; `monnaie` seulement quand `deviseCourante` est fournie. */
      items: dettes as DetteCompta[],
    },
  }
}

/**
 * Argent reçu ou versé au plus tard à `fin` pour une pièce datée d'après. Les
 * encours lisent les pièces de la période : un virement reçu en décembre pour
 * une facture de janvier était au FEC de décembre et nulle part au bilan
 * (revue du 2026-12-27). La pièce venue, il s'impute sur elle et n'est plus ici.
 */
export async function chargerAvancesCompta(userId: string, fin: Date, deviseCourante?: Devise | null) {
  const date = { gt: fin }
  const [factures, ventesBrutes, manuelles, depenses] = await Promise.all([
    prisma.facture.findMany({ where: { userId, date, type: { not: 'avoir' }, statut: { in: ['emise', 'payee'] } } }),
    prisma.venteProduit.findMany({ where: { userId, date, annule: false, factureId: null } }),
    prisma.venteManuelle.findMany({ where: { userId, date } }),
    prisma.depenseManuelle.findMany({ where: { userId, date, comptable: true } }),
  ])
  const lues = deviseCourante !== undefined ? await avecDeviseVersee(userId, manuelles, deviseCourante) : manuelles
  const [fs, vs, ms, ds] = await Promise.all([
    enrichirFacturesReglements(userId, factures, fin),
    enrichirVentesElevageReglements(userId, ventesBrutes, fin),
    enrichirMiroirsReglements(userId, 'vente', lues, fin),
    enrichirMiroirsReglements(userId, 'depense', depenses, fin),
  ])
  const ferme = <T,>(valeur: T) => (deviseCourante !== undefined ? { monnaie: valeur } : {})
  const monnaiesElevage = deviseCourante !== undefined
    ? await chargerMonnaiesVentesBrutes(userId, vs.map((v) => ({ sourceType: 'vente_produit' as const, id: v.id, factureId: null })), deviseCourante)
    : null
  const clients = projeterDevisesImpayees([
    // Déclarée payée d'avance sans versement détaillé : reçue en entier ce jour-là, comme au FEC.
    ...fs.map((f) => ({ id: f.id, source: 'Facture', date: f.date.toISOString(), montant: f.montantRegle ?? (f.statut === 'payee' && f.datePaiement && f.datePaiement <= fin ? f.totalTTC : 0) })),
    ...vs.map((v) => ({ id: v.id, source: 'VenteProduit', montant: v.montantRegle ?? 0, ...(monnaiesElevage ? ferme(monnaieVenteBrute(monnaiesElevage, { sourceType: 'vente_produit', id: v.id }, deviseCourante ?? null)) : {}) })),
    ...ms.filter((m) => !(m.auto && m.sourceType === 'vente_produit')).map((m) => ({ id: m.id, source: 'VenteManuelle', montant: m.montantRegle ?? 0 })),
  ].filter((i) => i.montant > 0), {
    factures: fs, ventesManuelles: ms.map((m) => ({ id: m.id, ...ferme(monnaieVente(m, deviseCourante ?? null)) })),
  })
  const versees = ds.filter((d) => (d.montantRegle ?? 0) > 0)
  const monnaies = deviseCourante !== undefined && versees.length ? await chargerMonnaiesDepenses(userId, versees, deviseCourante) : null
  const fournisseurs: DetteCompta[] = versees.map((d) => ({ id: d.id, montant: d.montantRegle!, ...(monnaies ? { monnaie: monnaies.get(d.id) ?? null } : {}) }))
  const total = (items: ReadonlyArray<{ montant: number }>) => arrondiEuros(items.reduce((n, i) => n + i.montant, 0))
  return { clients: { total: total(clients), items: clients }, fournisseurs: { total: total(fournisseurs), items: fournisseurs } }
}
