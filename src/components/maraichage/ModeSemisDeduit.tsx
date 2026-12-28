/**
 * Espèces sans mode de semis au référentiel : ce que Gleba a supposé, dit avant
 * toute commande, avec le geste qui le change.
 */
export function ModeSemisDeduit({ enPlants, enPlace = [] }: { enPlants: string[]; enPlace?: string[] }) {
  if (enPlants.length + enPlace.length === 0) return null
  return (
    <div role="status" className="mb-4 space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <p className="font-semibold">Mode de semis non précisé au référentiel : vérifiez avant de commander</p>
      {enPlants.length > 0 && <p><strong>{enPlants.join(", ")}</strong> : compté en plants à produire, car une plantation est prévue. Pour un semis en place, retirez la date de plantation de la culture.</p>}
      {enPlace.length > 0 && <p><strong>{enPlace.join(", ")}</strong> : compté en semis en place, car aucune plantation n’est prévue. Pour des plants, indiquez une date de plantation sur la culture.</p>}
    </div>
  )
}
