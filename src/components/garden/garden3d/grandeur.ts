import { empreintePlantMetres } from "@/lib/plan/unites-plants"
import { hashId, type implantation } from "./implantation"
import { diametreCulture, type Catalogue3D } from "./modeles"

type Lot = ReturnType<typeof implantation>[number]

/** Les pieds d'un lot à leur vraie taille. Sans modèle au catalogue, ils gardent leur emprise. */
export function grandeurNature(catalogue: Catalogue3D | undefined, { id, culture, croissance, emprise, instances }: Lot): Lot["instances"] {
  const diametre = diametreCulture(catalogue, culture, croissance, empreintePlantMetres(culture), hashId(id))
  return diametre ? instances.map(pied => ({ ...pied, size: pied.size * diametre / emprise })) : instances
}
