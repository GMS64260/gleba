/**
 * Les règles des séjours réécrites à part, jour par jour.
 *
 * `sejours.ts` découpe l'année en tranches ; ici, chaque jour décide seul de qui
 * tient sa place sur la planche, à partir des règles telles qu'elles sont écrites
 * en tête de `sejours.ts`. Les deux doivent donner la même part de l'année, sur
 * des planches où tout est mêlé : trois espèces, toutes les marques, fiches sans
 * date, sans année, sans longueur, planches aux dimensions incomplètes.
 *
 * D'après la vérification du relecteur de la cinquième passe (2027-01-01), qui a
 * trouvé ainsi un défaut qu'aucun scénario ne montrait.
 */
import { expect, it } from "vitest"
import { tireur } from "./__tests__/tirage"
import { sejoursDeLaPlanche, type FicheDePlanche } from "./sejours"

const hasard = tireur(424242)
const MS = 86_400_000
const rang = (annee: number, mois: number, jour: number) => Math.floor(Date.UTC(annee, mois, jour) / MS)
const rangDe = (d: Date | null | undefined) => (d ? Math.floor(d.getTime() / MS) : null)
const anneeDe = (r: number) => new Date(r * MS).getUTCFullYear()
const premier = (annee: number) => rang(annee, 0, 1)
const dernier = (annee: number) => premier(annee + 1) - 1

const ESPECES = ["fraisier", "rhubarbe", "persil"]
const PLEINE = { largeur: 1, longueur: 100, surface: 100 }
const PLANCHES = [PLEINE, PLEINE, PLEINE, { largeur: 1, longueur: null, surface: null }, { largeur: null, longueur: null, surface: 100 }]

const reste = (c: FicheDePlanche) => c.espece?.vivace === true || c.terminee === "v"
const plantee = (c: FicheDePlanche) => rangDe(c.datePlantation)
const close = (c: FicheDePlanche) => (c.terminee === "x" ? rangDe(c.closeLe) : null)
const campagne = (c: FicheDePlanche) => { const p = plantee(c); return c.annee ?? (p === null ? null : anneeDe(p)) }
/** Datée d'après sa propre clôture. */
const dateApresCloture = (c: FicheDePlanche) => { const [p, z] = [plantee(c), close(c)]; return p !== null && z !== null && p > z }
const aExiste = (c: FicheDePlanche) => c.terminee !== "NS" && campagne(c) !== null && !(!c.etapeFaite && dateApresCloture(c))

/** Dernier jour de l'année où la fiche est là, d'après les règles écrites ; `null` : absente cette année-là. */
function dernierJourLa(fiches: readonly FicheDePlanche[], c: FicheDePlanche, annee: number): number | null {
  const sienne = campagne(c)
  if (!aExiste(c) || sienne === null || annee < sienne) return null
  const saSeuleCampagne = annee === sienne ? dernier(annee) : null
  const autres = fiches.filter((o) => o !== c && o.especeId === c.especeId && aExiste(o))
  // Une annuelle, ou une fiche close sans date ni étape : l'année qu'elle déclare, pas plus.
  if (!reste(c) || (c.terminee === "x" && !c.etapeFaite && plantee(c) === null)) return saSeuleCampagne
  // « Vivace (continue) » : jusqu'à la fiche suivante, si elle a vraiment été là l'année qu'elle porte.
  if (c.terminee === "v") return autres.some((o) => campagne(o)! > sienne && campagne(o)! <= annee && dernierJourLa(fiches, o, campagne(o)!) !== null) ? null : dernier(annee)
  if (c.terminee !== "x") return dernier(annee)
  const z = close(c)
  if (z === null || anneeDe(z) < sienne) return saSeuleCampagne
  if (annee !== anneeDe(z)) return annee < anneeDe(z) ? dernier(annee) : null
  // L'année de la clôture : au bout si c'est une fiche de l'année, suivie d'une autre, sans replantation entre-temps.
  const replantee = autres.some((o) => campagne(o) === annee && (plantee(o) ?? -Infinity) > z && !dateApresCloture(o))
  if (sienne === annee && autres.some((o) => campagne(o) === annee + 1) && !replantee) return dernier(annee)
  return z - premier(annee) + 1 > 14 ? z : null
}

/** Nombre de jours de l'année où chaque fiche tient sa place. */
function joursTenus(fiches: readonly FicheDePlanche[], planche: (typeof PLANCHES)[number], annee: number): Map<number, number> {
  const fins = new Map(fiches.map((c) => [c.id, dernierJourLa(fiches, c, annee)]))
  const aSaLongueur = (c: FicheDePlanche) => c.longueur !== null && planche.largeur !== null
  const longueur = (c: FicheDePlanche) => (aSaLongueur(c) ? c.longueur! : 0)
  const ordre = (a: FicheDePlanche, b: FicheDePlanche) =>
    campagne(b)! - campagne(a)! || longueur(b) - longueur(a) || (plantee(b) ?? 0) - (plantee(a) ?? 0) || fins.get(b.id)! - fins.get(a.id)! || b.id - a.id
  const jours = new Map<number, number>()
  for (let j = premier(annee); j <= dernier(annee); j++) {
    const presentes = fiches.filter((c) => (fins.get(c.id) ?? -Infinity) >= j).sort(ordre)
    // Plantée dans l'année, une plante ne prend de place aux autres espèces qu'à partir de ce jour.
    const dejaLa = (c: FicheDePlanche) => { const p = plantee(c); return !(p !== null && p <= fins.get(c.id)! && p > j) }
    for (const espece of ESPECES) {
      const prise = ESPECES.filter((autre) => autre !== espece).reduce((somme, autre) =>
        somme + Math.max(0, ...presentes.filter((c) => c.especeId === autre && reste(c) && aSaLongueur(c) && dejaLa(c)).map(longueur)), 0)
      const gardees: FicheDePlanche[] = []
      for (const c of presentes.filter((o) => o.especeId === espece)) {
        const memePlante = gardees.some((g) => plantee(g) !== null && plantee(g) === plantee(c) && campagne(g) !== campagne(c))
        const cotesACotes = gardees.every(aSaLongueur) && (planche.surface === null
          || gardees.reduce((somme, g) => somme + longueur(g), longueur(c)) <= Math.max(0, planche.surface - prise) * 1.01)
        const tient = gardees.length === 0 || !reste(c)
          || (!memePlante && (aSaLongueur(c) ? cotesACotes : gardees.every((g) => campagne(g) === campagne(c))))
        if (!tient) continue
        gardees.push(c)
        jours.set(c.id, (jours.get(c.id) ?? 0) + 1)
      }
    }
  }
  return jours
}

it("la part de l'année de chaque fiche vaut le compte de ses jours, refait à part", () => {
  const fautes: string[] = []
  let pleines = 0
  for (let i = 0; i < 2500; i++) {
    const planche = PLANCHES[hasard(PLANCHES.length)]
    const fiches = Array.from({ length: 2 + hasard(6) }, (_, n): FicheDePlanche => {
      const annee = 2021 + hasard(6), especeId = ["fraisier", ...ESPECES][hasard(4)], terminee = [null, null, "x", "x", "x", "v", "v", "NS"][hasard(8)]
      const plantation = hasard(9) === 0 ? null : hasard(7) === 0 ? rang(2021, 2, 15) : rang(annee, hasard(12), 1 + hasard(28))
      return {
        id: n + 1, especeId, annee: plantation !== null && hasard(12) === 0 ? null : annee, longueur: [null, 20, 33, 50, 67, 100][hasard(6)],
        etapeFaite: hasard(4) > 0, terminee, espece: { vivace: especeId !== "persil" },
        closeLe: terminee ? new Date(rang(annee + hasard(4) - (hasard(8) === 0 ? 1 : 0), hasard(12), 1 + hasard(28)) * MS) : null,
        dateSemis: null, datePlantation: plantation === null ? null : new Date(plantation * MS), dateRecolte: null, finRecolte: null,
      }
    })
    const annee = 2021 + hasard(8), sejours = sejoursDeLaPlanche(fiches, planche), jours = joursTenus(fiches, planche, annee)
    for (const c of fiches) {
      if (!reste(c)) continue
      const attendue = (jours.get(c.id) ?? 0) / (premier(annee + 1) - premier(annee)), obtenue = sejours.get(c.id)?.part(annee) ?? 0
      if (attendue > 0) pleines++
      if (Math.abs(attendue - obtenue) > 1e-9) {
        fautes.push(`${annee}, ${c.especeId} ${c.annee} : ${obtenue.toFixed(3)} au lieu de ${attendue.toFixed(3)} (${fiches.map((o) => `${o.especeId} ${o.annee ?? "sans année"}, ${o.longueur ?? "-"} m, ${o.terminee ?? "ouverte"}`).join(" | ")})`)
      }
    }
  }
  expect([fautes.length, fautes.slice(0, 3)]).toEqual([0, []])
  // Assez de fiches qui comptent pour que l'égalité prouve quelque chose.
  expect(pleines).toBeGreaterThan(1500)
})
