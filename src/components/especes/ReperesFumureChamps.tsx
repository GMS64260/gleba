"use client"

/**
 * Repères de fumure d'une espèce, dans son formulaire : ce que la culture
 * demande en azote, en phosphore et en potasse (kg/ha), pour le rendement
 * indiqué. Le bilan de la page Fertilisation les lit ; laissés vides, le
 * besoin de l'espèce reste inconnu (jamais nul).
 */

import type { Control, FieldValues, Path } from "react-hook-form"

import { ChampNombre } from "@/components/ui/champ-decimal"
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"

const CHAMPS = [
  ["besoinNKgHa", "Azote, N (kg/ha)", "Ex: 110"],
  ["besoinP2o5KgHa", "Phosphore, P₂O₅ (kg/ha)", "Ex: 30"],
  ["besoinK2oKgHa", "Potasse, K₂O (kg/ha)", "Ex: 160"],
  ["besoinRendementRef", "Pour un rendement de (kg/m²)", "Ex: 5"],
] as const

export function ReperesFumureChamps<T extends FieldValues>({ control }: { control: Control<T> }) {
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">Repères de fumure</legend>
      <p className="text-sm text-muted-foreground">
        Ce que la culture demande pour le rendement indiqué, sur un sol normalement pourvu. Le bilan de la page
        Fertilisation s’en sert ; laissés vides, le besoin de l’espèce reste inconnu.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {CHAMPS.map(([nom, libelle, exemple]) => (
          <FormField
            key={nom}
            control={control}
            name={nom as Path<T>}
            render={({ field }) => (
              <FormItem>
                <FormLabel>{libelle}</FormLabel>
                <FormControl>
                  <ChampNombre
                    step="0.1"
                    placeholder={exemple}
                    {...field}
                    value={field.value ?? ""}
                    onChange={(e) => field.onChange(e.target.value ? parseFloat(e.target.value) : null)}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        ))}
      </div>
    </fieldset>
  )
}
