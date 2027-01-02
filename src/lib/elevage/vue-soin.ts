/**
 * Ce que la carte d'un soin montrait quand on a pressé « Fait ».
 *
 * Un contrôle affiché sur la Combe, passé aux Aulnes sur un autre poste, était enregistré fait sur les
 * Aulnes et disparaissait de l'agenda (fiche du 2027-01-02). Un soin se valide avec sa version de fiche.
 * Une injection de protocole porte sa propre empreinte : la version du soin avance aussi quand une autre
 * injection est faite, et valider les deux d'affilée serait refusé à tort.
 */
import { CODE_FICHE_CHANGEE, empreinteVue } from '@/lib/api/etat-vu'
import { CODE_MODIFIE_AILLEURS } from '@/lib/api/version-lue'
import { jourAffiche } from '@/lib/jour-civil'

type SoinVu = { type: string; produit?: string | null; dose?: string | null; voie?: string | null; animalId: number | null; lotId: number | null }

export const vueInjection = (soin: SoinVu, injection: { statut: string; datePrevue: Date }): string => empreinteVue({
  type: soin.type, produit: soin.produit, dose: soin.dose, voie: soin.voie, animal: soin.animalId, lot: soin.lotId,
  prevue: injection.datePrevue.toISOString(), statut: injection.statut,
})

export const MESSAGE_SOIN_CHANGE = 'Ce soin a été modifié depuis son affichage (animal, lot, produit ou date). Rien n’a été enregistré : vérifiez-le dans la liste relue, puis validez-le de nouveau.'

/**
 * Le soin affiché « à faire » est déjà fait : second appui, réponse perdue puis nouvel essai, ou validation sur
 * un autre poste. « Validez-le de nouveau » enverrait chercher un soin qui a quitté la liste : on dit ce qui est noté.
 */
export const CODE_SOIN_DEJA_FAIT = 'SOIN_DEJA_FAIT'
export const messageDejaFait = (quoi: 'Ce soin' | 'Cette injection', date: Date | null, cible?: string | null): string =>
  `${quoi} est déjà noté${quoi === 'Ce soin' ? '' : 'e'} fait${quoi === 'Ce soin' ? '' : 'e'}${date ? ` le ${jourAffiche(date)}` : ''}${cible ? `, pour ${cible}` : ''}. Rien d’autre n’a été enregistré.`

/** Motif d'une validation refusée ; `change` : le soin n'est plus celui de l'écran, la liste est à relire. */
export async function refusValidationSoin(reponse: Response): Promise<{ motif: string; change: boolean }> {
  const corps = await reponse.json().catch(() => null) as { error?: unknown; code?: unknown } | null
  const dejaFait = corps?.code === CODE_SOIN_DEJA_FAIT
  const change = dejaFait || corps?.code === CODE_MODIFIE_AILLEURS || corps?.code === CODE_FICHE_CHANGEE
  return { motif: change && !dejaFait ? MESSAGE_SOIN_CHANGE : typeof corps?.error === 'string' ? corps.error : '', change }
}
