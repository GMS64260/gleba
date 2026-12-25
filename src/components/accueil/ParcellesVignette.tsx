import type { CarteVignette } from "@/lib/accueil/carte"

export function ParcellesVignette({ vignette: v, className }: { vignette: CarteVignette; className: string }) {
  return (
    <svg viewBox={`0 0 ${v.largeur} ${v.hauteur}`} className={className} role="img" aria-label={`Carte des parcelles : ${v.formes.map((f) => f.nom).join(", ")}`}>
      {v.formes.map((f) =>
        f.anneaux.map((points, i) => (
          <polygon
            key={`${f.id}:${i}`}
            points={points}
            fill={f.couleur ?? "var(--sauge)"}
            fillOpacity={0.35}
            stroke={f.couleur ?? "var(--foret)"}
            strokeWidth={1.2}
            strokeLinejoin="round"
          >
            <title>{f.nom}</title>
          </polygon>
        )),
      )}
    </svg>
  )
}
