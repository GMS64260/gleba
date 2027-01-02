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

/** Au-delà, un texte part sous forme de condensé : l'empreinte voyage dans l'adresse de la requête. */
const TEXTE_EN_CLAIR = 40

/**
 * Un long texte libre (les notes d'un travail) ne part pas en clair dans
 * l'adresse : quelques milliers de caractères accentués dépassaient la taille
 * qu'un serveur accepte, et la suppression devenait impossible. Sa longueur et
 * un condensé (FNV-1a) suffisent à dire qu'il a changé.
 */
function texteVu(texte: string): string {
  if (texte.length <= TEXTE_EN_CLAIR) return texte
  let h = 0x811c9dc5
  for (let i = 0; i < texte.length; i++) { h ^= texte.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return `~${texte.length}.${(h >>> 0).toString(36)}`
}

/** « statut=en_stock|reste=12|sorties=0 » : quantités au millième, vide si absent, long texte condensé. */
export function empreinteVue(etat: Record<string, Valeur>): string {
  return Object.entries(etat)
    .map(([cle, v]) => `${cle}=${typeof v === 'number' ? Math.round(v * 1000) / 1000 : typeof v === 'string' ? texteVu(v) : v ?? ''}`)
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
export const messageFicheChangee = (sujet: string, fait: 'supprimé' | 'annulé' = 'supprimé') =>
  `${constatFicheChangee(sujet, fait)} La liste vient d’être relue, vérifiez-la puis recommencez.`
/** Le constat seul, pour un refus lu par plusieurs écrans : chacun dit ensuite ce qu'il a relu, ou non. */
export const constatFicheChangee = (sujet: string, fait: 'supprimé' | 'annulé' = 'supprimé') =>
  `${sujet} a changé depuis que la question s’est affichée : rien n’a été ${fait}.`

/**
 * Récolte de fruits ou lot de bois : statut, reste en stock, sorties notées, et
 * la version de la fiche quand elle en a une. Sans elle, une récolte de 10 kg
 * d'oranges corrigée en 10 kg de mangues d'une autre parcelle gardait la même
 * empreinte : la question posée sur les oranges supprimait les mangues.
 */
export const vueLot = (lot: { statut?: string | null; reste: number; sorties: number; version?: number | null }) =>
  empreinteVue({ statut: lot.statut || 'en_stock', reste: lot.reste, sorties: lot.sorties, version: lot.version ?? null })

const jourVu = (date: Date | string | null | undefined) => (date ? new Date(date).toISOString() : null)

/**
 * Récolte de légumes : elle se vend et sort par parts, la quantité de la ligne
 * est donc son reste. Avec la version de la fiche : un lot périmé dont on
 * corrige la date limite garde son statut et son poids, et la suppression
 * confirmée sur l'ancienne fiche emportait le lot redevenu utilisable (fiche
 * du 2026-12-31).
 */
export const vueRecolte = (r: {
  statut?: string | null; quantite: number; stockDisponibleCommercial?: number | null; version?: number | null
  clientId?: number | null; clientNom?: string | null; dateVente?: Date | string | null; prixTotal?: number | null; factureId?: number | null
}) =>
  empreinteVue({
    statut: r.statut || 'en_stock', reste: r.stockDisponibleCommercial ?? r.quantite, sorties: 0, version: r.version ?? null,
    // Une récolte vendue se supprime avec sa vente : celle que la question montrait, pas celle refaite
    // entre-temps pour un autre client (ni la vente ni son annulation ne font avancer la version).
    client: r.clientId ?? null, nom: r.clientNom ?? null, le: jourVu(r.dateVente), montant: r.prixTotal ?? null, facture: r.factureId ?? null,
  })


/**
 * Opération du verger : prévue ou faite, ses dates, son produit, sa dépense, et
 * ce dont dépend le droit de vendre les fruits : type, délai avant récolte,
 * nature du produit. Un délai passé de 2 à 14 jours ailleurs n'est plus le
 * traitement de la question : le supprimer lèverait un refus de vente jamais vu.
 */
export const vueTravail = (travail: {
  fait: boolean; cout?: number | null; date: Date | string; datePrevue?: Date | string | null
  produit?: string | null; quantite?: number | null; description?: string | null
  type?: string | null; unite?: string | null; dar?: number | null; natureProduit?: string | null; notes?: string | null
}) =>
  empreinteVue({
    fait: travail.fait, cout: travail.cout ?? null, le: jourVu(travail.date), prevu: jourVu(travail.datePrevue),
    produit: travail.produit ?? null, quantite: travail.quantite ?? null, note: travail.description ?? null,
    type: travail.type ?? null, unite: travail.unite ?? null, dar: travail.dar ?? null,
    nature: travail.natureProduit ?? null, notes: travail.notes ?? null,
  })

/**
 * Vente d'une récolte de fruits ou d'un lot de bois, telle que la question
 * « Annuler cette vente ? » la montrait : acheteur, jour, montant, facture.
 * Une vente annulée puis refaite pour un autre client entre-temps n'est plus
 * celle-là, et une facture émise depuis ne doit pas partir avec elle.
 */
export const vueVente = (vente: {
  statut?: string | null; version?: number | null; clientId?: number | null; clientNom?: string | null
  dateVente?: Date | string | null; montant?: number | null; factureId?: number | null
}) =>
  empreinteVue({
    statut: vente.statut || 'en_stock', version: vente.version ?? null, client: vente.clientId ?? null,
    nom: vente.clientNom ?? null, le: jourVu(vente.dateVente), montant: vente.montant ?? null, facture: vente.factureId ?? null,
  })

/** Fiche à version (`version-fiche.ts`) : toute correction la change. */
export const vueVersion = (fiche: { version?: number | null }) => empreinteVue({ version: fiche.version })

/** Lot ou animal : sa version, et son statut, que réformer ou clore change sans elle. */
export const vueFicheElevage = (fiche: { version?: number | null; statut?: string | null }) =>
  empreinteVue({ version: fiche.version, statut: fiche.statut ?? null })

/** Campagne de plantation : ses étapes et ses observations partent avec elle. */
export const vueCampagne = (campagne: { updatedAt: Date | string; _count: { etapes: number; observations: number } }) =>
  empreinteVue({ modif: new Date(campagne.updatedAt).toISOString(), etapes: campagne._count.etapes, observations: campagne._count.observations })

/**
 * Culture à supprimer, avec ses récoltes : la version de la fiche et chaque lot (identifiant et poids). La
 * version d'une culture n'avance qu'à sa première récolte : sans les lots, une pesée faite au champ pendant
 * que la question restait ouverte au bureau partait avec la culture (fiche du 2026-12-31).
 */
export const vueCulture = (culture: { version?: number | null; recoltes: ReadonlyArray<{ id: number; quantite?: number | null }> }) =>
  empreinteVue({
    version: culture.version,
    recoltes: [...culture.recoltes].sort((a, b) => a.id - b.id).map((r) => `${r.id}:${Math.round((r.quantite ?? 0) * 1000) / 1000}`).join(','),
  })

/**
 * Ce qu'un écran peut dire d'une culture au moment de poser la question ; `null` s'il n'a lu ni sa version
 * ni ses récoltes : la suppression part alors sans empreinte, comme avant, plutôt qu'avec une empreinte fausse.
 */
export function vueCultureAffichee(culture: { version?: unknown; recoltes?: unknown } | null | undefined): string | null {
  if (!culture || typeof culture.version !== 'number' || !Array.isArray(culture.recoltes)) return null
  if (!culture.recoltes.every((r) => r && typeof r === 'object' && typeof (r as { id?: unknown }).id === 'number')) return null
  return vueCulture(culture as { version: number; recoltes: Array<{ id: number; quantite?: number | null }> })
}

