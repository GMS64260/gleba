/**
 * Côté navigateur : les gestes de l'accueil (cocher une ligne, noter une
 * récolte, terminer une culture) et leur inverse exact.
 */

import { messageErreurReponse } from "@/lib/api-erreur"
import { jourLocalISO } from "@/lib/jour-civil"
import { CODE_ENVOI_ANNULE, DEJA_ENREGISTRE, ENTETE_CREATION_EN_COURS } from "@/lib/creation-cliente"
import { PAS_DE_CONNEXION } from "@/lib/reseau-fr"
import { lireUniteQuantite, type UniteQuantite } from "@/lib/recolte/projection"

import type { MutationLigne } from "./mutations"
import type { SaisieRecolte } from "./types"

export { PAS_DE_CONNEXION }

/** Message d'une lecture en échec : `fetch` lève un `TypeError` quand le réseau manque. */
export function messageLecture(e: unknown): string {
  return e instanceof Error && !(e instanceof TypeError) ? e.message : PAS_DE_CONNEXION
}

/**
 * Version rendue par le dernier geste sur chaque adresse. Une ligne composée avant ce geste porte l'ancienne :
 * semis puis plantation de la même culture, cochés à la suite, la seconde serait refusée comme « modifiée
 * ailleurs » alors que c'est le geste de la même personne. Une version n'avance jamais à reculons.
 */
const versionsRendues = new Map<string, number>()

/** Gestes en cours par adresse : le suivant attend la version que le précédent rendra. */
const ATTENTE_MAX_MS = 8_000
const files = new Map<string, Promise<unknown>>()

function patch(url: string, corps: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  // Au plus quelques secondes d'attente : une requête restée sans réponse ne retient pas les gestes suivants.
  const suite = Promise.race([files.get(url) ?? Promise.resolve(), new Promise((fin) => setTimeout(fin, ATTENTE_MAX_MS))]).then(() => envoyer(url, corps))
  const gardee = suite.catch(() => undefined)
  files.set(url, gardee)
  void gardee.then(() => { if (files.get(url) === gardee) files.delete(url) })
  return suite
}

async function envoyer(url: string, corps: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  try {
    const connue = versionsRendues.get(url)
    const envoi = typeof corps.versionLue === "number" && connue !== undefined ? { ...corps, versionLue: Math.max(corps.versionLue, connue) } : corps
    const res = await fetch(url, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(envoi),
    })
    if (!res.ok) {
      // La ligne porte la version lue à la composition de l'accueil : refusée, elle le restera tant que la
      // page n'est pas relue. Le message le dit, plutôt que de laisser recommencer en vain.
      const refus = typeof res.clone === "function" ? await res.clone().json().catch(() => null) : null
      const error = await messageErreurReponse(res)
      return { ok: false, error: refus?.code === "MODIFIE_AILLEURS" ? `${error} Rechargez la page pour voir la culture à jour avant de la cocher.` : error }
    }
    const rendu = typeof res.json === "function" ? await res.json().catch(() => null) : null
    if (typeof rendu?.version === "number") versionsRendues.set(url, Math.max(rendu.version, connue ?? 0))
    return { ok: true }
  } catch {
    return { ok: false, error: PAS_DE_CONNEXION }
  }
}

/** Marque la ligne faite. */
export function executerMutation(m: MutationLigne) {
  return patch(m.url, m.corps)
}

/** Rejoue l'inverse exact (bouton « Annuler » du toast). */
export function annulerMutation(m: MutationLigne) {
  return patch(m.url, m.inverse)
}

/**
 * Note une récolte depuis l'accueil ou le calendrier : création dans le registre
 * (l'unité est figée côté serveur) puis culture marquée récoltée, comme la page
 * Tâches. `reponse` est celle du serveur : unité figée, délai avant récolte.
 * Le succès est vérifié avant de marquer « fait » (pas de faux succès).
 * `jour` : « AAAA-MM-JJ » à la ferme. L'instant du clic, un soir aux Antilles,
 * tombait le lendemain à Paris, donc hors du délai avant récolte.
 * Une fois la récolte créée, la réponse est toujours un succès : la dire
 * refusée faisait ressaisir la même quantité. Le serveur marque déjà la
 * culture à la création : si le second appel échoue, `avertissement` dit
 * seulement de ne pas ressaisir.
 */
export async function noterRecolte(
  saisie: Pick<SaisieRecolte, "cultureId" | "especeId"> & { unite?: string },
  quantite: number,
  jour: string = jourLocalISO(new Date()),
): Promise<{ ok: true; recolteId: number | null; reponse: unknown; avertissement?: string } | RefusPesee> {
  try {
    const res = await fetch("/api/recoltes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cultureId: saisie.cultureId, especeId: saisie.especeId, date: jour, quantite, ...(saisie.unite ? { uniteAttendue: saisie.unite } : {}) }),
    })
    // Une erreur du serveur ou d'une passerelle peut suivre l'écriture : ce n'est pas un refus établi.
    if (res.status >= 500) return { ok: false, incertain: true, ...(await verdictPeseeSansReponse(saisie.cultureId, jour, quantite, "erreur")) }
    const sansVerdict = await refusPeseeSansVerdict(res)
    if (sansVerdict) return { ok: false, ...sansVerdict }
    if (!res.ok) {
      // L'unité de la ferme a changé depuis l'affichage : la saisie reste, elle se relit dans la nouvelle unité.
      const unite = lireUniteQuantite((await res.clone().json().catch(() => null))?.unite)
      return { ok: false, error: await messageErreurReponse(res), ...(unite ? { unite } : {}) }
    }
    const json = await res.json().catch(() => null)
    const recolteId: number | null = json?.data?.id ?? json?.id ?? null
    const marque = await patch(`/api/cultures/${saisie.cultureId}`, { recolteFaite: true })
    if (!marque.ok) {
      return { ok: true, recolteId, reponse: json, avertissement: "La quantité est bien enregistrée. Ne la saisissez pas une seconde fois." }
    }
    return { ok: true, recolteId, reponse: json }
  } catch {
    return { ok: false, incertain: true, ...(await verdictPeseeSansReponse(saisie.cultureId, jour, quantite)) }
  }
}

/**
 * Refus d'une pesée. `incertain` : on ne sait pas si elle est enregistrée ; `titre` remplace « Récolte non enregistrée » ;
 * `unite` : la culture se compte maintenant dans cette unité, que la fenêtre affiche avant un nouvel envoi.
 */
export type RefusPesee = { ok: false; error: string; incertain?: true; titre?: string; unite?: UniteQuantite }

/**
 * Refus qui n'en sont pas : le serveur dit le premier envoi encore en cours ou interrompu (on ne sait pas
 * s'il est enregistré), ou déjà enregistré alors que celui-ci dit autre chose. Les titrer « Récolte non
 * enregistrée » faisait ressaisir une pesée qui existait (contre-relecture du 2027-01-01).
 */
export async function refusPeseeSansVerdict(res: Response): Promise<{ titre: string; error: string; incertain?: true } | null> {
  if (res.status !== 409) return null
  const corps = await res.clone().json().catch(() => null)
  const message = typeof corps?.error === "string" ? corps.error : ""
  if (res.headers.has(ENTETE_CREATION_EN_COURS)) {
    return { titre: "Récolte à vérifier", incertain: true, error: message || "Votre envoi précédent n'a pas encore abouti. Vérifiez dans Récoltes avant de recommencer." }
  }
  if (corps?.code === DEJA_ENREGISTRE) {
    return { titre: "Première pesée déjà enregistrée", error: `${message} Pour corriger son poids, modifiez le lot dans Récoltes.`.trim() }
  }
  // Retirée au bureau entre-temps : l'écran prend une clé neuve, un nouvel appui la note.
  if (corps?.code === CODE_ENVOI_ANNULE) return { titre: "Première pesée retirée depuis", error: message }
  return null
}

/**
 * Ce qu'on peut dire d'une pesée dont on ne connaît pas l'issue : les lots de la culture ce jour-là sont
 * relus. L'écran annonçait « Récolte non enregistrée » et invitait à réessayer alors que le lot existait et
 * que la culture était déjà marquée récoltée ; la saisie corrigée était ensuite refusée sans dire où la
 * corriger (fiche du 2026-12-31).
 *
 * Une pesée du même poids ce jour-là ne prouve pas que c'est celle-ci (deux cagettes de 12 kg) : le message
 * le dit sans l'affirmer. Après une coupure (`coupure`), renvoyer la même quantité sans recharger la page
 * fait reconnaître au serveur un envoi déjà reçu : la clé de l'envoi est gardée par la page, pas au-delà.
 * Après une erreur du serveur, rien ne le garantit : seule la vérification est conseillée.
 */
export async function verdictPeseeSansReponse(cultureId: number, jour: string, quantite: number, apres: "coupure" | "erreur" = "coupure"): Promise<{ titre: string; error: string }> {
  const nombre = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 3 })
  const debut = apres === "coupure" ? "La réponse n'est pas arrivée" : "Le serveur a signalé une erreur après votre envoi"
  const reprise = apres === "coupure"
    ? "Dans le doute, renvoyez la même quantité sans recharger la page : si elle était arrivée, elle sera reconnue et rien ne sera ajouté sans vous le demander."
    : "Vérifiez dans Récoltes avant de la ressaisir."
  try {
    const res = await fetch(`/api/recoltes?cultureId=${cultureId}&dateFrom=${jour}&dateTo=${jour}&pageSize=50`)
    if (!res.ok) throw new Error("relecture refusée")
    const lots = ((await res.json())?.data ?? []) as Array<{ quantite?: number | null; unite?: string | null }>
    const pesees = lots.filter((l) => typeof l.quantite === "number").map((l) => `${nombre(l.quantite!)} ${l.unite || "kg"}`)
    const meme = lots.find((l) => l.quantite === quantite)
    if (meme) {
      return {
        titre: "Récolte à vérifier",
        error: `${debut}. Une pesée de ${nombre(quantite)} ${meme.unite || "kg"} figure déjà ce jour-là pour cette culture : si c'est celle que vous venez de noter, ne la ressaisissez pas, et pour la corriger modifiez le lot dans Récoltes. ${reprise}`,
      }
    }
    return {
      titre: "Confirmation en attente",
      error: `${debut}. ${pesees.length ? `Déjà noté ce jour-là pour cette culture : ${pesees.join(", ")}` : "Aucune pesée n'apparaît encore pour cette culture ce jour-là"}. ${reprise}`,
    }
  } catch {
    return { titre: "Confirmation en attente", error: `${debut} : la pesée est peut-être enregistrée. ${apres === "coupure" ? `Vérifiez dans Récoltes. ${reprise}` : reprise}` }
  }
}

/** Inverse exact : la récolte créée est supprimée, la culture redevient à récolter. */
export async function annulerRecolte(saisie: SaisieRecolte, recolteId: number | null): Promise<{ ok: boolean; error?: string }> {
  try {
    if (recolteId !== null) {
      const res = await fetch(`/api/recoltes/${recolteId}`, { method: "DELETE" })
      if (!res.ok) return { ok: false, error: await messageErreurReponse(res) }
    }
    return patch(`/api/cultures/${saisie.cultureId}`, { recolteFaite: false })
  } catch {
    return { ok: false, error: PAS_DE_CONNEXION }
  }
}

/**
 * Rien à récolter (perte, abandon) : la culture est terminée (`terminee = 'x'`,
 * la convention du registre) et quitte la liste du jour ; l'inverse la
 * remet à récolter. Une sortie de stock, elle, ne dit rien de la culture.
 */
export function terminerCulture(cultureId: number) {
  return patch(`/api/cultures/${cultureId}`, { terminee: "x" })
}

export function rouvrirCulture(cultureId: number) {
  return patch(`/api/cultures/${cultureId}`, { terminee: null })
}
