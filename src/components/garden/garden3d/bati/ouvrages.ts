import { typeObjet } from "@/lib/jardin/objets-plan"
import { Atelier, type Lots } from "./atelier"
import { batiment, type Emprise } from "./batiment"
import { bordure, cloture, compost, divers, mur, poteau, rucher } from "./petits"
import { herbes, terreBattue } from "./pied"
import { LIBRE, type Raccord } from "./raccords"
import { chassis, serre, tunnel } from "./serre"

export interface Ouvrage extends Emprise {
  type: string
  /** Identifiant de l'objet : la même fiche donne toujours le même ouvrage. */
  id: number
  /** Murs et clôtures : ce qui les prolonge à chaque bout. */
  raccord?: Raccord
}

/** Un objet « autre » prend la forme que son nom annonce : un abri à outils n'est pas une palette. */
export function typeOuvrage({ type, nom }: { type: string; nom?: string | null }) {
  if (type !== "autre" || !nom) return type
  const n = nom.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  if (/\bruche/.test(n)) return "ruche"
  return /\b(abris?|cabanes?|cabanons?|chalet|remise|atelier|garage|hangar|grange|poulailler|chevrerie|bergerie|etable|ecurie|clapier)\b/.test(n) ? "batiment" : type
}

/** Dessine un ouvrage centré sur l'origine, `l` selon x et `p` selon z, en mètres. */
export function construire({ type, id, l, p, couleur, raccord = LIBRE }: Ouvrage): Lots {
  const a = new Atelier(id), emprise = { l, p, couleur }, hauteur = typeObjet(type).hauteur3D, X = l / 2, Z = p / 2
  // Pied d'ouvrage, dans le même repère que lui : longueur selon z, tourné ensuite s'il le faut.
  // Tracé en dernier, pour que ses tirages ne changent rien au style de l'ouvrage.
  const pied = (large: number, max = 0, force = 0.9) => {
    const x = Math.min(X, Z), z = Math.max(X, Z)
    a.patine = undefined
    terreBattue(a, x, z, large, force, raccord)
    if (max) herbes(a, x, z, { max })
  }
  switch (type) {
    case "batiment":
      batiment(a, emprise)
      pied(l * p > 60 ? 0.6 : 0.42, 125)
      break
    case "serre":
      serre(a, emprise)
      pied(0.3, 170)
      break
    case "tunnel":
      tunnel(a, emprise)
      break
    case "chassis":
      chassis(a, emprise)
      break
    case "mur":
      mur(a, emprise, hauteur, raccord)
      pied(0.24, 0, 0.7)
      break
    case "cloture":
      cloture(a, emprise, hauteur, raccord)
      break
    case "poteau":
      poteau(a, emprise, hauteur)
      break
    case "bordure":
      bordure(a, emprise)
      break
    case "compost":
      compost(a, emprise)
      pied(0.3, 0, 0.85)
      break
    case "ruche":
      rucher(a, emprise)
      break
    default:
      divers(a, emprise)
  }
  return a.livrer()
}
