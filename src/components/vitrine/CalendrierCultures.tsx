/**
 * Calendrier visuel des cultures sur douze mois, rendu serveur.
 * La barre se lit d'un coup d'œil ; la phrase dit la même chose en mots.
 */

import Link from "next/link"

import {
  enMots,
  GROUPES_CALENDRIER,
  misesEnPlace,
  modeEnMots,
  MOIS,
  segments,
  type CultureCalendrier,
} from "@/lib/vitrine/calendrier-cultures"
import { cheminFicheVegetal } from "@/lib/referentiel/url-fiche"
import { TITRE_BLOC } from "@/components/seo/blocs"

import { Legende, Piste, Pistes, TableauDouzeMois } from "./DouzeMois"

const LIEN = "underline decoration-lin underline-offset-4 hover:decoration-sauge focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sauge"

/** Nom de la culture, relié à sa fiche publique. */
function Fiche({ culture, minuscule = false }: { culture: CultureCalendrier; minuscule?: boolean }) {
  return (
    <Link href={cheminFicheVegetal(culture.espece)} className={LIEN}>
      {minuscule ? culture.nom.toLocaleLowerCase("fr") : culture.nom}
    </Link>
  )
}

/** « ail, chou, fève » : une énumération de liens. */
function Enumeration({ cultures }: { cultures: CultureCalendrier[] }) {
  return cultures.map((c, i) => (
    <span key={c.nom}>
      {i > 0 && ", "}
      <Fiche culture={c} minuscule />
    </span>
  ))
}

export function LegendeCalendrier() {
  return <Legende entrees={[{ couleur: "bg-paille", libelle: "Semis ou plantation au jardin" }, { couleur: "bg-sauge", libelle: "Récolte" }]} />
}

export function CalendrierCultures() {
  return (
    <div className="space-y-10">
      <LegendeCalendrier />
      {GROUPES_CALENDRIER.map(({ groupe, cultures }) => (
        <div key={groupe}>
          <h3 className={TITRE_BLOC}>{groupe}</h3>
          <div className="mt-3">
            <TableauDouzeMois legende={`${groupe} : périodes de semis, de plantation et de récolte`} entete="Culture">
              {cultures.flatMap((c) =>
                c.lieux.map((l, i) => (
                  <tr key={c.nom + l.lieu} className={i === c.lieux.length - 1 ? "border-b border-lin-doux last:border-0" : ""}>
                    <th scope="row" className={`px-3 align-top font-semibold sm:px-4 ${i === 0 ? "pt-3" : "pt-1"} pb-2.5`}>
                      {i === 0 ? <Fiche culture={c} /> : <span className="sr-only">{c.nom}</span>}
                      <span className="block font-normal text-ardoise">{l.lieu === "Sous abri" ? "sous abri" : "plein champ"}</span>
                    </th>
                    <td className={`px-3 align-top sm:px-4 ${i === 0 ? "pt-4" : "pt-2"} pb-2.5`}>
                      <Pistes>
                        <Piste segments={l.pose.flatMap(segments)} couleur="bg-paille" />
                        <Piste segments={l.recolte.flatMap(segments)} couleur="bg-sauge" />
                      </Pistes>
                      <span className="mt-1.5 block text-ardoise">
                        {modeEnMots(l.mode)} {enMots(l.pose)}
                        {l.recolte.length > 0 ? `. Récolte ${enMots(l.recolte)}.` : ". Récolte les années suivantes."}
                      </span>
                    </td>
                  </tr>
                )),
              )}
            </TableauDouzeMois>
          </div>
        </div>
      ))}
    </div>
  )
}

/** « Que semer en mars ? » : la même matière, lue par mois. */
export function MoisParMois() {
  return (
    <div className="grid gap-x-14 gap-y-10 md:grid-cols-2">
      {MOIS.map((mois, i) => {
        const champ = misesEnPlace(i, "Plein champ"), abri = misesEnPlace(i, "Sous abri")
        return (
          <section key={mois} id={mois} aria-labelledby={`semer-${mois}`} className="scroll-mt-24">
            <h3 id={`semer-${mois}`} className={TITRE_BLOC}>Que semer ou planter en {mois}&nbsp;?</h3>
            <p className="mt-2 leading-relaxed text-ardoise">
              <strong className="font-semibold text-encre">En plein champ&nbsp;:</strong> {champ.length ? <Enumeration cultures={champ} /> : "rien, le sol se repose"}.
            </p>
            <p className="mt-2 leading-relaxed text-ardoise">
              <strong className="font-semibold text-encre">Sous abri&nbsp;:</strong> {abri.length ? <Enumeration cultures={abri} /> : "rien de nouveau"}.
            </p>
          </section>
        )
      })}
    </div>
  )
}
