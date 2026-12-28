/**
 * Coût de semis de chaque culture dont la variété a un prix, par identifiant.
 * Surface et plants sont ceux de l'écran Semences : planche partagée entre
 * cultures simultanées, rangs prêtés par l'itinéraire, densité de l'espèce.
 */
import prisma from '@/lib/prisma'
import { surfaceCultureM2 } from '@/lib/culture-surface'
import { chargerRangsDeRepli, mesurerCulture } from '@/lib/planification'
import { chargerOccupantsPlanches, surfaceOccupeeCulture, type OccupantPlanche } from '@/lib/recolte/prevision-culture'
import { modeDeSemisRetenu } from './calcul'
import { coutSemis, type CoutSemis, type PrixGraines } from './cout-semis'

type CultureASemer = OccupantPlanche & {
  especeId: string
  espece: Parameters<typeof coutSemis>[0]['espece'] & { densite?: number | null }
  itp?: { doseSemis: number | null; nbGrainesPlant: number | null; nbRangs: number | null; espacement: number | null; semainePlantation: number | null } | null
  variete: PrixGraines | null
  planche: { surface: number | null; largeur: number | null; longueur: number | null } | null
  quantite: number | null
  nbRangs: number | null
  espacement: number | null
}

export async function chargerCoutsSemis(userId: string, cultures: readonly CultureASemer[]): Promise<Map<number, CoutSemis>> {
  const avecPrix = cultures.flatMap((c) => (c.variete?.prixGraine ? [{ ...c, variete: c.variete }] : []))
  if (!avecPrix.length) return new Map()
  const [occupants, itpFallback] = await Promise.all([
    chargerOccupantsPlanches(prisma, userId, avecPrix.flatMap((c) => (c.plancheId ? [c.plancheId] : []))),
    chargerRangsDeRepli(userId, [...new Set(avecPrix.map((c) => c.especeId))]),
  ])
  return new Map(avecPrix.map((c): [number, CoutSemis] => {
    const mesure = mesurerCulture({
      especeId: c.especeId, surface: surfaceCultureM2(c), cultureLongueur: c.longueur, cultureQuantite: c.quantite,
      nbRangs: c.nbRangs || c.itp?.nbRangs || null, espacement: c.espacement || c.itp?.espacement || null,
      plancheLargeur: c.planche?.largeur ?? null, plancheLongueur: c.planche?.longueur ?? null,
    }, {
      surfaceRetenue: surfaceOccupeeCulture(c, occupants.get(c.plancheId ?? '') ?? []),
      itpFallback, densiteFallback: new Map<string, number>(c.espece.densite ? [[c.especeId, c.espece.densite]] : []),
    })
    // Espèce officielle : son identifiant est son nom.
    return [c.id, coutSemis({ espece: { ...c.espece, nom: c.espece.nom ?? c.especeId, modeSemis: modeDeSemisRetenu(c.espece.modeSemis, !!c.datePlantation || c.itp?.semainePlantation != null).mode }, itp: c.itp, variete: c.variete, mesure })]
  }))
}
