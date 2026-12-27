/** Taille et récolte des arbres fruitiers sur douze mois, rendu serveur. */

import { ARBRES_CALENDRIER, moisEnMots, segmentsMois } from "@/lib/vitrine/calendrier-verger"

import { Legende, Piste, Pistes, TableauDouzeMois } from "./DouzeMois"

const enPhrase = (t: string, i: number) => (i === 0 ? t : t.charAt(0).toLocaleLowerCase("fr") + t.slice(1))

export function CalendrierVerger() {
  return (
    <div className="space-y-5">
      <Legende entrees={[{ couleur: "bg-argile", libelle: "Taille" }, { couleur: "bg-sauge", libelle: "Récolte" }]} />
      <TableauDouzeMois legende="Périodes de taille et de récolte des arbres fruitiers" entete="Arbre">
        {ARBRES_CALENDRIER.map((a) => (
          <tr key={a.nom} className="border-b border-lin-doux last:border-0">
            <th scope="row" className="px-3 pb-2.5 pt-3 align-top font-semibold sm:px-4">{a.nom}</th>
            <td className="px-3 pb-2.5 pt-4 align-top sm:px-4">
              <Pistes>
                <Piste segments={a.tailles.flatMap((t) => segmentsMois(t.mois))} couleur="bg-argile" />
                <Piste segments={a.recoltes.flatMap(segmentsMois)} couleur="bg-sauge" />
              </Pistes>
              <span className="mt-1.5 block text-ardoise">
                {a.tailles.map((t, i) => `${enPhrase(t.geste, i)} ${moisEnMots(t.mois)}`).join(", ")}. Récolte {a.recoltes.map(moisEnMots).join(", puis ")}.
              </span>
            </td>
          </tr>
        ))}
      </TableauDouzeMois>
    </div>
  )
}
