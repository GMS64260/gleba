import { jourAffiche } from "@/lib/jour-civil"
import { confirmDialog } from "@/lib/global-dialog"

/**
 * « Fait », depuis la liste ou un calendrier. L'arbre retiré ou le lot clos
 * entre-temps, le travail ne se date plus d'aujourd'hui ; il a pourtant pu être
 * fait avant, et il quitte la liste avec l'arbre : on propose le dernier jour en
 * place au lieu de le perdre (fiche du 2027-01-02). Refusé, rien n'est noté.
 */
export async function cocherTravail(id: number, corps: { fait: boolean; date?: string }): Promise<Response> {
  const envoyer = (date: string | undefined) => fetch(`/api/arbres/operations/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fait: corps.fait, ...(date ? { date } : {}) }),
  })
  const res = await envoyer(corps.date)
  if (res.status !== 409 || !corps.fait) return res
  const refus = await res.clone().json().catch(() => null) as { error?: string; dernierJour?: string } | null
  if (!refus?.dernierJour) return res
  const jour = jourAffiche(refus.dernierJour)
  const accord = await confirmDialog(
    `${refus.error ?? ""} S’il a été fait avant, il peut être noté au ${jour}, dernier jour en place. Sa date se corrige ensuite dans Détails.`.trim(),
    { title: `Noter ce travail au ${jour} ?`, confirmLabel: `Noter au ${jour}`, variant: "default" },
  )
  return accord ? envoyer(refus.dernierJour) : res
}
