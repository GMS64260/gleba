/**
 * Plantes qui restent d'une année sur l'autre (espèce vivace, ou fiche marquée « vivace (continue) ») et tiennent
 * une planche un jour donné.
 *
 * La règle est celle du bilan de fumure (`fertilisation/sejours.ts`), pas une seconde : une vivace a souvent une
 * fiche par campagne, et il faut savoir laquelle porte la plante, si deux plantations tiennent côte à côte, et que
 * plus rien ne reste après l'arrachage noté sur la dernière fiche. Une annuelle n'en est jamais : sans date de
 * récolte, une salade d'il y a deux ans paraissait encore là.
 */
import type { Prisma } from '@prisma/client'
import { etapeFaiteSurPlanche, jourDe, persiste, sejoursDeLaPlanche, anneeDe } from '@/lib/fertilisation/sejours'

export type PlantesRestees = (plancheId: string, date: Date) => number[]

export async function chargerPlantesRestees(db: Pick<Prisma.TransactionClient, 'planche'>, userId: string, plancheIds: readonly string[]): Promise<PlantesRestees> {
  const ids = [...new Set(plancheIds)]
  if (!ids.length) return () => []
  const planches = await db.planche.findMany({
    where: { userId, id: { in: ids } },
    select: {
      id: true, largeur: true, longueur: true, surface: true,
      cultures: {
        where: { userId },
        select: {
          id: true, annee: true, especeId: true, longueur: true, dateSemis: true, datePlantation: true, dateRecolte: true, finRecolte: true,
          terminee: true, termineeLe: true, semisFait: true, plantationFaite: true, recolteFaite: true, _count: { select: { recoltes: true } }, espece: { select: { vivace: true } },
        },
      },
    },
  })
  const parPlanche = new Map(planches.map((p) => {
    const fiches = p.cultures.map((c) => ({ ...c, etapeFaite: etapeFaiteSurPlanche(c), closeLe: c.termineeLe }))
    return [p.id, { fiches: fiches.filter(persiste), sejours: sejoursDeLaPlanche(fiches, p) }] as const
  }))
  return (plancheId, date) => {
    const jour = jourDe(date), annee = anneeDe(date), lue = parPlanche.get(plancheId)
    if (!lue) return []
    const tient = (c: (typeof lue.fiches)[number], a: number, j: number) => { const p = lue.sejours.get(c.id)?.periode(a); return !!p && p[0] <= j && j <= p[1] }
    // Le bilan compte l'année entière d'une fiche ; un travail d'avant la plantation n'est pas à elle.
    const arrivees = lue.fiches.filter((c) => { const arrivee = c.datePlantation ?? c.dateSemis; return !arrivee || jourDe(arrivee) <= jour })
    const deLAnnee = arrivees.filter((c) => tient(c, annee, jour)), especes = new Set(deLAnnee.map((c) => c.especeId))
    // Tant que la fiche de l'année n'est pas arrivée, la plante est sur celle qui tenait la planche au 31 décembre.
    const veille = jourDe(new Date(Date.UTC(annee - 1, 11, 31)))
    const attendues = new Set(lue.fiches.filter((c) => !arrivees.includes(c) && lue.sejours.get(c.id)?.periode(annee)).map((c) => c.especeId))
    const partie = (c: (typeof lue.fiches)[number]) => c.terminee === 'x' && !(c.termineeLe && jourDe(c.termineeLe) >= jour)
    return [...deLAnnee, ...arrivees.filter((c) => attendues.has(c.especeId) && !especes.has(c.especeId) && !partie(c) && tient(c, annee - 1, veille))].map((c) => c.id)
  }
}
