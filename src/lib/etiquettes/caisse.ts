/**
 * Étiquettes de caisses d'un lot récolté : règles PURES, partagées par la
 * fenêtre de réglage, l'aperçu et le PDF (issue #18).
 */

import { cleLignee, type LigneDeLignee } from "@/lib/recolte/lignee"
import { genererNumeroLot } from "@/lib/recolte/lot"
import { libelleUniteQuantite, type UniteQuantite } from "@/lib/recolte/projection"
import { jourCivilStocke } from "@/lib/jour-civil"
import { lireNombreSaisi } from "@/lib/saisie/nombre"

/** Vingt pages de huit étiquettes. */
export const MAX_ETIQUETTES = 160

/** Au-delà, le nom ne tient plus sur l'étiquette. */
export const MAX_NOM_PRODUIT = 60

/** Ce que porte chaque étiquette du lot, hors quantité et prix, choisis à l'impression. */
export interface LotEtiquette {
  produit: string
  variete: string | null
  categorie: string | null
  numeroLot: string
  /** Jour civil AAAA-MM-JJ. */
  recolteLe: string
  unite: UniteQuantite
  producteur: string
  adresse: string
  origine: string
  bio: string | null
  /** Ce qui manque pour une étiquette complète, à dire avant d'imprimer. */
  remarques: string[]
  devise: "EUR" | "XPF"
  /** Prix déjà noté sur le lot, proposé à l'impression. */
  prix: number | null
}

/** Réglages choisis dans la fenêtre. Quantité ou prix `null` : laissé à écrire, ou absent. */
export interface ReglagesEtiquettes {
  /** Nom imprimé en grand : celui du lot, ou « Pommes à jus ». */
  produit: string
  nombre: number
  quantite: number | null
  /** Quantité de la dernière caisse, quand elle n'est pas pleine. */
  derniere: number | null
  prix: number | null
}

/**
 * Numéro du lot, le même sur toutes ses caisses. Il se déduit de la récolte
 * SAISIE : une vente partielle scinde le lot en deux lignes, et les caisses
 * déjà étiquetées doivent garder leur numéro.
 */
export function numeroLotRecolte(recolte: LigneDeLignee & {
  date: Date | string
  planche?: string | null
  espece: string
}): string {
  const jour = jourCivilStocke(recolte.date)
  return genererNumeroLot({
    // Midi local : le jour imprimé ne dépend pas du fuseau du serveur.
    date: jour ? new Date(`${jour}T12:00:00`) : recolte.date,
    parcelleNom: recolte.planche,
    espece: recolte.espece,
    numeroSequence: cleLignee(recolte),
  })
}

/**
 * Mention biologique, ou ce qui empêche de l'imprimer. Un produit végétal peut
 * se dire « en conversion » après douze mois (C2 et C3), jamais la première
 * année, et tout terme bio s'accompagne de l'organisme certificateur
 * (règlement (UE) 2018/848, articles 30 et 32).
 */
export function mentionBio(statut: string | null | undefined, organisme: string | null | undefined): { mention: string | null; remarque: string | null } {
  const texte = statut === "AB"
    ? "Issu de l'agriculture biologique"
    : statut === "C2" || statut === "C3"
      ? "Produit en conversion vers l'agriculture biologique"
      : null
  if (!texte) return { mention: null, remarque: null }
  const certificateur = organisme?.trim()
  if (!certificateur) {
    return { mention: null, remarque: "La mention bio n'est pas imprimée : indiquez votre organisme certificateur dans la fiche de votre exploitation." }
  }
  return { mention: `${texte} · ${certificateur}`, remarque: null }
}

/**
 * Remplir des caisses de `parCaisse` avec le lot : leur nombre, et ce que
 * contient la dernière quand elle n'est pas pleine. Compté au gramme.
 */
export function repartirEnCaisses(quantiteLot: number, parCaisse: number): { nombre: number; derniere: number | null } | null {
  const lot = Math.round(quantiteLot * 1000)
  const caisse = Math.round(parCaisse * 1000)
  if (!(lot > 0) || !(caisse > 0)) return null
  const nombre = Math.ceil(lot / caisse)
  const reste = lot - (nombre - 1) * caisse
  return { nombre, derniere: reste === caisse ? null : reste / 1000 }
}

/** « 5 kg », « 12 bottes » ; à remplir au stylo sans quantité. */
export function texteQuantite(quantite: number | null, unite: UniteQuantite): string {
  if (quantite === null) return `______ ${libelleUniteQuantite(unite, 2)}`
  const nombre = quantite.toLocaleString("fr-FR", { maximumFractionDigits: unite === "kg" ? 3 : 0 })
  return `${nombre} ${libelleUniteQuantite(unite, quantite)}`
}

/** Quantité écrite sur l'étiquette `rang` (0 pour la première). */
export function quantiteDeLaCaisse(reglages: ReglagesEtiquettes, rang: number): number | null {
  return reglages.derniere !== null && rang === reglages.nombre - 1 ? reglages.derniere : reglages.quantite
}

type Lecture = { ok: true; reglages: ReglagesEtiquettes } | { ok: false; champ: "produit" | "nombre" | "quantite" | "prix"; erreur: string }

/** Relit les réglages reçus en texte : mêmes refus à l'écran et sur le serveur. */
export function lireReglages(saisie: { produit: string; nombre: string; quantite: string; derniere?: string | null; prix: string }, unite: UniteQuantite): Lecture {
  const produit = saisie.produit.replace(/\s+/g, " ").trim()
  if (!produit || produit.length > MAX_NOM_PRODUIT) return { ok: false, champ: "produit", erreur: `Indiquez le nom du produit, en ${MAX_NOM_PRODUIT} caractères au plus.` }
  const nombre = lireNombreSaisi(saisie.nombre)
  if (!nombre || !Number.isInteger(nombre) || nombre < 1 || nombre > MAX_ETIQUETTES) {
    return { ok: false, champ: "nombre", erreur: `Demandez entre 1 et ${MAX_ETIQUETTES} étiquettes.` }
  }
  const quantites = [saisie.quantite, saisie.derniere ?? ""].map((texte) => (texte.trim() === "" ? null : lireNombreSaisi(texte)))
  for (const q of quantites) {
    if (q === null) continue
    if (!Number.isFinite(q) || q <= 0 || q > 100_000) return { ok: false, champ: "quantite", erreur: "Indiquez une quantité supérieure à 0, ou laissez vide pour l'écrire à la main." }
    if (unite !== "kg" && !Number.isInteger(q)) return { ok: false, champ: "quantite", erreur: `Indiquez un nombre entier de ${libelleUniteQuantite(unite, 2)}.` }
  }
  const prix = saisie.prix.trim() === "" ? null : lireNombreSaisi(saisie.prix)
  if (prix !== null && (!Number.isFinite(prix) || prix <= 0 || prix > 1_000_000)) {
    return { ok: false, champ: "prix", erreur: "Indiquez un prix supérieur à 0, ou laissez vide pour ne pas l'afficher." }
  }
  return { ok: true, reglages: { produit, nombre, quantite: quantites[0], derniere: quantites[0] === null ? null : quantites[1], prix } }
}
