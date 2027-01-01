/**
 * Tirages au sort reproductibles pour les essais (mulberry32). Le générateur
 * d'avant multipliait au-delà de 2^53 : il perdait ses derniers chiffres et
 * tournait en rond, 20 000 tirages ne donnaient que 500 cas différents.
 */
export function tireur(graine: number): (n: number) => number {
  let etat = graine | 0
  return (n) => {
    etat = (etat + 0x6d2b79f5) | 0
    let t = Math.imul(etat ^ (etat >>> 15), 1 | etat)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
  }
}
