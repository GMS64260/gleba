import { estAbri } from "@/lib/jardin/abris-plan"
import { shade } from "./outils"
import type { ObjetJardin } from "./types"

/** Un objet du jardin vu de dessus, dans son repère (origine en haut à gauche, en mètres). */
export function DessinObjet({ objet, color, isSelected, etiquette, etiquetteLeLong, tailleEtiquette }: {
  objet: ObjetJardin
  color: string
  isSelected: boolean
  /** Nom écrit sur la forme. */
  etiquette: boolean
  etiquetteLeLong: boolean
  tailleEtiquette: number
}) {
  return (
    <>
      {/* Forme selon le type */}
      {objet.type === 'allee' || objet.type === 'passage' ? (
        // Allée/passage: gravier
        <>
          <rect
            x={0}
            y={0}
            width={objet.largeur}
            height={objet.longueur}
            fill={color}
            stroke={isSelected ? "#3b82f6" : "#a8a29e"}
            strokeWidth={isSelected ? 0.08 : 0.02}
            strokeDasharray={objet.type === 'passage' ? "0.1 0.05" : undefined}
          />
          <rect
            x={0}
            y={0}
            width={objet.largeur}
            height={objet.longueur}
            fill="url(#tex-gravel)"
            style={{ pointerEvents: "none" }}
          />
        </>
      ) : objet.type === 'bordure' ? (
        // Bordure: bois (veinage)
        <>
          <rect
            x={0}
            y={0}
            width={objet.largeur}
            height={objet.longueur}
            fill={color}
            stroke={isSelected ? "#3b82f6" : "#57534e"}
            strokeWidth={isSelected ? 0.08 : 0.04}
          />
          <rect
            x={0}
            y={0}
            width={objet.largeur}
            height={objet.longueur}
            fill="url(#tex-wood)"
            style={{ pointerEvents: "none" }}
          />
        </>
      ) : objet.type === 'poteau' ? (
        // Poteau : section pleine, contour marqué
        <>
          <rect
            x={0}
            y={0}
            width={objet.largeur}
            height={objet.longueur}
            fill={color}
            stroke={isSelected ? "#3b82f6" : "#44403c"}
            strokeWidth={isSelected ? 0.08 : 0.04}
            rx={Math.min(objet.largeur, objet.longueur) * 0.2}
          />
          <circle
            cx={objet.largeur / 2}
            cy={objet.longueur / 2}
            r={Math.min(objet.largeur, objet.longueur) * 0.18}
            fill={shade(color, -0.35)}
            style={{ pointerEvents: "none" }}
          />
        </>
      ) : objet.type === 'mur' ? (
        // Mur : maçonnerie, angles vifs, contour marqué
        <>
          <rect
            x={0}
            y={0}
            width={objet.largeur}
            height={objet.longueur}
            fill={color}
            stroke={isSelected ? "#3b82f6" : "#4b5563"}
            strokeWidth={isSelected ? 0.08 : 0.03}
          />
          <rect
            x={0}
            y={0}
            width={objet.largeur}
            height={objet.longueur}
            fill="url(#tex-maconnerie)"
            style={{ pointerEvents: "none" }}
          />
        </>
      ) : objet.type === 'cloture' ? (
        // Clôture : ligne continue et poteaux réguliers. Le pas suit la
        // longueur pour rester lisible du portail au fond de parcelle,
        // et reste borné pour ne pas dessiner 500 poteaux sur 1 km.
        <>
          <rect
            x={0}
            y={0}
            width={objet.largeur}
            height={objet.longueur}
            fill={color}
            fillOpacity={0.35}
            stroke={isSelected ? "#3b82f6" : color}
            strokeWidth={isSelected ? 0.08 : 0.02}
          />
          <line
            x1={objet.largeur / 2}
            y1={0}
            x2={objet.largeur / 2}
            y2={objet.longueur}
            stroke={color}
            strokeWidth={Math.max(objet.largeur * 0.5, 0.04)}
            style={{ pointerEvents: "none" }}
          />
          {(() => {
            const pas = Math.max(objet.longueur / 40, 1.5)
            const nb = Math.max(Math.floor(objet.longueur / pas) + 1, 2)
            return Array.from({ length: nb }).map((_, i) => (
              <circle
                key={i}
                cx={objet.largeur / 2}
                cy={Math.min(i * pas, objet.longueur)}
                r={Math.max(objet.largeur * 0.75, 0.07)}
                fill={shade(color, -0.3)}
                style={{ pointerEvents: "none" }}
              />
            ))
          })()}
        </>
      ) : objet.type === 'batiment' ? (
        // Bâtiment : emprise hachurée et murs épais, convention de plan
        <>
          <rect
            x={0}
            y={0}
            width={objet.largeur}
            height={objet.longueur}
            fill={color}
            fillOpacity={0.5}
            stroke={isSelected ? "#3b82f6" : "#3f3f46"}
            strokeWidth={isSelected ? 0.1 : 0.06}
          />
          <rect
            x={0}
            y={0}
            width={objet.largeur}
            height={objet.longueur}
            fill="url(#tex-bati)"
            style={{ pointerEvents: "none" }}
          />
          {/* Trait de rive : lit la couverture sans modéliser le toit */}
          {objet.largeur > 1 && objet.longueur > 1 && (
            <line
              x1={objet.largeur / 2}
              y1={0.08}
              x2={objet.largeur / 2}
              y2={objet.longueur - 0.08}
              stroke="#3f3f46"
              strokeWidth={0.03}
              opacity={0.5}
              style={{ pointerEvents: "none" }}
            />
          )}
        </>
      ) : objet.type === 'haie' ? (
        // Haie : masse végétale, contour souple
        <>
          <rect
            x={0}
            y={0}
            width={objet.largeur}
            height={objet.longueur}
            fill={color}
            stroke={isSelected ? "#3b82f6" : "#3f6212"}
            strokeWidth={isSelected ? 0.08 : 0.03}
            rx={Math.min(objet.largeur, objet.longueur) / 2}
          />
          <rect
            x={0}
            y={0}
            width={objet.largeur}
            height={objet.longueur}
            fill="url(#tex-haie)"
            rx={Math.min(objet.largeur, objet.longueur) / 2}
            style={{ pointerEvents: "none" }}
          />
        </>
      ) : estAbri(objet) ? (
        // Serre ou tunnel : forme semi-transparente (voile)
        <>
          <rect
            x={0}
            y={0}
            width={objet.largeur}
            height={objet.longueur}
            fill={color}
            fillOpacity={0.3}
            stroke={isSelected ? "#3b82f6" : "#60a5fa"}
            strokeWidth={isSelected ? 0.08 : 0.04}
            rx={0.1}
          />
          {/* Arceaux */}
          {Array.from({ length: Math.floor(objet.longueur / 0.5) }).map((_, i) => (
            <line
              key={i}
              x1={0}
              y1={(i + 0.5) * 0.5}
              x2={objet.largeur}
              y2={(i + 0.5) * 0.5}
              stroke="#93c5fd"
              strokeWidth={0.02}
              style={{ pointerEvents: "none" }}
            />
          ))}
        </>
      ) : objet.type === 'eau' ? (
        // Point d'eau: dégradé profondeur + reflets
        <>
          <ellipse
            cx={objet.largeur / 2}
            cy={objet.longueur / 2}
            rx={objet.largeur / 2}
            ry={objet.longueur / 2}
            fill={objet.couleur ? color : "url(#grad-eau)"}
            fillOpacity={objet.couleur ? 0.6 : 1}
            stroke={isSelected ? "#3b82f6" : "#2563eb"}
            strokeWidth={isSelected ? 0.08 : 0.03}
          />
          <ellipse
            cx={objet.largeur / 2}
            cy={objet.longueur / 2}
            rx={objet.largeur * 0.32}
            ry={objet.longueur * 0.32}
            fill="none"
            stroke="#ffffff"
            strokeWidth={0.018}
            opacity={0.35}
            style={{ pointerEvents: "none" }}
          />
          <ellipse
            cx={objet.largeur / 2}
            cy={objet.longueur / 2}
            rx={objet.largeur * 0.16}
            ry={objet.longueur * 0.16}
            fill="none"
            stroke="#ffffff"
            strokeWidth={0.015}
            opacity={0.3}
            style={{ pointerEvents: "none" }}
          />
        </>
      ) : (
        // Autres objets: rectangle (texture compost le cas échéant)
        <>
          <rect
            x={0}
            y={0}
            width={objet.largeur}
            height={objet.longueur}
            fill={color}
            stroke={isSelected ? "#3b82f6" : "#6b7280"}
            strokeWidth={isSelected ? 0.08 : 0.03}
            rx={0.05}
          />
          {objet.type === 'compost' && (
            <rect
              x={0}
              y={0}
              width={objet.largeur}
              height={objet.longueur}
              fill="url(#tex-compost)"
              rx={0.05}
              style={{ pointerEvents: "none" }}
            />
          )}
        </>
      )}
      {/* Halo de selection */}
      {isSelected && (
        <rect
          x={-0.05}
          y={-0.05}
          width={objet.largeur + 0.1}
          height={objet.longueur + 0.1}
          fill="none"
          stroke="#3b82f6"
          strokeWidth={0.05}
          strokeDasharray="0.2 0.1"
          rx={0.08}
        />
      )}
      {/* Nom si présent. Sur un élément linéaire étroit, l'étiquette
          court le long de la longueur et se dimensionne sur elle : le
          calcul d'origine, basé sur la largeur, rendait un « Mur » de
          10 cm en corps 0,03 m, soit invisible à tout zoom utile. */}
      {etiquette && objet.nom && (
        <text
          {...(etiquetteLeLong
            ? { transform: `translate(${objet.largeur / 2}, ${objet.longueur / 2}) rotate(-90)` }
            : { x: objet.largeur / 2, y: objet.longueur / 2 })}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={tailleEtiquette}
          fill="#374151"
          fontWeight="500"
          stroke="#ffffff"
          strokeWidth={tailleEtiquette * 0.16}
          style={{ pointerEvents: "none", paintOrder: "stroke" }}
        >
          {objet.nom}
        </text>
      )}
    </>
  )
}
