import type { Prisma } from '@prisma/client'
import { jourParis } from './bilan-lait'

/**
 * Avertissement (jamais un blocage) quand du lait cru est vendu un jour où un
 * délai d'attente lait est actif. La vente n'est pas liée à des animaux
 * précis : impossible de refuser avec certitude, l'éleveur vérifie l'origine
 * du lait. Sert à l'enregistrement comme à la correction d'une vente : une
 * vente redatée dans le délai ne disait rien (revue du 2026-12-19).
 *
 * `null` quand aucun traitement ne couvre le jour de la vente.
 */
export async function avertissementAttenteLaitVente(
  db: Pick<Prisma.TransactionClient, 'soinAnimal'>,
  userId: string,
  dateVente: Date,
): Promise<string | null> {
  // Fenêtre bornée des DEUX côtés, en jours civils : un soin fait le
  // lendemain de la vente ne la concerne pas.
  const jourVente = jourParis(dateVente)
  const attentes = (await db.soinAnimal.findMany({
    where: {
      userId,
      fait: true,
      date: { lt: new Date(dateVente.getTime() + 2 * 86_400_000) },
      finAttenteLait: { gte: new Date(dateVente.getTime() - 2 * 86_400_000) },
    },
    select: {
      date: true,
      finAttenteLait: true,
      animal: { select: { id: true, nom: true, identifiant: true } },
      lot: { select: { id: true, nom: true } },
    },
    orderBy: { finAttenteLait: 'desc' },
    take: 500,
  })).filter((s) => jourParis(s.date) <= jourVente && s.finAttenteLait != null && jourParis(s.finAttenteLait) >= jourVente).slice(0, 20)
  if (attentes.length === 0) return null

  const cibles = attentes.map((a) =>
    a.animal ? a.animal.nom || a.animal.identifiant || `#${a.animal.id}` : a.lot?.nom || `lot #${a.lot?.id}`
  )
  const apercu = [...new Set(cibles)].slice(0, 3).join(', ')
  const finMax = attentes[0].finAttenteLait
  return `⚠ Délai d'attente lait actif sur ${attentes.length} traitement(s) (${apercu}${cibles.length > 3 ? '…' : ''}` +
    `${finMax ? `, jusqu'au ${finMax.toLocaleDateString('fr-FR')}` : ''}). Vérifiez que ce lait n'en provient pas.`
}
