'use client'

/**
 * Apports d'engrais et d'amendements d'une planche : ce que chacun pèse en
 * azote, en phosphore et en potasse, et le total de chaque année.
 *
 * Un apport qui ne se convertit pas (produit sans fiche, quantité ou
 * densité manquante) reste listé avec sa raison ; il n'est jamais compté pour
 * zéro, le total de l'année est alors donné comme un minimum.
 */

import Link from 'next/link'

import { usePeutEcrire } from '@/components/exploitation/ZoneSaisie'
import { Inconnu } from '@/components/fertilisation/Inconnu'
import { Button } from '@/components/ui/button'
import { formatGParM2, formatKg, texteTotalElement } from '@/lib/fertilisation/affichage'
import { totauxParAnnee, type TotalElements } from '@/lib/fertilisation/apports'
import { ELEMENTS, gParM2, LIBELLES_ELEMENTS, LIBELLES_NON_CALCULE, type Element } from '@/lib/fertilisation/quantites'
import { formatNombre } from '@/lib/format-utils'
import { libelleUniteIntrant } from '@/lib/interventions/types'
import { jourAffiche } from '@/lib/jour-civil'
import type { FertilisationHistory } from '@/lib/rotation'

const ENTETE = 'px-4 py-2 text-xs font-medium uppercase text-slate-600'
const CELLULE_NOMBRE = 'whitespace-nowrap px-4 py-2 text-right text-sm tabular-nums'
const NOMBRE = `${CELLULE_NOMBRE} text-slate-900`
const NOMBRE_ABSENT = `${CELLULE_NOMBRE} text-slate-600`

/** Adresse du formulaire d'intervention, ouvert sur une fertilisation de cette planche. */
export function lienNoterFertilisation(plancheId: string): string {
  return `/interventions?prefill=${encodeURIComponent(new URLSearchParams({ type: 'fertilisation', plancheId }).toString())}`
}

function TotalElement({ total, element, surfaceM2 }: { total: TotalElements; element: Element; surfaceM2: number | null }) {
  const { texte, compte } = texteTotalElement(total, element)
  if (!compte) return <td className={NOMBRE_ABSENT}>{texte}</td>
  const dose = gParM2(total[element], surfaceM2)
  return (
    <td className={NOMBRE}>
      {texte}
      {dose !== null && <span className="block text-xs text-slate-600">{formatGParM2(dose)}</span>}
    </td>
  )
}

export function FertilisationsPlanche({ fertilisations, surfaceM2, plancheId, annee }: {
  fertilisations: FertilisationHistory[]
  /** Surface de la planche, pour la dose au mètre carré ; `null` si elle n'est pas connue. */
  surfaceM2: number | null
  plancheId: string
  /** Année du filtre de l'historique, pour le message d'une liste vide. */
  annee: number | 'all'
}) {
  const peutEcrire = usePeutEcrire()
  const totaux = totauxParAnnee(fertilisations)
  // Apport non converti, ou produit dont une teneur manque : le total de l'année est alors un minimum.
  const incomplets = fertilisations.some((f) => f.nonCalcule !== null || ELEMENTS.some((e) => f[e] === null))

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold text-slate-900">Fertilisations</h3>
        {peutEcrire && (
          <Button asChild variant="outline" size="sm">
            <Link href={lienNoterFertilisation(plancheId)}>Noter une fertilisation</Link>
          </Button>
        )}
      </div>

      {fertilisations.length === 0 ? (
        <p className="max-w-prose text-sm text-slate-600">
          Aucun apport noté{annee === 'all' ? '' : ` en ${annee}`}. Une fertilisation saisie avec la fiche d’un
          fertilisant s’affiche ici avec l’azote, le phosphore et la potasse qu’elle apporte.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200">
              <caption className="sr-only">Azote, phosphore et potasse apportés chaque année</caption>
              <thead className="bg-slate-50">
                <tr>
                  <th scope="col" className={`${ENTETE} text-left`}>Année</th>
                  {ELEMENTS.map((e) => (
                    <th key={e} scope="col" className={`${ENTETE} text-right normal-case`}>{LIBELLES_ELEMENTS[e]}</th>
                  ))}
                  <th scope="col" className={`${ENTETE} text-right`}>Apports</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {totaux.map(({ annee: an, total }) => (
                  <tr key={an}>
                    <th scope="row" className="px-4 py-2 text-left text-sm font-medium text-slate-900">{an}</th>
                    {ELEMENTS.map((e) => <TotalElement key={e} total={total} element={e} surfaceM2={surfaceM2} />)}
                    <td className={NOMBRE}>{formatNombre(total.apports)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="min-w-full divide-y divide-slate-200">
              <caption className="sr-only">Détail des apports</caption>
              <thead className="bg-slate-50">
                <tr>
                  <th scope="col" className={`${ENTETE} text-left`}>Date</th>
                  <th scope="col" className={`${ENTETE} text-left`}>Fertilisant</th>
                  <th scope="col" className={`${ENTETE} text-right`}>Quantité</th>
                  {ELEMENTS.map((e) => (
                    <th key={e} scope="col" className={`${ENTETE} text-right normal-case`}>{LIBELLES_ELEMENTS[e]}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fertilisations.map((f) => (
                  <tr key={f.cle}>
                    <td className="whitespace-nowrap px-4 py-2 text-sm text-slate-900">{jourAffiche(f.date)}</td>
                    <td className="px-4 py-2 text-sm text-slate-900">{f.fertilisantNom}</td>
                    <td className={NOMBRE}>
                      {f.quantite === null ? <Inconnu libelle="quantité non notée" /> : `${formatNombre(f.quantite, 3)} ${libelleUniteIntrant(f.unite)}`.trim()}
                    </td>
                    {f.nonCalcule !== null ? (
                      <td colSpan={ELEMENTS.length} className="px-4 py-2 text-right text-sm text-slate-600">
                        Non compté : {LIBELLES_NON_CALCULE[f.nonCalcule]}
                      </td>
                    ) : (
                      ELEMENTS.map((e) => {
                        const kg = f[e]
                        return (
                          <td key={e} className={NOMBRE}>
                            {kg === null ? <span className="text-slate-600">teneur inconnue</span> : formatKg(kg)}
                          </td>
                        )
                      })
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="max-w-prose text-xs text-slate-600">
            Kilos calculés d’après les teneurs de chaque fertilisant (N, P₂O₅ et K₂O du produit brut){surfaceM2 ? ' ; 10 g/m² équivalent à 100 kg/ha' : ''}.
            {incomplets && ' Un apport non compté ou une teneur inconnue ne valent pas zéro : le total de l’année est alors un minimum.'}
          </p>
        </div>
      )}
    </div>
  )
}
