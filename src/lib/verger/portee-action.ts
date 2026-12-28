/**
 * Sur quels arbres porte une action de la liste : ceux que l'on a cochés, ou
 * tous ceux que la liste affiche. L'ordre est celui du tri visible, toutes pages
 * confondues : le relevé GPS et les étiquettes suivent le même rang. Module pur.
 */
export type Portee = 'coches' | 'affiches'

/** Une planche imprime 60 étiquettes ; au-delà, il en faut plusieurs. */
export const ETIQUETTES_PAR_PLANCHE = 60

export const arbresDeLaPortee = <A>(portee: Portee, coches: readonly A[], affiches: readonly A[]): readonly A[] =>
  portee === 'coches' && coches.length > 0 ? coches : affiches

export const libellePortee = (portee: Portee, nombre: number) =>
  portee === 'coches'
    ? nombre > 1 ? `Les ${nombre} cochés` : 'L’arbre coché'
    : nombre > 1 ? `Les ${nombre} affichés` : 'L’arbre affiché'

/** Planches successives, dans l'ordre : 130 arbres en donnent trois. */
export function planches<A>(arbres: readonly A[], taille = ETIQUETTES_PAR_PLANCHE): { arbres: A[]; de: number; a: number }[] {
  return Array.from({ length: Math.ceil(arbres.length / taille) }, (_, i) => {
    const part = arbres.slice(i * taille, (i + 1) * taille)
    return { arbres: part, de: i * taille + 1, a: i * taille + part.length }
  })
}

export const aUnePosition = (a: { gpsLat?: number | null; gpsLng?: number | null }) => a.gpsLat != null && a.gpsLng != null
