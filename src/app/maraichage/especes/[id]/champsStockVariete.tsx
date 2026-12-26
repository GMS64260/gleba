"use client"

/**
 * Section « Graines et plants » du dialogue de variété : caractéristiques de la
 * variété (graines/gramme, prix), puis stock personnel (nombre de graines,
 * poids, plants). Aucune conversion n'est enregistrée entre ces champs ; le
 * repère en grammes est calculé à l'affichage et n'est jamais envoyé à l'API.
 * `items-end` aligne les zones de saisie même si un libellé passe sur deux
 * lignes sur écran étroit.
 */

import { useId } from "react"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { symboleDevise } from "@/lib/format-utils"
import { lireNombreSaisi } from "@/lib/saisie/nombre"
import { grainesParGrammeRetenues } from "@/lib/semences/calcul"
import { LIBELLE_UNITE_PRIX_GRAINE, UNITES_PRIX_GRAINE, valeurGraines } from "@/lib/semences/cout-semis"
import { stockSemencesEffectifG } from "@/lib/semences/stock-effectif"
import type { Devise } from "@/lib/territoires"

export interface ValeursStockVariete {
  nbGrainesG: string
  prixGraine: string
  unitePrixGraine: string
  stockGraines: string
  stockNbGraines: string
  stockPlants: string
}

interface PropsChampsStockVariete {
  valeurs: ValeursStockVariete
  onChange: (champ: keyof ValeursStockVariete, valeur: string) => void
  catalogueVerrouille?: boolean
  especeNom?: string
  devise?: Devise | null
}

/** « Repère : environ 0,11 g (35 graines à 325 graines/g), non enregistré. » ou null. */
function reperePoids(nbGrainesG: string, nbGraines: string, especeNom?: string): string | null {
  const stockNbGraines = parseFloat(nbGraines.replace(",", "."))
  const saisie = parseFloat(nbGrainesG.replace(",", "."))
  const nbGrainesVariete = Number.isNaN(saisie) ? null : saisie
  const grainesParGramme = grainesParGrammeRetenues(nbGrainesVariete, especeNom)
  const { grammes, source } = stockSemencesEffectifG({ stockNbGraines, nbGrainesG: grainesParGramme })
  if (source !== "estime" || grainesParGramme === null) return null
  const g = grammes.toLocaleString("fr-FR", { maximumFractionDigits: 2 })
  const n = stockNbGraines.toLocaleString("fr-FR")
  const gg = grainesParGramme.toLocaleString("fr-FR", { maximumFractionDigits: 2 })
  const origine = nbGrainesVariete === null ? ", valeur indicative de l'espèce" : ""
  return `Repère : environ ${g} g (${n} graine${stockNbGraines > 1 ? "s" : ""} à ${gg} graines/g${origine}), non enregistré.`
}

export function ChampsStockVariete({ valeurs, onChange, catalogueVerrouille = false, especeNom, devise }: PropsChampsStockVariete) {
  const id = useId()
  const repere = reperePoids(valeurs.nbGrainesG, valeurs.stockNbGraines, especeNom)
  // Même lecture du prix que les coûts de production et le stock (FB-X7RLIX).
  const prixAPreciser = catalogueVerrouille ? null : valeurGraines(1, {
    prixGraine: lireNombreSaisi(valeurs.prixGraine),
    unitePrixGraine: valeurs.unitePrixGraine || null,
    nbGrainesG: lireNombreSaisi(valeurs.nbGrainesG),
  }).aPreciser
  return (
    <fieldset className="space-y-4">
      <legend className="text-sm font-medium">Graines et plants</legend>

      <div className="space-y-2">
        <p className="text-xs font-medium">Caractéristiques de la variété</p>
        <fieldset disabled={catalogueVerrouille} className="grid grid-cols-2 items-end gap-4">
          <div>
            <Label htmlFor={`${id}-nbGrainesG`}>Graines/gramme</Label>
            <ChampNombre
              id={`${id}-nbGrainesG`}
              step="0.1"
              min="0"
              value={valeurs.nbGrainesG}
              onChange={(e) => onChange("nbGrainesG", e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor={`${id}-prixGraine`}>Prix des graines{devise && ` (${symboleDevise(devise)})`}</Label>
            <ChampNombre
              id={`${id}-prixGraine`}
              step="0.01"
              min="0"
              value={valeurs.prixGraine}
              onChange={(e) => onChange("prixGraine", e.target.value)}
            />
          </div>
          <div className="col-span-2">
            <Label htmlFor="variete-unite-prix">Unité du prix</Label>
            <Select
              value={valeurs.unitePrixGraine || "__none__"}
              onValueChange={(v) => onChange("unitePrixGraine", v === "__none__" ? "" : v)}
            >
              <SelectTrigger id="variete-unite-prix" aria-describedby={prixAPreciser ? "variete-unite-prix-aide" : undefined}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Non précisée</SelectItem>
                {UNITES_PRIX_GRAINE.map((u) => (
                  <SelectItem key={u} value={u}>{LIBELLE_UNITE_PRIX_GRAINE[u]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {prixAPreciser && (
              <p id="variete-unite-prix-aide" className="mt-1 text-xs text-muted-foreground">
                {prixAPreciser.raison === "unite_prix"
                  ? "Sans unité, le prix est lu au kilo et le coût des semences reste une estimation."
                  : "Indiquez aussi les graines par gramme pour connaître le coût d’un semis au poids."}
              </p>
            )}
          </div>
        </fieldset>
        <p className="text-xs text-muted-foreground">
          Graines/gramme : sert aux calculs de quantité de semences. Prix : valeur de référence des graines, utilisée pour valoriser le stock au poids et estimer le coût des semences.
        </p>
        {catalogueVerrouille && (
          <p className="text-xs text-muted-foreground">
            Variété du catalogue : ses caractéristiques ne sont modifiables que par son auteur. Seuls vos stocks sont enregistrés ici.
          </p>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium">Mon stock</p>
        <div className="grid grid-cols-3 items-end gap-4">
          <div>
            <Label htmlFor={`${id}-stockNbGraines`} title="Mon stock de graines, en nombre de graines">Nombre de graines</Label>
            <ChampNombre entier
              id={`${id}-stockNbGraines`}
              min="0"
              value={valeurs.stockNbGraines}
              onChange={(e) => onChange("stockNbGraines", e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor={`${id}-stockGraines`} title="Mon stock de graines, en grammes">Poids (g)</Label>
            <ChampNombre
              id={`${id}-stockGraines`}
              step="0.1"
              min="0"
              value={valeurs.stockGraines}
              onChange={(e) => onChange("stockGraines", e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor={`${id}-stockPlants`} title="Mes plants, en nombre de plants">Plants</Label>
            <ChampNombre entier
              id={`${id}-stockPlants`}
              min="0"
              value={valeurs.stockPlants}
              onChange={(e) => onChange("stockPlants", e.target.value)}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Renseignez le nombre de graines, le poids, ou les deux. Ils sont indépendants : rien n&apos;est converti automatiquement.
        </p>
        {repere && <p className="text-xs text-muted-foreground">{repere}</p>}
      </div>
    </fieldset>
  )
}
