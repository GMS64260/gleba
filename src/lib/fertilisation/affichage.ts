/**
 * Ce qu'un écran écrit d'un apport : poids des éléments, teneurs du catalogue,
 * et la phrase qui dit, pendant la saisie, ce que l'apport représente ou ce qui
 * manque pour le compter.
 */
import { formatNombre } from "@/lib/format-utils"
import { libelleUniteIntrant } from "@/lib/interventions/types"
import { ELEMENTS, LIBELLES_ELEMENTS, elementsKg, masseKg, type ElementsKg, type Teneurs } from "./quantites"

/** Décimales d'un poids en kilos : deux, et trois sous 100 g (24 g ne s'écrivent pas « 0,02 kg »). */
export function decimalesKg(kg: number): number {
  return kg !== 0 && Math.abs(kg) < 0.1 ? 3 : 2
}

/** « 0,3 kg », « 0,024 kg », « 12,5 kg ». */
export function formatKg(kg: number): string {
  return `${formatNombre(kg, decimalesKg(kg))} kg`
}

/** Dose au mètre carré : « 12 g/m² », « 2,4 g/m² ». */
export function formatGParM2(g: number): string {
  return `${formatNombre(g, g < 10 ? 1 : 0)} g/m²`
}

/** « N 0,3 kg · P₂O₅ 0,16 kg · K₂O 0,24 kg » ; un élément dont la teneur manque s'écrit « non compté ». */
export function texteElements(elements: ElementsKg): string {
  return ELEMENTS.map((e) => {
    const kg = elements[e]
    return kg === null ? `${LIBELLES_ELEMENTS[e]} non compté` : `${LIBELLES_ELEMENTS[e]} ${formatKg(kg)}`
  }).join(" · ")
}

const teneur = (v: number | null): string => (v === null ? "?" : formatNombre(v, 2))

/** Teneurs comme sur un sac, N – P₂O₅ – K₂O en % : « 1,5-0,8-1,2 » ; « ? » pour une teneur non renseignée. */
export function texteTeneurs(t: Teneurs): string {
  return [t.n, t.p, t.k].map(teneur).join("-")
}

export interface ApercuApport {
  /** `calcule` : les kilos sont connus ; les autres états disent ce qui manque. */
  etat: "vide" | "hors_catalogue" | "a_completer" | "calcule"
  texte: string
}

/** La phrase affichée sous la saisie d'une fertilisation. */
export function apercuApport(saisie: {
  fertilisant: (Teneurs & { densite: number | null }) | null
  nomLibre: string
  quantite: number | null
  unite: string
}): ApercuApport {
  const { fertilisant } = saisie
  if (!fertilisant) {
    return saisie.nomLibre.trim()
      ? { etat: "hors_catalogue", texte: "Produit hors catalogue : l’apport est noté, sans compter son azote, son phosphore ni sa potasse." }
      : { etat: "vide", texte: "Choisissez le fertilisant épandu : Gleba compte l’azote, le phosphore et la potasse apportés." }
  }
  const masse = masseKg({ quantite: saisie.quantite, unite: saisie.unite, densite: fertilisant.densite })
  if (masse.raison === "sans_quantite") {
    return { etat: "a_completer", texte: `Teneurs N-P₂O₅-K₂O : ${texteTeneurs(fertilisant)} %. Notez la quantité pour voir ce que l’apport représente.` }
  }
  if (masse.raison === "unite") {
    return { etat: "a_completer", texte: `« ${libelleUniteIntrant(saisie.unite)} » ne se convertit pas en kilos : notez la quantité en kg, g ou T pour compter l’apport.` }
  }
  if (masse.raison === "densite") {
    return { etat: "a_completer", texte: "La densité de ce produit n’est pas connue : notez la quantité en kg, g ou T pour compter l’apport." }
  }
  return { etat: "calcule", texte: `Cet apport : ${texteElements(elementsKg(masse.kg, fertilisant))}.` }
}
