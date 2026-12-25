/**
 * Cadre commun des calendriers publics : une ligne par culture ou par arbre,
 * une barre de douze mois à droite. Rendu serveur, sans script.
 */

const INITIALES = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"]

/** Barre d'une année : les segments sont en pourcentage de sa largeur. */
export function Piste({ segments, couleur }: { segments: { gauche: number; largeur: number }[]; couleur: string }) {
  return (
    <span className="relative block h-2">
      {segments.map(({ gauche, largeur }, i) => (
        <span key={i} className={`absolute inset-y-0 rounded-full ${couleur}`} style={{ left: `${gauche}%`, width: `${largeur}%` }} />
      ))}
    </span>
  )
}

/** Fond de repères mensuels sous les pistes d'une ligne. */
export function Pistes({ children }: { children: React.ReactNode }) {
  return (
    <span aria-hidden className="block space-y-1 bg-[linear-gradient(to_right,var(--lin-doux)_1px,transparent_1px)] bg-[length:calc(100%/12)_100%]">
      {children}
    </span>
  )
}

export function Legende({ entrees }: { entrees: { couleur: string; libelle: string }[] }) {
  return (
    <p className="flex flex-wrap gap-x-6 gap-y-2 text-[15px] text-ardoise">
      {entrees.map((e) => (
        <span key={e.libelle} className="inline-flex items-center gap-2">
          <span aria-hidden className={`h-2 w-7 rounded-full ${e.couleur}`} />
          {e.libelle}
        </span>
      ))}
    </p>
  )
}

export function TableauDouzeMois({ legende, entete, children }: { legende: string; entete: string; children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border border-lin bg-craie">
      <table className="w-full table-fixed text-left text-[15px] leading-snug text-encre">
        <caption className="sr-only">{legende}</caption>
        <colgroup>
          <col className="w-[34%] sm:w-[13rem]" />
          <col />
        </colgroup>
        <thead>
          <tr className="border-b border-lin bg-papier">
            <th scope="col" className="px-3 py-2.5 font-semibold sm:px-4">{entete}</th>
            <th scope="col" className="px-3 py-2.5 sm:px-4">
              <span className="sr-only">Période</span>
              <span aria-hidden className="grid grid-cols-12 text-center text-[13px] font-semibold text-ardoise">
                {INITIALES.map((m, i) => <span key={i}>{m}</span>)}
              </span>
            </th>
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}
