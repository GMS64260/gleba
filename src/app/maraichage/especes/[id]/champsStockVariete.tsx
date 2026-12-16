"use client"

/**
 * Ligne de stock du dialogue de variété : stock en grammes, nombre de graines
 * et plants. `items-end` aligne les zones de saisie sur la même ligne même si
 * un libellé passe sur deux lignes sur écran étroit.
 */

import { ChampNombre } from "@/components/ui/champ-decimal"
import { Label } from "@/components/ui/label"

export interface ValeursStockVariete {
  stockGraines: string
  stockNbGraines: string
  stockPlants: string
}

interface PropsChampsStockVariete {
  valeurs: ValeursStockVariete
  onChange: (champ: keyof ValeursStockVariete, valeur: string) => void
}

export function ChampsStockVariete({ valeurs, onChange }: PropsChampsStockVariete) {
  return (
    <div className="grid grid-cols-3 items-end gap-4">
      <div>
        <Label title="Mon stock de graines, en grammes">Stock (g)</Label>
        <ChampNombre
          step="0.1"
          min="0"
          value={valeurs.stockGraines}
          onChange={(e) => onChange("stockGraines", e.target.value)}
        />
      </div>
      <div>
        <Label>Nb de graines</Label>
        <ChampNombre entier
          min="0"
          value={valeurs.stockNbGraines}
          onChange={(e) => onChange("stockNbGraines", e.target.value)}
        />
      </div>
      <div>
        <Label>Mes plants</Label>
        <ChampNombre entier
          min="0"
          value={valeurs.stockPlants}
          onChange={(e) => onChange("stockPlants", e.target.value)}
        />
      </div>
    </div>
  )
}
