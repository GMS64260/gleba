import type { AjoutBatiment, Placement } from "@/lib/elevage/placement"
import type { BatimentDeLaCarte } from "@/lib/elevage/batiments"

/** Envoie une saisie de la carte. Échoue avec un message à montrer tel quel. */
async function envoyer<T>(url: string, corps: unknown): Promise<T> {
  let reponse: Response
  try {
    reponse = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) })
  } catch {
    throw new Error("Pas de connexion. Votre saisie est toujours là, réessayez.")
  }
  const recu = await reponse.json().catch(() => null)
  if (!reponse.ok) throw new Error(typeof recu?.error === "string" ? recu.error : "Rien n’a été enregistré. Réessayez.")
  return recu?.data
}

export const envoyerPlacement = (placement: Placement) => envoyer<{ lots: number; animaux: number }>("/api/elevage/placements", placement)
export const envoyerBatiment = (ajout: AjoutBatiment) => envoyer<BatimentDeLaCarte>("/api/elevage/batiments", ajout)
