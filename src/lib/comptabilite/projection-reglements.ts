import { chargerSoldesReglements } from './lecture-reglements'
import {
  cleFacture,
  cleMiroirReglement,
  cleSourceReglement,
  estAcompteReservation,
  estIndemnite,
  venteAnnuleePar,
  type IdentiteMiroir,
} from './cle-reglement'
import { enCentimes } from './monnaie'
import prisma from '@/lib/prisma'
import { chargerMontantsNetsCaisse } from '@/lib/caisse/creances'
import type { DbReglement } from './cibles-reglement'
import { chargerNetsVentesAnnulees, netVenteAnnulee } from './commandes-annulees'

async function chargerProjectionMiroirs(
  userId: string,
  nature: 'vente' | 'depense',
  lignes: readonly (IdentiteMiroir & { montant: number })[],
  cles: string[],
  borne?: Date,
) {
  const lire = async (db: DbReglement) => {
    const [suivis, nets] = await Promise.all([
      chargerSoldesReglements(userId, cles, db, borne),
      nature === 'vente'
        ? chargerMontantsNetsCaisse(db, userId, lignes, borne)
        : Promise.resolve(new Map<string, number>()),
    ])
    // Lues APRÈS le journal : une annulation validée entre les deux lectures
    // laisse un reste à payer nul, jamais une créance qui n'existe plus.
    const netsAnnulees = nature === 'vente'
      ? await chargerNetsVentesAnnulees(db, userId, lignes, borne)
      : new Map<string, number>()
    return { suivis, nets, netsAnnulees }
  }
  // Les avoirs et le journal de règlements doivent voir le même remboursement validé.
  if (nature === 'vente' && lignes.some((l) => l.sourceType === 'caisse' && l.sourceRef)) {
    return prisma.$transaction(lire, { isolationLevel: 'RepeatableRead' })
  }
  return lire(prisma)
}
/** Écriture qui en corrige une autre : elle ne se règle pas à part (remboursement de caisse, commande ou réservation annulée, somme gardée). */
const estCorrection = (m: { sourceType: string | null; sourceRef?: string | null }) =>
  m.sourceType === 'caisse_avoir' || venteAnnuleePar(m) != null

/** Montant net d'une vente corrigée, en centimes ; `undefined` si rien ne la corrige à cette date. */
function netCorrige(
  m: IdentiteMiroir,
  montant: number,
  nets: ReadonlyMap<string, number>,
  netsAnnulees: ReadonlyMap<string, number>,
): number | undefined {
  if (m.sourceType === 'caisse' && m.sourceRef) return nets.get(m.sourceRef) ?? enCentimes(montant)
  return netVenteAnnulee(netsAnnulees, m)
}

export async function enrichirFacturesReglements<T extends { id: number; totalTTC: number }>(
  userId: string,
  lignes: T[],
  borne?: Date,
) {
  const suivis = await chargerSoldesReglements(
    userId,
    lignes.map((l) => cleFacture(l.id)),
    undefined,
    borne,
  )
  return lignes.map((l) => ({
    ...l,
    montantRegle: suivis.has(cleFacture(l.id))
      ? suivis.get(cleFacture(l.id))!.regleCentimes / 100
      : null,
  }))
}
export async function enrichirMiroirsReglements<T extends IdentiteMiroir & { montant: number }>(
  userId: string,
  nature: 'vente' | 'depense',
  lignes: T[],
  borne?: Date,
) {
  const {suivis,nets,netsAnnulees}=await chargerProjectionMiroirs(userId,nature,lignes,lignes.map(l=>cleMiroirReglement(nature,l)),borne)
  return lignes.map((l) => {
    const s = suivis.get(cleMiroirReglement(nature, l))
    const correction=nature==='vente'&&estCorrection(l)
    const net=nature==='vente'?netCorrige(l,l.montant,nets,netsAnnulees):undefined
    const original=net!==undefined
    const reference=net??enCentimes(l.montant)
    return {
      ...l,
      ...(correction?{reglementsDisponibles:false}:{}),
      montantRegle: !correction&&s ? s.regleCentimes / 100 : null,
      resteAPayer: correction?0:(s||original)?Math.max(0,reference-(s?.regleCentimes??0))/100:null,
      /** Reçu au-delà de ce que la vente vaut encore (annulée, remboursée en partie) : à rendre au client. */
      aRendre: correction||!s?0:Math.max(0,s.regleCentimes-reference)/100,
    }
  })
}
export async function enrichirVentesElevageReglements<
  T extends { id: number; prixTotal: number; factureId: number | null },
>(userId: string, lignes: T[], borne?: Date) {
  const cle = (l: T) =>
    l.factureId ? cleFacture(l.factureId) : cleSourceReglement('vente', 'vente_produit', l.id)
  const suivis = await chargerSoldesReglements(userId, lignes.map(cle), undefined, borne)
  return lignes.map((l) => {
    const s = suivis.get(cle(l))
    return {
      ...l,
      montantRegle: s ? s.regleCentimes / 100 : null,
      resteAPayer:
        s && !l.factureId ? Math.max(0, enCentimes(l.prixTotal) - s.regleCentimes) / 100 : null,
    }
  })
}

import { MIROIR_VENTE_PAR_SOURCE, MIROIR_DEPENSE_PAR_SOURCE } from './suivi-ecriture'
export async function enrichirLignesReglements<
  T extends {
    id: string
    source: string
    sourceId: number
    montant: number
    comptable?: boolean
    reglementsDisponibles?: boolean
    factureId?: number | null
    facture?: { id: number } | null
  },
>(userId: string, nature: 'vente' | 'depense', lignes: T[], miroirs: IdentiteMiroir[]) {
  const parId = new Map(miroirs.map((m) => [m.id, m]))
  const cle = (l: T) => {
    const factureId = l.facture?.id ?? l.factureId ?? (l.source === 'Facture' ? l.sourceId : null)
    if (factureId) return cleFacture(factureId)
    if (l.source === 'VenteManuelle' || l.source === 'DepenseManuelle') {
      const m = parId.get(l.sourceId)
      return m ? cleMiroirReglement(nature, m) : ''
    }
    const type =
      nature === 'vente' ? MIROIR_VENTE_PAR_SOURCE[l.source] : MIROIR_DEPENSE_PAR_SOURCE[l.source]
    return type ? cleSourceReglement(nature, type, l.sourceId) : ''
  }
  const presents=lignes.flatMap(l=>{
    const m=(l.source==='VenteManuelle'||l.source==='DepenseManuelle')?parId.get(l.sourceId):null
    return m?[{...m,montant:l.montant}]:[]
  })
  const {suivis,nets,netsAnnulees}=await chargerProjectionMiroirs(userId,nature,presents,lignes
      .filter((l) => l.comptable !== false)
      .map(cle)
      .filter(Boolean))
  return lignes.map((l) => {
    const s = suivis.get(cle(l))
    const m=l.source==='VenteManuelle'?parId.get(l.sourceId):null
    const correction=nature==='vente'&&!!m&&estCorrection(m)
    // Somme gardée : une recette déjà reçue, sur la vente d'origine.
    const gardee=!!m&&estIndemnite(m)
    const net=nature==='vente'&&m?netCorrige(m,l.montant,nets,netsAnnulees):undefined
    const original=net!==undefined
    const reference=net??enCentimes(l.montant)
    return {
      ...l,
      // Vente annulée, ou l'écriture qui l'annule : ni « encaissée » ni « à encaisser ». Une
      // vente annulée en partie garde ce qui en a été payé : elle se lit comme les autres.
      ...(m&&!gardee&&(venteAnnuleePar(m)!=null||netVenteAnnulee(netsAnnulees,m)===0)?{annulee:true as const}:{}),
      reglementsDisponibles: correction?false:l.reglementsDisponibles ?? !(m&&estAcompteReservation(m)&&net===undefined),
      montantRegle: gardee ? l.montant : !correction&&s ? s.regleCentimes / 100 : null,
      resteAPayer:
        correction?0:(s||original) && !l.facture && !l.factureId
          ? Math.max(0, reference - (s?.regleCentimes??0)) / 100
          : null,
    }
  })
}
