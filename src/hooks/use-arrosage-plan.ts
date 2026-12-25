"use client"

import * as React from "react"
import { useChargement } from "@/hooks/use-chargement"
import type { ReglageArrosage } from "@/hooks/use-garden-layers"
import { bilanArrosage, type BilanArrosage, type ConseilPlan, type PlancheDuPlan } from "@/lib/jardin/arrosage-plan"

const PAGE_ABONNEMENT = "/parametres?section=abonnement"

type Lecture =
  | { conseil: ConseilPlan }
  /** Accès sans le conseil : pas une panne. Lien nul si l'abonnement n'y changerait rien. */
  | { refus: string; abonnementUrl: string | null }

/** État du calque « Arrosage », commun au plan 2D et à la vue 3D. */
export type EtatArrosage =
  | { etat: "inactif" }
  /** Le conseil ne vaut que pour aujourd'hui : rien n'est montré à une autre date. */
  | { etat: "autre-jour" }
  | { etat: "chargement" }
  | { etat: "refus"; message: string; abonnementUrl: string | null }
  | { etat: "erreur"; recharger: () => void }
  | { etat: "pret"; bilan: BilanArrosage }

/** Bouton enfoncé : le plan montre l'arrosage, ou l'utilisateur l'a demandé. */
export function arrosageEnfonce({ allume, choisi }: Pick<ReglageArrosage, "allume" | "choisi">, { etat }: EtatArrosage): boolean {
  return allume && (choisi || etat !== "inactif")
}

/** Même route et même lecture du refus que la page Irriguer. */
async function lireConseil(annee: string, signal: AbortSignal): Promise<Lecture> {
  const reponse = await fetch(`/api/cultures/irriguer?annee=${annee}`, { signal })
  const corps = await reponse.json().catch(() => null)
  if (reponse.status === 403) {
    const lien = corps?.abonnementUrl
    return {
      refus: typeof corps?.error === "string" ? corps.error : "Votre accès ne comprend pas le conseil d'arrosage.",
      abonnementUrl: corps?.code !== "FORMULE_INSUFFISANTE" ? null
        : typeof lien === "string" && /^\/(?!\/)/.test(lien) ? lien : PAGE_ABONNEMENT,
    }
  }
  if (!reponse.ok || !Array.isArray(corps?.data) || !Array.isArray(corps.tournee?.lignes)) {
    throw new Error(`Conseil d'arrosage illisible (${reponse.status})`)
  }
  return { conseil: corps }
}

/** Un calcul plus court ne s'annonce pas : la pastille clignoterait à chaque ouverture. */
export const ATTENTE_DITE_MS = 2000

const INACTIF: EtatArrosage = { etat: "inactif" }

/**
 * Manque d'eau des planches affichées. Rien n'est demandé tant que le réglage
 * est éteint ou que le plan n'a pas montré aujourd'hui. Un arrosage noté depuis
 * n'importe quel écran relit le conseil.
 *
 * Allumé d'office, le réglage se tait quand il n'aide pas : accès refusé, aucune
 * culture affichée, autre date sans résultat à effacer. Une fois demandé, il dit tout.
 */
export function useArrosagePlan({ reglage: { allume, choisi, clique }, jour, aujourdhui, planches }: {
  reglage: Pick<ReglageArrosage, "allume" | "choisi" | "clique">
  /** Jour affiché, AAAA-MM-JJ. */
  jour: string
  aujourdhui: boolean
  /** Planches à la date affichée, `null` tant qu'elles se chargent ; liste stable d'un rendu à l'autre. */
  planches: readonly PlancheDuPlan[] | null
}): EtatArrosage {
  const utile = choisi || !!planches?.some(p => p.cultures.length > 0)
  // Un détour par une autre date garde le conseil lu : ni nouvelle demande, ni clignotement au retour.
  const [jourLu, setJourLu] = React.useState<string | null>(null)
  const jourVoulu = !allume ? null : aujourdhui && utile ? jour : jourLu
  if (jourVoulu !== jourLu) setJourLu(jourVoulu)
  const cle = jourVoulu && `arrosage-plan:${jourVoulu}`
  const { donnees, erreur, recharger } = useChargement<Lecture>(cle, signal => lireConseil((jourVoulu ?? jour).slice(0, 4), signal))

  React.useEffect(() => {
    if (cle === null) return
    const relire = () => { void recharger() }
    window.addEventListener("gleba:irrigation-updated", relire)
    return () => window.removeEventListener("gleba:irrigation-updated", relire)
  }, [cle, recharger])

  const conseil = donnees && "conseil" in donnees ? donnees.conseil : null
  const bilan = React.useMemo(
    () => aujourdhui && conseil && planches ? bilanArrosage(conseil, planches, jour) : null, [aujourdhui, conseil, planches, jour])

  const calcule = !!bilan && !erreur
  const enCours = cle !== null && aujourdhui && !erreur && !bilan && !(donnees && "refus" in donnees)
  const [attenteLongue, setAttenteLongue] = React.useState(false)
  // Un résultat a été montré : son effacement à une autre date se dit.
  const [dejaMontre, setDejaMontre] = React.useState(false)
  React.useEffect(() => { if (calcule) setDejaMontre(true) }, [calcule])
  React.useEffect(() => {
    if (!enCours) return
    const minuteur = setTimeout(() => setAttenteLongue(true), ATTENTE_DITE_MS)
    return () => { clearTimeout(minuteur); setAttenteLongue(false) }
  }, [enCours])

  return React.useMemo((): EtatArrosage => {
    if (!allume) return INACTIF
    if (!aujourdhui) return choisi || dejaMontre ? { etat: "autre-jour" } : INACTIF
    if (!utile) return INACTIF
    if (erreur) return { etat: "erreur", recharger: () => { void recharger() } }
    if (bilan) return { etat: "pret", bilan }
    if (donnees && "refus" in donnees) {
      return choisi ? { etat: "refus", message: donnees.refus, abonnementUrl: donnees.abonnementUrl } : INACTIF
    }
    return clique || attenteLongue ? { etat: "chargement" } : INACTIF
  }, [allume, choisi, clique, aujourdhui, utile, dejaMontre, attenteLongue, erreur, bilan, donnees, recharger])
}
