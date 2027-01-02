/**
 * Mise en culture du champignon affiché dans la galerie. Un producteur de pleurotes sur ballots
 * ne trouvait ni l'espèce ni où noter ses ballots, et sa culture n'occupe aucune planche
 * (demande du 2027-01-02). La culture créée est une culture comme les autres : ses récoltes,
 * son stock et ses ventes passent par les écrans du maraîchage.
 */
import type { CreateCultureInput, CreateEspeceInput } from "@/lib/validations"
import { etapeDejaRealisable } from "@/lib/cultures/deja-fait"
import { chercher, type Collection, type Forme } from "./catalogue"

export type EspeceConnue = { id: string; nom?: string | null; type?: string | null; userId?: string | null }

/** Ce que l'on compte, selon le support affiché : le mot des producteurs quand il diffère de celui du modèle. */
const UNITES: Record<string, string> = {
  sac: "sacs ou ballots", bloc: "blocs", paille: "bottes de paille", buche: "bûches",
  caissette: "caissettes", flacon: "flacons", planche: "plates-bandes",
}
export const uniteDe = (support: string): string => UNITES[support] ?? "supports"

/**
 * Espèce à employer pour cette forme, sous son nom ou un nom courant : « Pleurote » vaut pour le
 * pleurote gris. La sienne d'abord, même rangée en légumes : elle se reclasse. Celle du catalogue ou
 * d'un autre membre ne se reclasse pas : elle ne sert que si elle est déjà un champignon.
 */
export function especeDe(collection: Collection, forme: Forme, especes: EspeceConnue[], proprietaire: string | null): EspeceConnue | undefined {
  const rang = (e: EspeceConnue) => (e.userId && e.userId === proprietaire ? 0 : e.userId ? 2 : 1)
  return especes
    .filter(e => (rang(e) === 0 || e.type === "champignon") && chercher(collection, e.nom ?? e.id)?.espece === forme.espece)
    .sort((a, b) => rang(a) - rang(b) || Number(b.type === "champignon") - Number(a.type === "champignon"))[0]
}

/** Corps de la création d'espèce : `id` porte le nom, comme pour les autres écrans. */
export const especeACreer = (forme: Forme): CreateEspeceInput =>
  ({ id: forme.nom, type: "champignon", nomLatin: forme.taxon, vivace: false, aPlanifier: true })

export type Saisie = { nombre: number; ensemencement: string; fait: boolean; recolte: string; mycelium: string }

/** Premier motif de refus, dit avant l'envoi ; `null` quand la saisie tient. */
export function refusDe({ nombre, ensemencement, fait, recolte }: Saisie, support: string): string | null {
  if (!Number.isInteger(nombre) || nombre < 1) return `Indiquez le nombre de ${uniteDe(support)}, en entier.`
  if (!ensemencement) return "Indiquez la date d’ensemencement."
  if (fait && !etapeDejaRealisable(ensemencement)) return "Un ensemencement déjà fait ne peut pas être daté dans le futur."
  if (recolte && recolte < ensemencement) return "La première récolte ne peut pas précéder l’ensemencement."
  return null
}

/** Corps de la création : l'ensemencement tient lieu de semis, les supports de quantité. Des sacs s'humidifient en salle : rien à arroser au jardin. */
export function cultureDe(especeId: string, nomSupport: string, saisie: Saisie): CreateCultureInput {
  const mycelium = saisie.mycelium.trim()
  return {
    especeId, varieteId: null, itpId: null, plancheId: null,
    annee: Number(saisie.ensemencement.slice(0, 4)),
    dateSemis: saisie.ensemencement, datePlantation: null, dateRecolte: saisie.recolte || null,
    semisFait: saisie.fait, plantationFaite: false, recolteFaite: false, terminee: null,
    quantite: saisie.nombre, aIrriguer: false,
    notes: `Support : ${nomSupport.toLowerCase()}.${mycelium ? ` Mycélium : ${mycelium}.` : ""}`,
  }
}
