import { largeurTexte } from "@/lib/jardin/etiquette-planche"
import { blobPath, colorId, shade } from "./outils"
import type { Arbre } from "./types"

/** Diamètre adulte projeté d'un arbre (m), ou null si inconnu/inférieur à l'actuel. */
export function envergureProjetee(arbre: Arbre): number | null {
  const projetee = arbre.envergureAdulte ?? arbre.especeEtalement ?? null
  return projetee && projetee > arbre.envergure ? projetee : null
}

/** Un arbre vu de dessus, centré sur son tronc. */
export function DessinArbre({ arbre, color, isSelected, isDraggingThis, etiquette, projectionAdulte, scale }: {
  arbre: Arbre
  color: string
  isSelected: boolean
  isDraggingThis: boolean
  etiquette: boolean
  projectionAdulte: boolean
  /** Pixels par mètre : le nom garde une taille lisible. */
  scale: number
}) {
  const r = arbre.envergure / 2
  const projetee = projectionAdulte ? envergureProjetee(arbre) : null
  const rAdulte = projetee ? projetee / 2 : null
  // Le nom tient sous la couronne, même quand les arbres se touchent.
  const corpsNom = Math.min(11 / scale, 2 * r / Math.max(3, largeurTexte(arbre.nom)))
  // Couronne organique déterministe (stable d'un render à l'autre)
  const couronne = blobPath(r, arbre.id + 1)
  const feuillageInterne = blobPath(r * 0.55, arbre.id + 40)

  return (
    <>
      {/* Projection de la couronne adulte (pointillés) */}
      {rAdulte && (
        <circle
          cx={0}
          cy={0}
          r={rAdulte}
          fill={color}
          fillOpacity={0.06}
          stroke={color}
          strokeWidth={0.04}
          strokeDasharray="0.18 0.12"
          strokeOpacity={0.8}
          style={{ pointerEvents: "none" }}
        />
      )}
      {/* Ombre portée de la couronne */}
      <path
        d={couronne}
        transform="translate(0.07, 0.09)"
        fill="rgba(0,0,0,0.17)"
      />
      {/* Couronne organique en dégradé */}
      <path
        d={couronne}
        fill={`url(#grad-arbre-${colorId(color)})`}
        stroke={isSelected ? "#3b82f6" : isDraggingThis ? "#60a5fa" : shade(color, -0.4)}
        strokeWidth={isSelected ? 0.1 : isDraggingThis ? 0.08 : 0.03}
      />
      {/* Masses de feuillage internes */}
      <path
        d={feuillageInterne}
        transform={`translate(${r * 0.18}, ${r * 0.2})`}
        fill={shade(color, -0.14)}
        opacity={0.35}
        style={{ pointerEvents: "none" }}
      />
      <path
        d={blobPath(r * 0.4, arbre.id + 77)}
        transform={`translate(${-r * 0.25}, ${-r * 0.22})`}
        fill={shade(color, 0.2)}
        opacity={0.4}
        style={{ pointerEvents: "none" }}
      />
      {/* Point central (tronc) */}
      <circle
        cx={0}
        cy={0}
        r={Math.min(0.1, r * 0.18)}
        fill="#78350f"
        style={{ pointerEvents: "none" }}
      />
      {/* Halo de selection */}
      {isSelected && (
        <circle
          cx={0}
          cy={0}
          r={r + 0.1}
          fill="none"
          stroke="#3b82f6"
          strokeWidth={0.05}
          strokeDasharray="0.2 0.1"
        />
      )}
      {/* Nom (sous la projection adulte si elle dépasse la couronne) */}
      {etiquette && (
        <text
          x={0}
          y={Math.max(r, rAdulte ?? 0) + corpsNom}
          textAnchor="middle"
          fontSize={corpsNom}
          fill="#1f2937"
          fontWeight="600"
          stroke="#ffffff"
          strokeWidth={corpsNom * 0.22}
          strokeLinejoin="round"
          paintOrder="stroke"
          style={{ pointerEvents: "none" }}
        >
          {arbre.nom}
        </text>
      )}
    </>
  )
}
