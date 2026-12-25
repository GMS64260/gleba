/**
 * Sérialise des données structurées pour une balise
 * `<script type="application/ld+json">`.
 *
 * `JSON.stringify` laisse passer `</script>` : un texte saisi par un membre ou
 * un producteur (nom d'espèce partagée, description de boutique) fermerait la
 * balise et injecterait du HTML. `<`, `>` et `&` sont donc écrits en séquences
 * d'échappement, que JSON relit à l'identique.
 */
export function jsonLdSur(donnees: unknown): string {
  return JSON.stringify(donnees)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
}
