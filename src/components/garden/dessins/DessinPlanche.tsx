import type { abriPlanche } from "@/lib/jardin/abris-plan"
import { silhouettePour, SILHOUETTES_A_FRUITS, defsCulture } from "./silhouettes"
import { rnd, shade } from "./outils"
import type { PlancheWithCulture } from "./types"

/** Une planche vue de dessus : terre, cultures à l'échelle, abri. Origine en haut à gauche, en mètres. */
export function DessinPlanche({ planche, abri, isDraggingThis, plancheColor, selectedColor, echelleRendu }: {
  planche: PlancheWithCulture
  abri: ReturnType<typeof abriPlanche>
  isDraggingThis: boolean
  plancheColor: string
  selectedColor: string
  /** Pixels par mètre du dernier rendu détaillé : sous 10, une plante ne se distingue plus. */
  echelleRendu: number
}) {
  const w = planche.largeur ?? 0.8
  const l = planche.longueur ?? 2
  return (
    <>
      {/* Ombre */}
      <rect
        x={0.05}
        y={0.05}
        width={w}
        height={l}
        fill="rgba(0,0,0,0.15)"
        rx={0.05}
      />
      {/* Planche : terre nue texturée (les cultures apportent la couleur) */}
      <rect
        x={0}
        y={0}
        width={w}
        height={l}
        fill={plancheColor}
        stroke={isDraggingThis ? selectedColor : shade(plancheColor, -0.35)}
        strokeWidth={isDraggingThis ? 0.08 : 0.035}
        rx={0.05}
      />
      <rect
        x={0}
        y={0}
        width={w}
        height={l}
        fill="url(#tex-soil)"
        rx={0.05}
        style={{ pointerEvents: "none" }}
      />
      {/* Cultures en cours - sillons en pointillés */}
      {planche.cultures.length > 0 && (
        <>
          {/* Bandes de couleurs en haut pour identification rapide */}
          {planche.cultures.slice(0, 5).map((culture, idx) => {
            const bandHeight = Math.min(0.1, l * 0.03)
            const bandWidth = w / Math.min(planche.cultures.length, 5)
            return (
              <rect
                key={`band-${culture.id}`}
                x={idx * bandWidth}
                y={0}
                width={bandWidth}
                height={bandHeight}
                fill={culture.espece.couleur || culture.espece.famille?.couleur || "#22c55e"}
                opacity={0.8}
                style={{ pointerEvents: "none" }}
              />
            )
          })}

          {/* Cultures avec fond coloré + sillons centrés */}
          {planche.cultures.slice(0, 3).map((culture, cultureIdx) => {
            const nbRangs = culture.nbRangs || 3
            const couleur = culture.espece.couleur || culture.espece.famille?.couleur || "#22c55e"
            const largeurPlanche = planche.largeur || 0.8
            const marge = 0.1 // Marge de chaque côté

            // Si plusieurs cultures, diviser la planche en zones
            const nbCultures = Math.min(planche.cultures.length, 3)
            const zoneWidth = largeurPlanche / nbCultures
            const zoneStartX = cultureIdx * zoneWidth
            const zoneCenterX = zoneStartX + zoneWidth / 2

            // Espacement entre rangs en mètres
            const espacementRangsM = (culture.itp?.espacementRangs || 30) / 100

            // Largeur totale occupée par les rangs (du centre du 1er au centre du dernier)
            const largeurOccupee = (nbRangs - 1) * espacementRangsM

            // Calculer l'espacement et la position de départ pour centrer
            let spacing = espacementRangsM
            const largeurDisponible = zoneWidth - 2 * marge

            // Si ça dépasse la zone, ajuster l'espacement
            if (largeurOccupee > largeurDisponible) {
              spacing = nbRangs > 1 ? largeurDisponible / (nbRangs - 1) : 0
            }

            // Position du premier rang (centré)
            const startX = zoneCenterX - (nbRangs - 1) * spacing / 2

            // Empreinte des plantes à l'échelle : cercles au diamètre
            // `espece.etalement` (m), espacés selon la culture/l'ITP —
            // le pendant potager de l'envergure des arbres. Repli sur
            // les sillons seuls si la donnée manque ou si le semis est
            // trop dense pour rester lisible (ex. carottes en ligne).
            const etalement = culture.espece.etalement || 0
            const espacementPlantsM =
              ((culture.espacement ?? culture.itp?.espacement ?? etalement * 100) || 0) / 100
            const nbRangsDessines = Math.min(nbRangs, 10)
            let plantsParRang = 0
            let rayonPlant = 0
            let premierPlantY = 0
            if (etalement > 0 && espacementPlantsM >= 0.02) {
              rayonPlant = Math.min(etalement / 2, zoneWidth / 2 - 0.01, l / 2 - 0.01)
              const utile = l - 0.3 - 2 * rayonPlant
              if (rayonPlant > 0.008 && utile >= 0) {
                const n = Math.floor(utile / espacementPlantsM) + 1
                if (n * nbRangsDessines <= 400) {
                  plantsParRang = n
                  premierPlantY =
                    0.15 + rayonPlant + (utile - (n - 1) * espacementPlantsM) / 2
                }
              }
            }
            // Zoom sémantique : sous 10 px/m une plante fait < 3 px,
            // on retombe sur la zone teintée (plus lisible et léger).
            const dessinePlants = plantsParRang > 0 && echelleRendu >= 10
            // Silhouette selon la famille botanique ; fruits/gousses
            // superposés quand la culture approche la maturité.
            const silhouette = silhouettePour(culture.espece.famille?.id)
            const fruitsVisibles =
              SILHOUETTES_A_FRUITS.includes(silhouette) && (culture.croissance ?? 1) >= 0.75

            return (
              <g key={`culture-${culture.id}`}>
                {/* Silhouette unitaire (rayon 1) de la famille botanique,
                    instanciée par plante via <use>. */}
                {dessinePlants && <defs>{defsCulture(culture.id, silhouette, couleur, culture.id * 7)}</defs>}
                {/* Fond coloré de la zone culture (plus soutenu quand
                    les plantes ne sont pas dessinées) */}
                <rect
                  x={zoneStartX}
                  y={0}
                  width={zoneWidth}
                  height={l}
                  fill={couleur}
                  opacity={dessinePlants ? 0.14 : 0.3}
                  style={{ pointerEvents: "none" }}
                />

                {/* Sillons centrés (discrets quand les plantes sont dessinées) */}
                {Array.from({ length: nbRangsDessines }).map((_, rangIdx) => {
                  const x = startX + rangIdx * spacing
                  return (
                    <line
                      key={rangIdx}
                      x1={x}
                      y1={0.15}
                      x2={x}
                      y2={l - 0.15}
                      stroke="#1f2937"
                      strokeWidth={dessinePlants ? 0.03 : 0.08}
                      strokeDasharray="0.2,0.12"
                      opacity={dessinePlants ? 0.25 : 0.6}
                      style={{ pointerEvents: "none" }}
                    />
                  )
                })}

                {/* Plantes à l'échelle (étalement à maturité) : rosettes
                    de feuillage avec rotation/taille/position légèrement
                    variées par un bruit déterministe — l'alignement
                    reste net, l'aspect devient organique. */}
                {dessinePlants &&
                  Array.from({ length: nbRangsDessines }).map((_, rangIdx) => {
                    const x = startX + rangIdx * spacing
                    return (
                      <g key={`plants-${rangIdx}`} style={{ pointerEvents: "none" }}>
                        {Array.from({ length: plantsParRang }).map((_, plantIdx) => {
                          const seed = culture.id * 131 + rangIdx * 17 + plantIdx
                          const rot = Math.round(rnd(seed) * 360)
                          // Plan vivant : la taille dessinée suit la croissance réelle
                          const sc = rayonPlant * (culture.croissance ?? 1) * (0.88 + 0.24 * rnd(seed + 3))
                          const dx = (rnd(seed + 7) - 0.5) * rayonPlant * 0.25
                          const dy = (rnd(seed + 11) - 0.5) * rayonPlant * 0.25
                          const px = x + dx
                          const py = premierPlantY + plantIdx * espacementPlantsM + dy
                          return (
                            <g
                              key={plantIdx}
                              transform={`translate(${px.toFixed(3)}, ${py.toFixed(3)}) rotate(${rot}) scale(${sc.toFixed(3)})`}
                            >
                              <use href={`#feuillage-${culture.id}`} />
                              {fruitsVisibles && <use href={`#fruits-${culture.id}`} />}
                            </g>
                          )
                        })}
                      </g>
                    )
                  })}

              </g>
            )
          })}

        </>
      )}

      {/* Couvert translucide des planches sous abri (Serre/Tunnel/Châssis) */}
      {abri && (
        <g style={{ pointerEvents: "none" }}>
          <rect
            x={-0.06}
            y={-0.06}
            width={w + 0.12}
            height={l + 0.12}
            fill="#bfdbfe"
            fillOpacity={0.25}
            stroke="#60a5fa"
            strokeWidth={0.035}
            rx={0.1}
          />
          {abri === 'haut' &&
            Array.from({ length: Math.max(1, Math.floor(l / 0.7)) }).map((_, i) => (
              <line
                key={i}
                x1={-0.06}
                y1={(i + 0.5) * 0.7}
                x2={w + 0.06}
                y2={(i + 0.5) * 0.7}
                stroke="#93c5fd"
                strokeWidth={0.025}
                opacity={0.8}
              />
            ))}
          <circle cx={0.12} cy={0.12} r={0.05} fill="#ffffff" opacity={0.5} />
        </g>
      )}
    </>
  )
}
