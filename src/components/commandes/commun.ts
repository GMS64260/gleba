/** Appels et dates partagés par les écrans des commandes (#14). */
export async function requeteCommandes<T>(url: string, method = "GET", corps?: unknown): Promise<T> {
  const r = await fetch(url, { method, ...(corps !== undefined && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps) }) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.error || "La demande n’a pas abouti. Réessayez dans un instant."), { code: j.code as string | undefined, versionActuelle: j.versionActuelle as number | undefined })
  return j.data as T
}

export const jourAvecOptions = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC", ...options })
/** « mardi 29 décembre » */
export const jourLong = (iso: string) => jourAvecOptions(iso, { weekday: "long", day: "numeric", month: "long" })
/** « 29 décembre » */
export const jourCourt = (iso: string) => jourAvecOptions(iso, { day: "numeric", month: "long" })
