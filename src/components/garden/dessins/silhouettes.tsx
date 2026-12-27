import { rnd, shade } from "./outils"

// ---- Silhouettes végétales par famille botanique -------------------------
//
// Chaque culture est dessinée avec une silhouette « vue de dessus » propre à
// sa famille : un buisson de Solanacées ne ressemble pas à des fanes de
// carotte ni à un plant d'ail. Tout est procédural (aucun asset) ; le jour où
// un pack de sprites SVG existe, il suffira de remplacer le contenu du
// symbole <defs> correspondant — les <use> instanciés ne changent pas.

type Silhouette =
  | 'rosette'      // défaut : salades, choux, épinards…
  | 'buisson'      // Solanacées : feuillage vert + fruits colorés à maturité
  | 'grandes-feuilles' // Cucurbitacées : larges lobes + gros fruit
  | 'fanes'        // Apiacées : fanes fines plumeuses, collet coloré
  | 'dressee'      // Alliacées : tiges fines en éventail
  | 'folioles'     // Fabacées : petites folioles rondes + gousses
  | 'lames'        // Poacées : longues lames croisées
  | 'touffe'       // Lamiacées (aromatiques) : coussin dense

const SILHOUETTES_FAMILLE: Record<string, Silhouette> = {
  Solanaceae: 'buisson',
  Cucurbitaceae: 'grandes-feuilles',
  Apiaceae: 'fanes',
  Alliaceae: 'dressee',
  Amaryllidaceae: 'dressee',
  Fabaceae: 'folioles',
  Poaceae: 'lames',
  Lamiaceae: 'touffe',
}

export function silhouettePour(familleId: string | null | undefined): Silhouette {
  return (familleId && SILHOUETTES_FAMILLE[familleId]) || 'rosette'
}

/** Ces silhouettes affichent des fruits/gousses quand la culture approche la maturité. */
export const SILHOUETTES_A_FRUITS: Silhouette[] = ['buisson', 'grandes-feuilles', 'folioles']

const VERTS_FEUILLAGE = ['#4f7d2b', '#5c9134', '#436e23']

/** Ellipse orientée vers l'extérieur, à `dist` du centre sous l'angle `deg`. */
function petale(deg: number, dist: number, rx: number, ry: number, fill: string, key?: number | string) {
  const rad = (deg * Math.PI) / 180
  const cx = Math.cos(rad) * dist
  const cy = Math.sin(rad) * dist
  return (
    <ellipse
      key={key ?? deg}
      cx={cx}
      cy={cy}
      rx={rx}
      ry={ry}
      transform={`rotate(${deg} ${cx.toFixed(3)} ${cy.toFixed(3)})`}
      fill={fill}
    />
  )
}

/**
 * Symboles <defs> d'une culture : `feuillage-<id>` (silhouette unitaire,
 * rayon ≈ 1) et, pour les familles fruitières, `fruits-<id>` superposé quand
 * la culture approche la maturité.
 */
export function defsCulture(cultureId: number, silhouette: Silhouette, couleur: string, seed: number) {
  const vert = VERTS_FEUILLAGE[Math.floor(rnd(seed) * VERTS_FEUILLAGE.length)]
  const vertFonce = shade(vert, -0.22)
  const feuillageId = `feuillage-${cultureId}`
  const fruitsId = `fruits-${cultureId}`
  const strokeFruit = shade(couleur, -0.3)

  switch (silhouette) {
    case 'buisson': // Solanacées : buisson vert, fruits colorés
      return (
        <>
          <g id={feuillageId}>
            {[0, 51, 103, 154, 206, 257, 309].map(a => petale(a, 0.5, 0.58, 0.3, vert))}
            <circle r={0.4} fill={vertFonce} />
            <circle cx={-0.15} cy={-0.18} r={0.2} fill="#ffffff" opacity={0.15} />
          </g>
          <g id={fruitsId}>
            <circle cx={0.28} cy={0.12} r={0.19} fill={couleur} stroke={strokeFruit} strokeWidth={0.03} />
            <circle cx={-0.3} cy={0.22} r={0.16} fill={couleur} stroke={strokeFruit} strokeWidth={0.03} />
            <circle cx={-0.05} cy={-0.32} r={0.17} fill={couleur} stroke={strokeFruit} strokeWidth={0.03} />
          </g>
        </>
      )
    case 'grandes-feuilles': // Cucurbitacées : larges lobes, gros fruit
      return (
        <>
          <g id={feuillageId}>
            {[20, 92, 164, 236, 308].map(a => {
              const rad = (a * Math.PI) / 180
              return (
                <circle
                  key={a}
                  cx={Math.cos(rad) * 0.45}
                  cy={Math.sin(rad) * 0.45}
                  r={0.52}
                  fill={vert}
                />
              )
            })}
            <circle r={0.34} fill={vertFonce} />
            <circle cx={-0.18} cy={-0.2} r={0.22} fill="#ffffff" opacity={0.14} />
          </g>
          <g id={fruitsId}>
            <circle cx={0.3} cy={0.28} r={0.3} fill={couleur} stroke={strokeFruit} strokeWidth={0.035} />
            <circle cx={0.22} cy={0.2} r={0.09} fill="#ffffff" opacity={0.25} />
          </g>
        </>
      )
    case 'fanes': // Apiacées : fanes plumeuses, collet coloré au centre
      return (
        <g id={feuillageId}>
          {Array.from({ length: 12 }).map((_, i) =>
            petale(i * 30 + rnd(seed + i) * 12, 0.42, 0.5, 0.055, i % 2 ? vert : vertFonce, i)
          )}
          <circle r={0.16} fill={couleur} stroke={strokeFruit} strokeWidth={0.025} />
        </g>
      )
    case 'dressee': // Alliacées : tiges fines en étoile
      return (
        <g id={feuillageId}>
          {Array.from({ length: 8 }).map((_, i) =>
            petale(i * 45 + rnd(seed + i) * 16, 0.4, 0.55, 0.07, i % 2 ? couleur : shade(couleur, -0.18), i)
          )}
          <circle r={0.12} fill={shade(couleur, -0.25)} />
        </g>
      )
    case 'folioles': // Fabacées : folioles rondes, gousses à maturité
      return (
        <>
          <g id={feuillageId}>
            {Array.from({ length: 9 }).map((_, i) => {
              const rad = ((i * 40 + rnd(seed + i) * 20) * Math.PI) / 180
              const dist = i % 2 ? 0.62 : 0.32
              return (
                <circle
                  key={i}
                  cx={Math.cos(rad) * dist}
                  cy={Math.sin(rad) * dist}
                  r={0.26}
                  fill={i % 3 ? vert : vertFonce}
                />
              )
            })}
          </g>
          <g id={fruitsId}>
            {[25, 145, 265].map(a => petale(a, 0.42, 0.3, 0.075, couleur))}
          </g>
        </>
      )
    case 'lames': // Poacées : longues lames croisées
      return (
        <g id={feuillageId}>
          {[0, 45, 90, 135].map(a => petale(a, 0, 0.9, 0.09, a % 90 ? vertFonce : vert))}
          <circle r={0.13} fill={couleur} />
        </g>
      )
    case 'touffe': // Lamiacées : coussin dense
      return (
        <g id={feuillageId}>
          {Array.from({ length: 11 }).map((_, i) => {
            const rad = rnd(seed + i * 3) * Math.PI * 2
            const dist = rnd(seed + i * 7) * 0.55
            return (
              <circle
                key={i}
                cx={Math.cos(rad) * dist}
                cy={Math.sin(rad) * dist}
                r={0.3}
                fill={i % 3 === 2 ? shade(couleur, -0.18) : couleur}
              />
            )
          })}
          <circle cx={-0.12} cy={-0.15} r={0.18} fill="#ffffff" opacity={0.16} />
        </g>
      )
    default: // rosette : 6 lobes orientés vers l'extérieur + cœur éclairci
      return (
        <g id={feuillageId}>
          {[0, 60, 120, 180, 240, 300].map(a => petale(a, 0.52, 0.55, 0.38, couleur))}
          <circle r={0.45} fill={shade(couleur, 0.15)} />
          <circle cx={-0.15} cy={-0.18} r={0.22} fill="#ffffff" opacity={0.22} />
        </g>
      )
  }
}
