/** En dessous, l'envoi tel quel passe largement sous la limite d'une requête (10 Mo). */
const SEUIL = 4 * 1024 * 1024

/**
 * Une sauvegarde de plusieurs exercices dépasse 10 Mo, la taille où le serveur coupe une
 * requête : elle part compressée, dix fois plus petite. Un vieux navigateur sans
 * compression l'envoie telle quelle, et le serveur dit alors sa taille.
 */
export async function allegerSauvegarde(fichier: File): Promise<File> {
  if (fichier.size < SEUIL || typeof CompressionStream === 'undefined') return fichier
  try {
    const compresse = await new Response(fichier.stream().pipeThrough(new CompressionStream('gzip'))).blob()
    return new File([compresse], `${fichier.name}.gz`, { type: 'application/gzip' })
  } catch {
    return fichier
  }
}
