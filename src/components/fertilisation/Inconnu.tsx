/**
 * Valeur absente : un tiret pour l'œil, « non renseigné » pour un lecteur
 * d'écran. Jamais un zéro : inconnu ne vaut pas rien.
 */
export function Inconnu({ libelle = "non renseigné" }: { libelle?: string }) {
  return (
    <>
      <span aria-hidden="true">–</span>
      <span className="sr-only">{libelle}</span>
    </>
  )
}
