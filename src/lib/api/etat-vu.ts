/**
 * Ce que l'écran montrait d'une fiche quand il a posé sa question.
 *
 * Fiche du 2026-12-27 : « Supprimer cette récolte ? » restait ouverte sur un
 * poste pendant qu'un autre vendait la récolte ; répondre « Supprimer » effaçait
 * la récolte, sa vente et sa recette. La réponse porte sur ce que la personne a
 * lu : l'écran joint cette empreinte, le serveur la compare à la fiche relue
 * sous verrou, et refuse si elles diffèrent. La liste est alors relue et la
 * question se repose sur l'état du moment.
 */

type Valeur = string | number | boolean | null | undefined

export const CODE_FICHE_CHANGEE = 'FICHE_CHANGEE'

/** « statut=en_stock|reste=12|sorties=0 » : quantités au millième, vide si absent. */
export function empreinteVue(etat: Record<string, Valeur>): string {
  return Object.entries(etat)
    .map(([cle, v]) => `${cle}=${typeof v === 'number' ? Math.round(v * 1000) / 1000 : v ?? ''}`)
    .join('|')
}

/** Adresse de suppression, avec ce que l'écran montrait. */
export function avecEtatVu(url: string, empreinte: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}vu=${encodeURIComponent(empreinte)}`
}

/** `null` : l'appelant n'a rien dit de ce qu'il voyait. */
export function etatVu(request: { url: string }): string | null {
  return new URL(request.url).searchParams.get('vu')
}

/** Vrai quand l'écran a dit ce qu'il voyait et que la fiche n'est plus celle-là. */
export function etatVuPerime(request: { url: string }, actuel: string): boolean {
  const vu = etatVu(request)
  return vu !== null && vu !== actuel
}

/** « Cette récolte a changé depuis… » : rien n'est supprimé, on relit puis on recommence. */
export const messageFicheChangee = (sujet: string) =>
  `${sujet} a changé depuis que la question s’est affichée : rien n’a été supprimé. La liste vient d’être relue, vérifiez-la puis recommencez.`

/** Récolte de fruits ou lot de bois : statut, reste en stock, sorties notées. */
export const vueLot = (lot: { statut?: string | null; reste: number; sorties: number }) =>
  empreinteVue({ statut: lot.statut || 'en_stock', reste: lot.reste, sorties: lot.sorties })

/** Récolte de légumes : elle se vend et sort par parts, la quantité de la ligne est donc son reste. */
export const vueRecolte = (r: { statut?: string | null; quantite: number; stockDisponibleCommercial?: number | null }) =>
  vueLot({ statut: r.statut, reste: r.stockDisponibleCommercial ?? r.quantite, sorties: 0 })

const jourVu = (date: Date | string | null | undefined) => (date ? new Date(date).toISOString() : null)

/** Opération du verger : prévue ou faite, ses dates, son produit et sa dépense. Un traitement corrigé ailleurs n'est plus celui de la question. */
export const vueTravail = (travail: {
  fait: boolean; cout?: number | null; date: Date | string; datePrevue?: Date | string | null
  produit?: string | null; quantite?: number | null; description?: string | null
}) =>
  empreinteVue({
    fait: travail.fait, cout: travail.cout ?? null, le: jourVu(travail.date), prevu: jourVu(travail.datePrevue),
    produit: travail.produit ?? null, quantite: travail.quantite ?? null, note: travail.description ?? null,
  })

/** Fiche à version (`version-fiche.ts`) : toute correction la change. */
export const vueVersion = (fiche: { version?: number | null }) => empreinteVue({ version: fiche.version })

/** Campagne de plantation : ses étapes et ses observations partent avec elle. */
export const vueCampagne = (campagne: { updatedAt: Date | string; _count: { etapes: number; observations: number } }) =>
  empreinteVue({ modif: new Date(campagne.updatedAt).toISOString(), etapes: campagne._count.etapes, observations: campagne._count.observations })
