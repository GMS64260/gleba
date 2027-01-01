/**
 * Ce qu'une proposition du plan de rotation montre : la planche, l'année, l'étape, son itinéraire et
 * ses semaines. Servie avec la proposition (`vue`), rendue telle quelle à la création, et comparée
 * aux propositions du moment : cochée sur un écran pendant qu'un autre changeait l'année de départ de
 * la planche, la proposition de haricot créait sa culture alors que l'étape prévoyait désormais la
 * betterave (fiche du 2026-12-31).
 */
export const vueProposition = (l: {
  plancheId: string; plancheRef?: string | null; annee: number; itpId: string | null; especeId: string | null
  semaineSemis: number | null; semainePlantation: number | null; semaineRecolte: number | null; rotationAnnee?: number
}): string => [l.plancheRef ?? l.plancheId, l.annee, l.itpId ?? '', l.especeId ?? '', l.semaineSemis ?? '', l.semainePlantation ?? '', l.semaineRecolte ?? '', l.rotationAnnee ?? ''].join('|')
