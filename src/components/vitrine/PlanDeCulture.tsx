/**
 * Plan de culture d'une année, tracé côté serveur : une ligne par planche,
 * une barre par culture. Le même plan se lit en toutes lettres dessous.
 */

import { PLAN_DE_CULTURE } from "@/lib/vitrine/plan-de-culture"

const MOIS = ["Janv.", "Févr.", "Mars", "Avril", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc."]

const REPERES = "bg-[linear-gradient(to_right,var(--lin-doux)_1px,transparent_1px)] bg-[length:calc(100%/12)_100%]"

export function PlanDeCulture({ legende }: { legende: string }) {
  return (
    <figure>
      <div
        role="region"
        aria-label={legende}
        tabIndex={0}
        className="overflow-x-auto rounded-xl border border-lin bg-craie focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sauge"
      >
        <div aria-hidden className="min-w-[62rem] pb-3">
          <div className="grid grid-cols-[4.25rem_1fr] border-b border-lin bg-papier">
            <span className="sticky left-0 z-10 bg-papier" />
            <span className="grid grid-cols-12 py-2.5 text-[13px] font-semibold text-ardoise">
              {MOIS.map((m) => <span key={m} className="pl-1.5">{m}</span>)}
            </span>
          </div>
          {PLAN_DE_CULTURE.map(({ zone, planches }) => (
            <div key={zone} className="border-b border-lin last:border-0">
              <p className="sticky left-0 w-fit px-3 pb-1 pt-3 font-display text-[17px] font-medium text-encre">{zone}</p>
              {planches.map((p) => (
                <div key={p.nom} className="grid grid-cols-[4.25rem_1fr] items-stretch">
                  <span className="sticky left-0 z-10 flex items-center bg-craie px-3 text-[14px] font-semibold tabular-nums text-encre">{p.nom}</span>
                  <span className={`relative my-[3px] block ${REPERES}`} style={{ height: `${p.couloirs * 26}px` }}>
                    {p.barres.map((b) => {
                      const largeur = Math.max(0.6, b.fin - b.debut)
                      const croissance = ((b.recolte - b.debut) / largeur) * 100
                      return (
                        <span
                          key={b.phrase}
                          className="absolute flex h-[22px] items-center overflow-hidden whitespace-nowrap rounded-[5px] text-[13px] font-medium leading-none text-encre"
                          style={{
                            left: `${b.debut}%`,
                            width: `calc(${largeur}% - 2px)`,
                            top: `${b.couloir * 26 + 2}px`,
                            backgroundImage: `linear-gradient(to right, var(--paille-doux) ${croissance}%, var(--sauge-doux) ${croissance}%)`,
                            boxShadow: "inset 0 0 0 1px var(--lin)",
                          }}
                        >
                          <span className="px-1.5">{b.espece}</span>
                        </span>
                      )
                    })}
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <figcaption className="mt-3 max-w-3xl text-[15px] leading-relaxed text-ardoise">
        {legende} <span className="font-semibold text-encre">En jaune</span>, la culture grandit ;{" "}
        <span className="font-semibold text-encre">en vert</span>, elle se récolte. Un espace vide est une planche libre.
      </figcaption>
      <details className="group mt-4 max-w-3xl text-[16px] leading-relaxed text-encre">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-sauge underline decoration-sauge/35 underline-offset-4 hover:decoration-sauge focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sauge">
          Lire ce plan en toutes lettres
        </summary>
        {PLAN_DE_CULTURE.map(({ zone, planches }) => (
          <div key={zone} className="mt-4">
            <h3 className="font-display text-[19px] font-medium">{zone}</h3>
            <dl className="mt-2 space-y-2">
              {planches.map((p) => (
                <div key={p.nom} className="grid grid-cols-[3rem_1fr] gap-x-2">
                  <dt className="font-semibold tabular-nums">{p.nom}</dt>
                  <dd className="text-ardoise">
                    {p.barres.map((b) => <span key={b.phrase} className="block">{b.phrase}.</span>)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </details>
    </figure>
  )
}
