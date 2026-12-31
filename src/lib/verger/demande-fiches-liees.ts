import { confirmDialog } from "@/lib/global-dialog"
import { jourAffiche } from "@/lib/jour-civil"

export type ChoixFichesLiees = "suivre" | "garder"

/**
 * Déplace la date de plantation d'une campagne. Si des arbres ou des lots
 * plantés avec elle portent encore l'ancienne date, le serveur n'a rien écrit :
 * la personne dit s'ils suivent la nouvelle date ou gardent la leur. Les fiches
 * sont nommées ; un arbre rattaché à la main, daté d'un autre jour, n'en fait
 * pas partie. `null` = elle a renoncé, rien n'est enregistré.
 */
export async function envoyerAvecFichesLiees(envoyer: (fichesLiees?: ChoixFichesLiees) => Promise<Response>): Promise<Response | null> {
  const res = await envoyer()
  if (res.status !== 409) return res
  const corps = await res.clone().json().catch(() => null)
  if (corps?.code !== "FICHES_LIEES") return res
  const nombre = Number(corps.fichesLiees) || 0
  const jours: string[] = Array.isArray(corps.datesFichesLiees) ? corps.datesFichesLiees : []
  const dates = jours.length === 0 ? "" : jours.length === 1 ? ` (${jourAffiche(jours[0])})` : ` (du ${jourAffiche(jours[0])} au ${jourAffiche(jours[jours.length - 1])})`
  const noms: string[] = Array.isArray(corps.nomsFichesLiees) ? corps.nomsFichesLiees.filter((n: unknown) => typeof n === "string") : []
  const nommees = noms.length === 0 ? "" : ` : ${noms.map((n) => `« ${n} »`).join(", ")}${nombre > noms.length ? ` et ${nombre - noms.length} autre${nombre - noms.length > 1 ? "s" : ""}` : ""}`
  // La récolte d'une de ces fiches avant la nouvelle date, et ce que la campagne emporte avec elle.
  const recolte = corps.recolteAvant && typeof corps.recolteAvant.nom === "string" && typeof corps.recolteAvant.date === "string"
    ? `« ${corps.recolteAvant.nom} » a déjà une récolte du ${jourAffiche(corps.recolteAvant.date)}, avant la nouvelle date` : null
  const fiches = nombre > 1 ? `${nombre} fiches de cette campagne portent` : "Une fiche de cette campagne porte"
  if (await confirmDialog(
    `${fiches} une autre date de plantation${dates}${nommees}. ${recolte ? `Attention : ${recolte}, redater cette fiche sera refusé. ` : ""}${nombre > 1 ? "Leur" : "Lui"} donner aussi la nouvelle date ?`,
    { title: "Redater aussi les fiches ?", confirmLabel: nombre > 1 ? "Redater les fiches" : "Redater la fiche", cancelLabel: "Non", variant: "warning" },
  )) return envoyer("suivre")
  const garder = await confirmDialog(
    `Enregistrer la nouvelle date de plantation en laissant ${nombre > 1 ? "ces fiches à leur date" : "cette fiche à sa date"}${dates} ? La campagne et sa dépense prendront la nouvelle date${recolte ? ` ; ${recolte}` : ""}.`,
    { title: "Garder les dates des fiches ?", confirmLabel: nombre > 1 ? "Garder leurs dates" : "Garder sa date", cancelLabel: "Ne rien changer", variant: "warning" },
  )
  return garder ? envoyer("garder") : null
}
