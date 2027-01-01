/**
 * Lot de récolte relié à une ligne de devis, de bon ou de facture : la ligne dit « Radis », son prix est celui des
 * radis, et le lien ne porte qu'un numéro. Le lot rattaché aux poireaux entre-temps sortait sous le nom et au prix
 * des radis (voisine de la fiche du 2027-01-01 sur la vente d'un lot corrigé). Deux gardes :
 * - à l'enregistrement, le nom affiché quand le stock a été choisi (`articleNom`) est comparé à celui du moment ;
 * - ensuite, un lot porté par un document encore à livrer ne change plus d'espèce (`documentQuiPorte`).
 */
import type { Prisma } from '@prisma/client'
import { ErreurCommerciale } from './regles'

/** Stocks dont le nom vient de la récolte, et change avec elle. */
const TYPES_LOTS = ['recolte', 'fruit', 'bois']

export function exigerArticleLu(article: { type: string; nom: string }, ligne: { articleNom?: string | null }) {
  if (!ligne.articleNom || !TYPES_LOTS.includes(article.type) || ligne.articleNom.trim() === article.nom.trim()) return
  throw new ErreurCommerciale(`Le stock « ${ligne.articleNom.trim()} » a été corrigé depuis que vous l’avez choisi : c’est maintenant « ${article.nom} ». Rien n’est enregistré. Retirez cette ligne, actualisez les stocks, puis choisissez-le à nouveau.`)
}

/** Le nom lu ne sert qu'au contrôle : il ne s'enregistre pas avec la ligne. */
export function sansNomLu<T extends { articleNom?: string | null }>(ligne: T): T {
  if (ligne.articleNom === undefined) return ligne
  const copie = { ...ligne }
  delete copie.articleNom
  return copie
}

/** Document encore à livrer ou à facturer qui porte ce lot, dit comme à l'écran, ou `null`. À lire sous le verrou du stock. */
export async function documentQuiPorte(tx: Prisma.TransactionClient, userId: string, type: 'recolte' | 'fruit', id: number): Promise<string | null> {
  const lignes = { some: { articleStockType: type, articleStockId: String(id) } }
  const document = await tx.documentCommercial.findFirst({
    where: { userId, lignes, OR: [
      { type: 'livraison', statut: { in: ['brouillon', 'emis'] } },
      { type: 'devis', statut: { in: ['brouillon', 'emis', 'accepte'] }, factureId: null, bonLivraison: { is: null } },
    ] },
    select: { type: true, statut: true, numero: true, clientNom: true }, orderBy: { createdAt: 'asc' },
  })
  if (document) {
    const nom = document.type === 'devis' ? 'devis' : 'bon de livraison'
    return `${document.statut === 'brouillon' ? `le brouillon de ${nom}` : `le ${nom} ${document.numero}`} de ${document.clientNom}`
  }
  const facture = await tx.facture.findFirst({ where: { userId, statut: 'brouillon', lignes }, select: { clientNom: true } })
  return facture ? `le brouillon de facture${facture.clientNom ? ` de ${facture.clientNom}` : ''}` : null
}

export const messageLotDeDocument = (document: string) =>
  `Ce lot est sur ${document}, sous son nom et au prix d’aujourd’hui. Retirez-le de ce document, ou annulez-le, puis changez l’espèce de la récolte.`
