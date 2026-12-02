/**
 * Police du plan embarquée dans l'export PNG (D357).
 *
 * Le PNG est tiré d'une image SVG, qui ne voit ni les feuilles de style ni
 * les polices de la page. Ses textes prenaient donc la police par défaut du
 * navigateur, 15 % plus large que Geist en capitales (mesuré dans Chromium) :
 * le cadre, calculé pour l'écran, rognait encore les noms longs.
 */

const sansGuillemets = (famille: string) => famille.trim().replace(/^["']|["']$/g, "")

/** Corps d'une réponse en data URL, sans FileReader (absent côté serveur et sous jsdom). */
async function enDataUrl(reponse: Response): Promise<string> {
  const type = reponse.headers.get("content-type")?.split(";")[0]?.trim() || "font/woff"
  const octets = new Uint8Array(await reponse.arrayBuffer())
  let binaire = ""
  for (let i = 0; i < octets.length; i += 0x8000) {
    binaire += String.fromCharCode(...octets.subarray(i, i + 0x8000))
  }
  return `data:${type};base64,${btoa(binaire)}`
}

/**
 * Recopie dans `clone` les polices de la première famille de `source`, en
 * data URL, et lui donne la même pile de familles. Rend `false` si la police
 * n'a pu être lue : l'export se fait alors comme avant, police du navigateur.
 */
export async function embarquerPolicePlan(source: SVGSVGElement, clone: SVGSVGElement): Promise<boolean> {
  const familles = getComputedStyle(source).fontFamily
  const famille = sansGuillemets(familles.split(",")[0] ?? "")
  if (!famille) return false
  const regles: string[] = []
  for (const feuille of Array.from(document.styleSheets)) {
    let liste: CSSRuleList
    try {
      liste = feuille.cssRules
    } catch {
      continue // feuille d'une autre origine, illisible
    }
    for (const regle of Array.from(liste)) {
      if (!regle.cssText.trimStart().startsWith("@font-face")) continue
      const style = (regle as CSSFontFaceRule).style
      if (sansGuillemets(style.getPropertyValue("font-family")) !== famille) continue
      const adresse = /url\(\s*(["']?)([^"')]+)\1\s*\)/.exec(style.getPropertyValue("src"))?.[2]
      if (!adresse) continue
      const reponse = await fetch(new URL(adresse, feuille.href ?? window.location.href))
      if (!reponse.ok) continue
      const poids = style.getPropertyValue("font-weight") || "normal"
      const italique = style.getPropertyValue("font-style") || "normal"
      regles.push(`@font-face{font-family:"${famille}";src:url("${await enDataUrl(reponse)}");font-weight:${poids};font-style:${italique}}`)
    }
  }
  if (regles.length === 0) return false
  const feuilleSvg = document.createElementNS("http://www.w3.org/2000/svg", "style")
  feuilleSvg.textContent = regles.join("\n")
  clone.insertBefore(feuilleSvg, clone.firstChild)
  clone.style.fontFamily = familles
  return true
}
