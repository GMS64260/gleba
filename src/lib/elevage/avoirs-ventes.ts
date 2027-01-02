/**
 * Avoirs à déduire des ventes d'élevage facturées. Une vente créditée en entier et remboursée restait
 * comptée dans le chiffre d'affaires du tableau de bord (5,48 € de miel, fiche du 2026-12-31), alors que
 * l'atelier et la comptabilité ne la comptaient plus. Même règle que les récoltes : l'avoir se déduit de
 * la vente qu'il crédite, jamais pour plus que cette vente.
 */
import { repartirAvoirsParLot } from '@/lib/comptabilite/avoirs-bois'
import { STATUTS_FACTURE_HORS_VENTES } from '@/lib/kpi/compta'

export interface VenteFacturable { id: number; factureId: number | null; prixTotal: number | null }
export interface ClientAvoirs {
  facture: {
    findMany: (args: {
      where: { userId: string; type: 'avoir'; statut: { notIn: string[] }; factureOrigineId: { in: number[] } }
      select: { factureOrigineId: true; totalTTC: true }
    }) => Promise<Array<{ factureOrigineId: number | null; totalTTC: number | null }>>
  }
}

/** Montant à déduire de chaque vente facturée, au centime ; absent de la table quand rien n'est à déduire. */
export async function avoirsParVenteElevage(client: ClientAvoirs, userId: string, ventes: readonly VenteFacturable[]): Promise<Map<number, number>> {
  const facturees = ventes.filter((v) => v.factureId != null)
  if (!facturees.length) return new Map()
  const avoirs = await client.facture.findMany({
    where: { userId, type: 'avoir', statut: { notIn: STATUTS_FACTURE_HORS_VENTES }, factureOrigineId: { in: [...new Set(facturees.map((v) => v.factureId!))] } },
    select: { factureOrigineId: true, totalTTC: true },
  })
  if (!avoirs.length) return new Map()
  const parts = repartirAvoirsParLot(
    avoirs.map((a) => ({ factureOrigineId: a.factureOrigineId, montant: Number(a.totalTTC) || 0 })),
    facturees.map((v) => ({ id: v.id, factureId: v.factureId, montant: v.prixTotal ?? 0 })),
  )
  const prix = new Map(facturees.map((v) => [v.id, v.prixTotal ?? 0]))
  return new Map([...parts].map(([id, part]) => [id, Math.round(Math.min(prix.get(id) ?? 0, part) * 100) / 100] as const).filter(([, part]) => part > 0))
}

/** Prix d'une vente, avoirs déduits. */
export const netDAvoirs = (vente: VenteFacturable, avoirs: ReadonlyMap<number, number>): number =>
  Math.round(((vente.prixTotal ?? 0) - (avoirs.get(vente.id) ?? 0)) * 100) / 100
