/**
 * Noter l'arrosage d'une planche depuis un écran (calendrier potager, page
 * Tâches) : même route que le conseiller d'irrigation et la page Irriguer,
 * donc même trace (`enregistrerArrosageCultures` : dernier arrosage, ligne
 * d'intervention). Module client, sans dépendance serveur.
 */

/**
 * Ce qu'il faut pour annuler exactement un arrosage noté : sans quantité, la
 * trace et les dates d'avant ; avec, l'intervention créée.
 */
export type AnnulationArrosage =
  | { dateEffective: string; avant: Record<number, string | null>; tracesCompletees?: Array<{ id: number; avant: string | null; apres: string }> }
  | { interventionId: number; versionLue?: number }

/** `perimee` : aucune de ces cultures n'est plus en place, la liste affichée est à relire. */
type Resultat<T> = ({ ok: true } & T) | { ok: false; erreur: string; perimee?: boolean }

function signalerMiseAJour(source: string) {
  // Les autres vues d'arrosage (conseiller, accueil) se rechargent.
  window.dispatchEvent(new CustomEvent("gleba:irrigation-updated", { detail: { source } }))
}

async function envoyer(corps: Record<string, unknown>, erreurParDefaut: string, methode: "PATCH" | "POST" = "PATCH", porteeArrosage?: string) {
  // Coupure réseau : « Failed to fetch » du navigateur, en anglais, devient
  // un message lisible.
  const res = await fetch("/api/cultures/irriguer", {
    method: methode,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corps),
    // Lue et retirée par `creation-cliente` : la clé de cet envoi survit à un rechargement.
    ...(porteeArrosage ? { porteeArrosage } : {}),
  } as RequestInit).catch((cause) => {
    // « Confirmation de l'arrosage incomplète » (réponse reçue sans son corps) : la consigne de renvoyer les mêmes valeurs se lit telle quelle.
    throw new Error(cause instanceof Error && cause.message.startsWith('Confirmation ') ? cause.message : `${erreurParDefaut} : pas de connexion au serveur.`)
  })
  const reponse = await res.json().catch(() => null)
  if (!res.ok) throw Object.assign(new Error(reponse?.error || erreurParDefaut), { perimee: reponse?.code === "CULTURE_PLUS_EN_PLACE", corrige: reponse?.code === "ARROSAGE_CORRIGE" })
  return reponse
}

/**
 * `litres` : quantité versée sur la planche, si connue (ticket QA cmv3japsf) ;
 * sans elle, l'arrosage compte comme un plein.
 */
export async function noterArrosage(
  cultureIds: number[],
  notes?: string | null,
  litres?: number | null,
  source = "noter-arrosage",
  /** Portée opaque servie avec la culture (`porteeArrosage`) : sans elle, la reprise ne vaut que dans la page ouverte. */
  porteeArrosage?: string,
): Promise<Resultat<{ annulation: AnnulationArrosage }>> {
  try {
    const r = await envoyer(
      { cultureIds, marquerArrosage: true, notes: notes?.trim() || null, ...(litres ? { litres } : {}) },
      "Impossible de noter l'arrosage",
      // Avec ses litres, une intervention est créée : seul un POST porte la clé
      // qui empêche un second essai de compter deux fois les mêmes litres.
      litres ? "POST" : "PATCH",
      litres ? porteeArrosage : undefined,
    )
    signalerMiseAJour(source)
    // La version de l'intervention créée : l'annulation ne retire que ce geste-là, pas sa correction ultérieure.
    if (litres) return { ok: true, annulation: { interventionId: r.interventionId, ...(Number.isInteger(r.version) ? { versionLue: r.version } : {}) } }
    return { ok: true, annulation: { dateEffective: r.dateEffective, avant: r.derniereIrrigationAvant ?? {}, tracesCompletees: r.tracesCompletees ?? [] } }
  } catch (e) {
    const perimee = (e as { perimee?: boolean } | null)?.perimee === true
    // Les listes affichées proposent encore cette culture : elles se relisent.
    if (perimee) signalerMiseAJour("culture-retiree")
    return { ok: false, erreur: e instanceof Error ? e.message : "Impossible de noter l'arrosage", ...(perimee ? { perimee } : {}) }
  }
}

/** Inverse exact de `noterArrosage` (bouton « Annuler » du toast). */
export async function annulerArrosage(annulation: AnnulationArrosage): Promise<Resultat<object>> {
  try {
    await envoyer({ annulerArrosage: true, ...annulation }, "Impossible d'annuler l'arrosage")
    signalerMiseAJour("annuler-arrosage")
    return { ok: true }
  } catch (e) {
    // Corrigé ailleurs depuis : il reste, et les listes affichées se relisent pour montrer ce qu'il porte.
    if ((e as { corrige?: boolean } | null)?.corrige === true) signalerMiseAJour("arrosage-corrige")
    return { ok: false, erreur: e instanceof Error ? e.message : "Impossible d'annuler l'arrosage" }
  }
}

/**
 * Coche « à irriguer » sur les cultures d'une planche que le conseil ne calcule pas.
 * Le plan renvoyait à la page Irriguer pour le faire, qui ne montre que les cultures
 * déjà calculées (QA cmy7rpqph, 2026-12-28). `demarree` : semée ou plantée, donc calculée.
 */
export async function suivreArrosage(cultureIds: number[], source = "suivre-arrosage"): Promise<Resultat<{ demarree: boolean }>> {
  try {
    let demarree = false
    for (const cultureId of cultureIds) {
      const { data } = await envoyer({ cultureId, aIrriguer: true }, "Impossible de suivre l'arrosage")
      demarree ||= !!(data?.semisFait || data?.plantationFaite)
    }
    return { ok: true, demarree }
  } catch (e) {
    return { ok: false, erreur: e instanceof Error ? e.message : "Impossible de suivre l'arrosage" }
  } finally {
    // Même après un refus en chemin : les premières cultures sont suivies.
    signalerMiseAJour(source)
  }
}
