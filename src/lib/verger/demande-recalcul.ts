import { jourAffiche } from "@/lib/jour-civil"
import { confirmDialog } from "@/lib/global-dialog"
import { formatMontantDevise } from "@/lib/format-utils"

export interface CoutPerdu { libelle: string; date: string; cout: number | null }
export type ResultatRecalcul = { titre: string; description?: string; refus?: boolean } | null

/**
 * Recalcul demandé depuis un écran. Des travaux saisis allaient disparaître :
 * le serveur n'a rien changé, on les nomme et la personne tranche.
 * `null` = elle a renoncé.
 */
export async function demanderRecalculCalendrier(arbreId: number): Promise<ResultatRecalcul> {
  const envoyer = (accepterPerteCouts: boolean) => fetch(`/api/arbres/${arbreId}/generer-calendrier`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(accepterPerteCouts ? { accepterPerteCouts } : {}),
  })
  let res = await envoyer(false)
  let corps = await res.json().catch(() => null)
  if (res.status === 409 && Array.isArray(corps?.coutsPerdus)) {
    const lignes = (corps.coutsPerdus as CoutPerdu[])
      .map((c) => `${c.libelle} du ${jourAffiche(c.date)}${c.cout ? ` : ${formatMontantDevise(c.cout, corps.devise === "XPF" ? "XPF" : "EUR")}` : ""}`)
    const accepte = await confirmDialog(
      `Ces travaux ne figurent plus dans le nouveau calendrier. Ce que vous y avez saisi ou décidé serait effacé :\n${lignes.join("\n")}`,
      { title: "Des travaux saisis seraient perdus", confirmLabel: "Recalculer et les effacer", variant: "warning" },
    )
    if (!accepte) return null
    res = await envoyer(true)
    corps = await res.json().catch(() => null)
  }
  if (!res.ok) return { titre: "Calendrier non disponible", description: corps?.error, refus: true }
  // Ticket cmvnopnsu — l'année dite est celle réellement régénérée (celle de la plantation si elle est à venir).
  const count = Number(corps?.count) || 0
  return {
    titre: `Calendrier recalculé pour ${corps.espece} (${corps.year})`,
    description: count === 0 ? "Aucune opération à prévoir." : count === 1 ? "1 opération à prévoir." : `${count} opérations à prévoir.`,
  }
}
