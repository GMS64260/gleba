import { confirmDialog } from "@/lib/global-dialog"

/**
 * Enregistre une récolte corrigée. Si des produits transformés doivent changer
 * de statut bio avec elle, le serveur n'a rien écrit : on les nomme, la
 * personne tranche. `null` = elle a renoncé.
 */
export async function envoyerAvecReclassement(envoyer: (reclasserTransformes: boolean) => Promise<Response>): Promise<Response | null> {
  const res = await envoyer(false)
  if (res.status !== 409) return res
  const corps = await res.clone().json().catch(() => null)
  if (corps?.code !== "TRANSFORMES_A_RECLASSER") return res
  const accepte = await confirmDialog(
    `Ces fruits ont servi à des produits transformés. Leur statut bio changera aussi :\n${(corps.produits as { description: string }[]).map((p) => p.description).join("\n")}`,
    { title: "Corriger aussi les produits transformés ?", confirmLabel: "Tout corriger", variant: "warning" },
  )
  return accepte ? envoyer(true) : null
}
