/**
 * Côté navigateur : les gestes de l'accueil (cocher une ligne, noter une
 * récolte, terminer une culture) et leur inverse exact.
 */

import { messageErreurReponse } from "@/lib/api-erreur"
import { jourLocalISO } from "@/lib/jour-civil"
import { PAS_DE_CONNEXION } from "@/lib/reseau-fr"

import type { MutationLigne } from "./mutations"
import type { SaisieRecolte } from "./types"

export { PAS_DE_CONNEXION }

/** Message d'une lecture en échec : `fetch` lève un `TypeError` quand le réseau manque. */
export function messageLecture(e: unknown): string {
  return e instanceof Error && !(e instanceof TypeError) ? e.message : PAS_DE_CONNEXION
}

async function patch(url: string, corps: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(url, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(corps),
    })
    if (!res.ok) return { ok: false, error: await messageErreurReponse(res) }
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
    if (res.status >= 500) return { ok: false, incertain: true, ...(await verdictPeseeSansReponse(saisie.cultureId, jour, quantite)) }
    if (!res.ok) return { ok: false, error: await messageErreurReponse(res) }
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

/** Refus d'une pesée. `incertain` : la réponse n'est pas arrivée, on ne sait pas si elle est enregistrée ; `titre` remplace alors « Récolte non enregistrée ». */
export type RefusPesee = { ok: false; error: string; incertain?: true; titre?: string }

/**
 * Ce qu'on peut dire d'une pesée dont la réponse n'est pas arrivée : les lots de la culture ce jour-là sont
 * relus. La pesée y figure : « Récolte à vérifier », à corriger sur le lot, pas à ressaisir. Elle n'y figure
 * pas, ou la relecture échoue : « Confirmation en attente ». L'écran annonçait « Récolte non enregistrée »
 * et invitait à réessayer alors que le lot existait et que la culture était déjà marquée récoltée ; la
 * saisie corrigée était ensuite refusée sans dire où la corriger (fiche du 2026-12-31).
 */
export async function verdictPeseeSansReponse(cultureId: number, jour: string, quantite: number): Promise<{ titre: string; error: string }> {
  const nombre = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 3 })
  try {
    const res = await fetch(`/api/recoltes?cultureId=${cultureId}&dateFrom=${jour}&dateTo=${jour}&pageSize=50`)
    if (!res.ok) throw new Error("relecture refusée")
    const lots = ((await res.json())?.data ?? []) as Array<{ quantite?: number | null; unite?: string | null }>
    const pesees = lots.filter((l) => typeof l.quantite === "number").map((l) => `${nombre(l.quantite!)} ${l.unite || "kg"}`)
    if (lots.some((l) => l.quantite === quantite)) {
      return {
        titre: "Récolte à vérifier",
        error: `Cette pesée de ${nombre(quantite)} est déjà notée pour cette culture : sa réponse ne vous était pas parvenue. Ne la ressaisissez pas ; pour la corriger, modifiez le lot dans Récoltes.`,
      }
    }
    return {
      titre: "Confirmation en attente",
      error: pesees.length
        ? `La réponse n'est pas arrivée. Déjà noté ce jour-là pour cette culture : ${pesees.join(", ")}. Si votre pesée n'y est pas, réessayez avec la même quantité : elle ne sera pas comptée deux fois.`
        : "La réponse n'est pas arrivée, et aucune pesée n'apparaît encore pour cette culture ce jour-là. Réessayez avec la même quantité : elle ne sera pas comptée deux fois.",
    }
  } catch {
    return {
      titre: "Confirmation en attente",
      error: "La réponse n'est pas arrivée : la pesée est peut-être enregistrée. Vérifiez dans Récoltes avant de la ressaisir ; un nouvel essai avec la même quantité ne sera pas compté deux fois.",
    }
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
