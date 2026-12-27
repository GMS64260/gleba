/**
 * Champs d'une observation de santé qui n'existent que pour certains types et
 * certaines méthodes. Le formulaire les masquait sans les retirer : une
 * maladie corrigée en carence enregistrait encore son produit, et le registre
 * général y lisait un traitement (fiche du 2026-12-27).
 *
 * Module pur, partagé par l'écran et les routes.
 */
import { formatNombre } from "@/lib/format-utils"
import { methodeExigeCertiphyto } from "@/lib/phyto/methodes"
import { estMethodeChimiqueObservation, estMethodeProduitPhytopharmaceutique } from "@/lib/tracabilite/conformite-observation-phyto"

/** Types d'observation qui peuvent porter un traitement appliqué. */
const TYPES_TRAITES = new Set(["maladie", "ravageur"])
export const accepteTraitement = (type: string | null | undefined) => TYPES_TRAITES.has(type ?? "")

const METHODES_SANS_PRODUIT = new Set(["mecanique_manuel", "mecanique", "prophylaxie"])
/** Cette méthode emploie-t-elle un produit, donc une dose et un délai ? */
export const methodeAvecProduit = (methode: string | null | undefined) => Boolean(methode) && !METHODES_SANS_PRODUIT.has(methode!)

const CHAMPS_PRODUIT = ["produit", "numAMM", "doseAppliquee", "uniteDose", "dar", "surfaceTraiteeHa"] as const
const CHAMPS_CERTIPHYTO = ["volumeBouillieLHa", "volumeBouillieLTotal", "certiphytoNum", "zntDistanceM", "zntRespectee"] as const
export type ChampSansObjet = "methodeTraitement" | (typeof CHAMPS_PRODUIT)[number] | (typeof CHAMPS_CERTIPHYTO)[number]

/**
 * Champs à vider pour ce type et cette méthode. Sans méthode (saisie
 * ancienne), rien n'est retiré : on ne sait pas ce qui a été appliqué.
 */
export function champsSansObjet(o: { type?: string | null; methodeTraitement?: string | null }): ChampSansObjet[] {
  if (!accepteTraitement(o.type)) return ["methodeTraitement", ...CHAMPS_PRODUIT, ...CHAMPS_CERTIPHYTO]
  if (!o.methodeTraitement) return []
  if (!methodeAvecProduit(o.methodeTraitement)) return [...CHAMPS_PRODUIT, ...CHAMPS_CERTIPHYTO]
  const vides: ChampSansObjet[] = []
  if (!estMethodeProduitPhytopharmaceutique(o.methodeTraitement)) vides.push("numAMM")
  if (!estMethodeChimiqueObservation(o.methodeTraitement) && !methodeExigeCertiphyto(o.methodeTraitement)) vides.push(...CHAMPS_CERTIPHYTO)
  return vides
}

type Nature = { type?: string | null; methodeTraitement?: string | null }

/**
 * Champs qu'une correction retire : ceux que la nouvelle valeur n'a pas, et
 * seulement si le type ou la méthode change. Une ancienne carence qui porte un
 * produit se corrige donc sur sa dose sans perdre le reste, et changer sa
 * seule méthode ne juge que la méthode.
 */
export function champsRetires(avant: Nature, final: Nature): ChampSansObjet[] {
  if ((avant.type || null) !== (final.type || null)) return champsSansObjet(final)
  if ((avant.methodeTraitement || null) === (final.methodeTraitement || null)) return []
  return champsSansObjet({ type: "maladie", methodeTraitement: final.methodeTraitement })
}

/** Copie de `corps` où les champs sans objet valent null ; en correction (`avant`), ceux qu'elle retire. */
export function sansChampsSansObjet<T extends Record<string, unknown>>(corps: T, final: Nature, avant?: Nature | null): T {
  return { ...corps, ...Object.fromEntries((avant ? champsRetires(avant, final) : champsSansObjet(final)).map((champ) => [champ, null])) }
}

/** Ce qu'une correction retire d'un traitement enregistré, en clair, ou null. */
export function traitementRetire(
  avant: Nature & { produit?: string | null; numAMM?: string | null; doseAppliquee?: number | null; uniteDose?: string | null; dar?: number | null; surfaceTraiteeHa?: number | null
    volumeBouillieLHa?: number | null; volumeBouillieLTotal?: number | null; certiphytoNum?: string | null; zntDistanceM?: number | null; zntRespectee?: boolean | null },
  final: Nature,
): string | null {
  const vides = new Set<string>(champsRetires(avant, final))
  const retires = [
    vides.has("produit") && avant.produit,
    vides.has("numAMM") && avant.numAMM && `AMM ${avant.numAMM}`,
    vides.has("doseAppliquee") && avant.doseAppliquee != null && `dose de ${formatNombre(avant.doseAppliquee, 6)}${avant.uniteDose ? ` ${avant.uniteDose}` : ""}`,
    vides.has("surfaceTraiteeHa") && avant.surfaceTraiteeHa != null && `surface de ${formatNombre(avant.surfaceTraiteeHa, 4)} ha`,
    vides.has("dar") && avant.dar != null && `délai avant récolte de ${avant.dar} j`,
    vides.has("volumeBouillieLHa") && (avant.volumeBouillieLHa != null || avant.volumeBouillieLTotal != null) && "volume de bouillie",
    vides.has("certiphytoNum") && avant.certiphytoNum && `Certiphyto ${avant.certiphytoNum}`,
    vides.has("zntDistanceM") && (avant.zntDistanceM != null || avant.zntRespectee != null) && "zone non traitée",
  ].filter(Boolean)
  return retires.length ? retires.join(", ") : null
}
