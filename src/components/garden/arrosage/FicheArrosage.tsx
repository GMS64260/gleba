"use client"

import * as React from "react"
import Link from "next/link"
import { ExternalLink } from "lucide-react"

import { SourceOpenMeteo } from "@/components/meteo/SourceOpenMeteo"
import { SaisieArrosage } from "@/components/potager/SaisieArrosage"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog"
import type { EtatArrosage } from "@/hooks/use-arrosage-plan"
import { useToast } from "@/hooks/use-toast"
import { annulerArrosage, noterArrosage, surPlanche } from "@/lib/irrigation/noter-arrosage"
import { detailArrosageNote } from "@/lib/irrigation/quantite-versee"
import type { EauPlanche } from "@/lib/jardin/arrosage-plan"
import { conduiteEau, LIBELLES_INCONNU, phraseDernierArrosage, phraseMm, phrasePluieAnnoncee, precisionsEau, titreEau } from "@/lib/jardin/phrases-eau"
import { notifierEnregistrement } from "@/lib/notifications-ecran"
import { Goutte } from "./GoutteEau"
import { PAGE_CARTE, PAGE_IRRIGUER } from "./ResumeArrosage"
import { SuivreArrosage } from "./SuivreArrosage"
import { etatGoutte } from "./tons"

/** Même saisie, même route et même annulation que Tâches, Calendrier et Irriguer. */
function NoterArrosage({ eau }: { eau: EauPlanche }) {
  const { toast } = useToast()
  const [ouvert, setOuvert] = React.useState(false)
  const [enCours, setEnCours] = React.useState(false)

  async function noter(litres: number | null, notes: string | null) {
    setEnCours(true)
    const resultat = await noterArrosage(eau.cultureIds, notes, litres, "plan-jardin", undefined, surPlanche(eau.cultureIds, eau.plancheId))
    setEnCours(false)
    if (!resultat.ok) {
      // Culture retirée ou déplacée : le plan se relit, la saisie ouverte ne vaut plus.
      if (resultat.perimee) setOuvert(false)
      toast({ variant: "destructive", title: "Erreur", description: resultat.erreur })
      return
    }
    setOuvert(false)
    notifierEnregistrement({
      titre: "Arrosage noté",
      detail: detailArrosageNote(resultat.plancheNom ?? eau.nom, litres),
      annuler: async () => {
        const annulation = await annulerArrosage(resultat.annulation)
        if (!annulation.ok) throw new Error(annulation.erreur)
      },
    })
  }

  return (
    <Dialog open={ouvert} onOpenChange={ouverture => { if (!enCours) setOuvert(ouverture) }}>
      <DialogTrigger asChild>
        <Button size="sm" className="min-h-11">Noter un arrosage</Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[calc(100dvh-1rem)] overflow-y-auto sm:max-w-[430px]"
        // Échap ferme la saisie seule : la fiche de la planche écoute aussi cette touche.
        onKeyDown={event => event.stopPropagation()}
      >
        <SaisieArrosage
          arrosage={{ litresParM2: eau.litresParM2, surfaceM2: eau.surfaceM2, plancheNom: eau.nom }}
          libelle={[eau.nom, eau.especes].filter(Boolean).join(" · ")}
          enCours={enCours} onNoter={(litres, notes) => { void noter(litres, notes) }} onRetour={() => setOuvert(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

function mentions(eau: EauPlanche): string[] {
  return [
    eau.nonCochee && "Hors de vos tâches : cochez « à irriguer » sur la page Irriguer pour l'y ajouter.",
    eau.niveau !== null && eau.nonCalculees.length > 0 && `Sans calcul sur cette planche : ${eau.nonCalculees.join(", ")}.`,
    eau.niveau !== null && eau.exclues.length > 0 && `Hors arrosage, à votre demande : ${eau.exclues.join(", ")}.`,
    eau.meteoDeRepli && "Planche hors d'une parcelle située : le calcul prend la météo de votre première parcelle.",
  ].filter((mention): mention is string => !!mention)
}

/**
 * Arrosage de la planche ouverte, commun au plan 2D et à la vue 3D : ce qu'il
 * faut apporter, puis les chiffres qui l'expliquent. Rien tant que le calque
 * est éteint, que le plan montre un autre jour ou que la planche est vide.
 */
export function FicheArrosage({ etat, plancheId, peutEcrire, className }: {
  etat: EtatArrosage
  plancheId: string
  peutEcrire: boolean
  className?: string
}) {
  const eau = etat.etat === "pret" ? etat.bilan.planches.get(plancheId) : undefined
  if (!eau || eau.inconnu === "sans-culture") return null
  const calculee = eau.niveau !== null
  const nonSituee = eau.inconnu === "sans-coordonnees"
  const lignes: [string, string][] = [
    ...(eau.deficitMm === null ? [] : [["Manque dans le sol", phraseMm(eau.deficitMm)]] as [string, string][]),
    ...(eau.inconnu === "non-calcule" ? [] : [["Dernier arrosage", phraseDernierArrosage(eau.joursSansEau)]] as [string, string][]),
    ...(eau.pluie ? [
      ["Pluie en 7 jours", phraseMm(eau.pluie.recue7j)],
      ["Pluie prévue", phrasePluieAnnoncee(eau.pluie)],
    ] as [string, string][] : eau.sousAbri ? [["Pluie", "Sous abri, elle n'y tombe pas"]] as [string, string][] : []),
  ]
  return (
    <section aria-label="Arrosage de la planche" className={className}>
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-encre">
        <Goutte etat={etatGoutte(eau)} />
        {titreEau(eau)}
      </h3>
      <p className="mt-1 text-lg font-semibold leading-snug text-encre">
        {eau.niveau ? conduiteEau(eau) : LIBELLES_INCONNU[eau.inconnu ?? "non-calcule"]}
      </p>
      {precisionsEau(eau).map(precision => <p key={precision} className="text-sm text-ardoise">{precision}</p>)}
      {/* Sans type de planche, le conseil ne sait pas si la pluie y tombe : il le dit d'abord. */}
      {eau.typeInconnu && eau.raison && <p className="mt-1 text-sm text-encre">{eau.raison}</p>}

      {lignes.length > 0 && (
        <dl className="mt-2 space-y-1 text-sm">
          {lignes.map(([libelle, valeur]) => (
            <div key={libelle} className="flex justify-between gap-x-3">
              <dt className="shrink-0 text-ardoise">{libelle}</dt>
              <dd className="text-right font-medium tabular-nums text-encre">{valeur}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        {peutEcrire && eau.cultureIds.length > 0 && <NoterArrosage eau={eau} />}
        {eau.inconnu === "non-calcule" && <SuivreArrosage eau={eau} />}
        <Link
          href={nonSituee ? PAGE_CARTE : PAGE_IRRIGUER}
          className="inline-flex min-h-11 items-center gap-1.5 rounded text-sm font-medium text-foret underline underline-offset-2 hover:text-encre"
        >
          {nonSituee ? "Placer la parcelle sur la carte" : "Ouvrir Irriguer"} <ExternalLink aria-hidden="true" className="h-4 w-4 shrink-0" />
        </Link>
      </div>

      {mentions(eau).map(mention => <p key={mention} className="mt-1 text-xs leading-relaxed text-ardoise">{mention}</p>)}
      {calculee && eau.raison && !eau.typeInconnu && (
        <details className="text-xs leading-relaxed text-ardoise">
          <summary className="flex min-h-11 w-fit cursor-pointer items-center font-medium text-foret underline underline-offset-2 hover:text-encre">Détail du calcul</summary>
          <p className="pb-2">{eau.raison}</p>
        </details>
      )}
      {calculee && <SourceOpenMeteo calcul />}
    </section>
  )
}
