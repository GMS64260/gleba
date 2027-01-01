import { describe, expect, it } from "vitest"
import { compteEn, sejoursDeLaPlanche, surfaceEnCampagne, type FicheDePlanche } from "./sejours"
import { tireur } from "./__tests__/tirage"

const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const rang = (iso: string) => Math.floor(jour(iso).getTime() / 86_400_000)
const fiche = (extra: Partial<FicheDePlanche> = {}): FicheDePlanche => ({
  id: 1, annee: 2026, especeId: "tomate", longueur: null, etapeFaite: true, closeLe: null,
  dateSemis: null, datePlantation: jour("2026-05-10"), dateRecolte: jour("2026-07-15"), finRecolte: jour("2026-09-30"), terminee: null,
  espece: { vivace: false }, ...extra,
})
const fraisier = (annee: number, extra: Partial<FicheDePlanche> = {}) =>
  fiche({ id: annee, annee, especeId: "fraisier", espece: { vivace: true }, datePlantation: jour(`${annee}-03-01`), dateRecolte: jour(`${annee}-06-01`), finRecolte: jour(`${annee}-06-30`), ...extra })
const PLANCHE = { largeur: 1, longueur: 100, surface: 100 }
/** Campagnes, de 2023 à 2027, où chaque fiche compte. */
const campagnes = (fiches: FicheDePlanche[]) => {
  const sejours = sejoursDeLaPlanche(fiches, PLANCHE)
  return Object.fromEntries(fiches.map((c) => [c.id, [2023, 2024, 2025, 2026, 2027].filter((a) => compteEn(sejours.get(c.id), a))]))
}
const part = (c: FicheDePlanche, annee: number, autres: FicheDePlanche[] = []) => Math.round(sejoursDeLaPlanche([c, ...autres], PLANCHE).get(c.id)!.part(annee) * 1000) / 1000
const surface = (c: FicheDePlanche, fiches: FicheDePlanche[], annee: number) => {
  const m2 = surfaceEnCampagne(c, fiches, sejoursDeLaPlanche(fiches, PLANCHE), PLANCHE, annee)
  return m2 === null ? null : Math.round(m2 * 10) / 10
}

describe("campagnes où une fiche compte", () => {
  it("une annuelle compte pour sa campagne, une fiche « non significative » ou sans année ni date pour aucune", () => {
    expect(campagnes([fiche(), fiche({ id: 2, terminee: "NS" }), fiche({ id: 3, annee: null, datePlantation: null })])).toEqual({ 1: [2026], 2: [], 3: [] })
  })

  it("une vivace en place compte chaque année depuis la sienne", () => {
    expect(campagnes([fraisier(2024)])).toEqual({ 2024: [2024, 2025, 2026, 2027] })
  })

  it("« vivace (continue) » garde en place une espèce qui n'est pas marquée vivace", () => {
    const persil = fiche({ annee: 2024, especeId: "persil", datePlantation: jour("2024-04-01"), dateRecolte: jour("2024-06-01"), finRecolte: jour("2024-10-30"), terminee: "v", closeLe: jour("2024-11-15") })
    expect(campagnes([persil])[1]).toEqual([2024, 2025, 2026, 2027])
  })
})

describe("fiche close : a-t-elle été mise en place ?", () => {
  it("oui avec une étape faite, une récolte pesée, ou une date de mise en place atteinte avant la clôture", () => {
    // Plantation jamais cochée, mais datée d'avant la clôture : un oubli de cocher, pas une culture fantôme.
    expect(campagnes([fraisier(2023, { etapeFaite: false, terminee: "x", closeLe: jour("2026-11-30") })])[2023]).toEqual([2023, 2024, 2025, 2026])
    expect(campagnes([fiche({ etapeFaite: false, terminee: "x", closeLe: jour("2026-10-15") })])[1]).toEqual([2026])
  })

  it("non quand rien n'est fait et que la date n'a jamais été atteinte : elle ne compte nulle part", () => {
    // Prévue pour mai, abandonnée en mars.
    expect(campagnes([fiche({ etapeFaite: false, terminee: "x", closeLe: jour("2026-03-01") })])[1]).toEqual([])
    expect(campagnes([fraisier(2025, { etapeFaite: false, terminee: "x", closeLe: jour("2025-02-01") })])[2025]).toEqual([])
    // Une étape faite suffit, même close avant la date prévue.
    expect(campagnes([fiche({ terminee: "x", closeLe: jour("2026-03-01") })])[1]).toEqual([2026])
  })

  it("close sans aucune date ni étape (un historique saisi pour la rotation), elle garde la campagne qu'elle déclare, sans plus", () => {
    const sansDate = { etapeFaite: false, datePlantation: null, dateRecolte: null, finRecolte: null, terminee: "x", closeLe: jour("2026-03-10") }
    expect(campagnes([fiche({ annee: 2024, ...sansDate })])[1]).toEqual([2024])
    // Une vivace dans le même cas ne s'étend pas aux années suivantes : rien ne dit qu'elle a été plantée.
    expect(campagnes([fraisier(2024, sansDate)])[2024]).toEqual([2024])
  })
})

describe("clôture d'une vivace", () => {
  it("compte en entier jusqu'à l'année d'avant, puis au prorata des jours restés", () => {
    const arrache = fraisier(2023, { terminee: "x", closeLe: jour("2026-04-15") })
    expect(campagnes([arrache])[2023]).toEqual([2023, 2024, 2025, 2026])
    // 105 jours sur 365 : l'arrachage d'avril avant une culture d'été ne coûte pas une année de fumure.
    expect([part(arrache, 2025), part(arrache, 2026), part(arrache, 2027)]).toEqual([1, 0.288, 0])
    expect(part(fraisier(2023, { terminee: "x", closeLe: jour("2024-12-31") }), 2024)).toBe(1)
    // Année bissextile : 366 jours.
    expect(part(fraisier(2023, { terminee: "x", closeLe: jour("2024-07-01") }), 2024)).toBe(0.5)
  })

  it("close dans les deux premières semaines de l'année, elle n'en a rien demandé", () => {
    expect(campagnes([fraisier(2023, { terminee: "x", closeLe: jour("2026-01-14") })])[2023]).toEqual([2023, 2024, 2025])
    expect(campagnes([fraisier(2023, { terminee: "x", closeLe: jour("2026-01-15") })])[2023]).toEqual([2023, 2024, 2025, 2026])
    // Une clôture de la nuit du 31 décembre ne crée pas une campagne, quel que soit le fuseau.
    expect(campagnes([fraisier(2023, { terminee: "x", closeLe: new Date("2025-12-31T23:30:00.000Z") })])[2023]).toEqual([2023, 2024, 2025])
  })

  it("arrachée l'année de sa propre fiche, elle compte au prorata aussi ; close sans date, ou avant sa campagne, elle garde son année", () => {
    // Une fiche par campagne, celle de l'année arrachée le 15 avril : 105 jours, pas l'année entière.
    expect(part(fraisier(2026, { terminee: "x", closeLe: jour("2026-04-15") }), 2026)).toBe(0.288)
    const avantPlantation = fraisier(2026, { datePlantation: jour("2026-09-01"), terminee: "x", closeLe: jour("2026-02-01") })
    expect([campagnes([avantPlantation])[2026], part(avantPlantation, 2026)]).toEqual([[2026], 0.088])
    expect(surface(avantPlantation, [avantPlantation], 2026)).toBe(100)
    expect(campagnes([fraisier(2024, { terminee: "x", closeLe: null })])[2024]).toEqual([2024])
    expect(part(fraisier(2026, { terminee: "x", closeLe: jour("2025-06-01") }), 2026)).toBe(1)
  })

  it("une fiche de campagne close quand la suivante existe n'est pas un arrachage : la plante va au bout de l'année", () => {
    // Fiche 2025 close le 15 novembre, fiche 2026 créée : 2025 compte en entier, 2026 revient à la nouvelle fiche.
    const fiches = [fraisier(2025, { terminee: "x", closeLe: jour("2025-11-15") }), fraisier(2026)]
    expect([part(fiches[0], 2025, [fiches[1]]), part(fiches[0], 2026, [fiches[1]]), part(fiches[1], 2026, [fiches[0]])]).toEqual([1, 0, 1])
  })
})

describe("une fiche par campagne : relais, ou deux plantations ?", () => {
  it("la fiche plus récente tient la place de la précédente quand elles ne tiennent pas côte à côte : une plante, une fumure par an", () => {
    expect(campagnes([fraisier(2024), fraisier(2025), fraisier(2026)])).toEqual({ 2024: [2024], 2025: [2025], 2026: [2026, 2027] })
    // Longueur remplie par le formulaire sur toute la planche : même lecture.
    expect(campagnes([fraisier(2024, { longueur: 100 }), fraisier(2025, { longueur: 100 })])).toEqual({ 2024: [2024], 2025: [2025, 2026, 2027] })
    // La fiche remplacée, close plus tard, ne revient pas.
    expect(campagnes([fraisier(2024, { terminee: "x", closeLe: jour("2026-12-30") }), fraisier(2026)])).toEqual({ 2024: [2024, 2025], 2026: [2026, 2027] })
    expect(campagnes([fraisier(2025, { terminee: "v", closeLe: jour("2025-11-15") }), fraisier(2026)])).toEqual({ 2025: [2025], 2026: [2026, 2027] })
  })

  it("50 m une année, les 50 m restants la suivante : deux plantations, les deux comptent", () => {
    const fiches = [fraisier(2024, { longueur: 50 }), fraisier(2025, { longueur: 50 })]
    expect(campagnes(fiches)).toEqual({ 2024: [2024, 2025, 2026, 2027], 2025: [2025, 2026, 2027] })
    expect(fiches.map((c) => surface(c, fiches, 2026))).toEqual([50, 50])
  })

  it("à la troisième qui ne tient plus, c'est la plus ancienne qui cède", () => {
    const fiches = [fraisier(2023, { longueur: 50 }), fraisier(2024, { longueur: 50 }), fraisier(2025, { longueur: 50 })]
    expect(campagnes(fiches)).toEqual({ 2023: [2023, 2024], 2024: [2024, 2025, 2026, 2027], 2025: [2025, 2026, 2027] })
  })

  it("la variété ne décide rien : vide sur une fiche, renseignée sur l'autre, c'est la même plante", () => {
    // `varieteId` n'entre pas dans la lecture ; seules l'espèce et la place comptent.
    expect(campagnes([fraisier(2025, { longueur: 100 }), fraisier(2026, { longueur: 100 })])).toEqual({ 2025: [2025], 2026: [2026, 2027] })
  })

  it("une autre espèce ne relaie rien ; une fiche jamais mise en place non plus", () => {
    const rhubarbe = fraisier(2026, { id: 99, especeId: "rhubarbe" })
    expect(campagnes([fraisier(2024), rhubarbe])[2024]).toEqual([2024, 2025, 2026, 2027])
    const abandonnee = fraisier(2025, { etapeFaite: false, terminee: "x", closeLe: jour("2025-02-01") })
    expect(campagnes([fraisier(2024), abandonnee])).toEqual({ 2024: [2024, 2025, 2026, 2027], 2025: [] })
  })

  it("une fiche ouverte reprend sa place quand celle qui l'avait remplacée est close : une plante, une fumure par an", () => {
    // Fraisier de 2024 resté ouvert ; fiche 2025 close en novembre sans étape cochée (sa date était atteinte).
    const fiches = [fraisier(2024), fraisier(2025, { etapeFaite: false, terminee: "x", closeLe: jour("2025-11-15") })]
    const parts = (annee: number) => fiches.map((c) => part(c, annee, fiches.filter((o) => o !== c)))
    // 2025 : la fiche de l'année jusqu'au 15 novembre, puis l'ancienne ; 2026 : l'ancienne seule.
    expect([parts(2024), parts(2025), parts(2026)]).toEqual([[1, 0], [0.126, 0.874], [1, 0]])
    // Même lecture quand la fiche close est celle d'une plante arrachée au printemps.
    const arrachee = [fraisier(2024), fraisier(2026, { terminee: "x", closeLe: jour("2026-04-15") })]
    expect(arrachee.map((c) => part(c, 2026, arrachee.filter((o) => o !== c)))).toEqual([0.712, 0.288])
  })

  it("une fiche « vivace (continue) » d'une espèce annuelle cède la place à la fiche de l'année suivante", () => {
    const persil = (annee: number, extra: Partial<FicheDePlanche> = {}) => fiche({ id: annee, annee, especeId: "persil", longueur: 100, datePlantation: jour(`${annee}-04-01`), dateRecolte: jour(`${annee}-06-01`), finRecolte: jour(`${annee}-10-30`), ...extra })
    const fiches = [persil(2024, { terminee: "v", closeLe: jour("2024-11-15") }), persil(2025)]
    // Pour de bon : la fiche de 2025 finie, celle de 2024 ne revient pas.
    expect(campagnes(fiches)).toEqual({ 2024: [2024], 2025: [2025] })
  })

  it("« vivace (continue) » passe la main à la fiche suivante, quelle que soit la place, et ne revient pas après l'arrachage", () => {
    const v = (annee: number, longueur: number) => fraisier(annee, { longueur, terminee: "v", closeLe: jour(`${annee}-11-15`) })
    // Une fiche par an sur 5 m : une plante, pas trois côte à côte.
    expect(campagnes([v(2024, 5), v(2025, 5), fraisier(2026, { longueur: 5 })])).toEqual({ 2024: [2024], 2025: [2025], 2026: [2026, 2027] })
    // La dernière fiche terminée à l'arrachage : plus rien ensuite, là où une fiche restée ouverte reviendrait.
    const arrachee = fraisier(2025, { longueur: 100, terminee: "x", closeLe: jour("2025-07-15") })
    expect(campagnes([v(2024, 100), arrachee])).toEqual({ 2024: [2024], 2025: [2025] })
    expect(campagnes([fraisier(2024, { longueur: 100 }), arrachee])[2024]).toEqual([2024, 2025, 2026, 2027])
    // Une fiche par an pendant vingt ans se lit sans attendre.
    const longue = Array.from({ length: 20 }, (_, n) => v(2005 + n, 3))
    expect(campagnes([...longue, fraisier(2025, { longueur: 3 })])).toMatchObject({ 2023: [2023], 2024: [2024], 2025: [2025, 2026, 2027] })
  })

  it("même date de mise en place recopiée d'une fiche à l'autre : la même plante, quelle que soit la place", () => {
    const recopiee = { datePlantation: jour("2025-03-01"), longueur: 50 }
    const fiches = [fraisier(2025, recopiee), fraisier(2026, recopiee)]
    expect(campagnes(fiches)).toEqual({ 2025: [2025], 2026: [2026, 2027] })
  })

  it("une fiche close ne garde pas sa place : la moitié restée en terre compte toujours", () => {
    // 50 m de 2023 en place ; 50 m de 2024 arrachés en octobre 2024 ; 50 m replantés en 2025.
    const fiches = [fraisier(2023, { longueur: 50 }), fraisier(2024, { longueur: 50, terminee: "x", closeLe: jour("2024-10-15") }), fraisier(2025, { longueur: 50 })]
    expect(campagnes(fiches)).toEqual({ 2023: [2023, 2024, 2025, 2026, 2027], 2024: [2024], 2025: [2025, 2026, 2027] })
  })

  it("une autre espèce à longueur propre prend sa place avant de laisser le reste", () => {
    // 50 m de rhubarbe : il ne reste que 50 m, les deux fiches de fraisiers de 50 m sont la même plante.
    const rhubarbe = fraisier(2024, { id: 9, especeId: "rhubarbe", longueur: 50 })
    const fiches = [rhubarbe, fraisier(2025, { longueur: 50 }), fraisier(2026, { longueur: 50 })]
    expect(campagnes(fiches)).toMatchObject({ 2025: [2025], 2026: [2026, 2027] })
  })

  it("les surfaces enregistrées sont arrondies : deux moitiés qui dépassent d'un rien tiennent côte à côte", () => {
    const petite = { largeur: 0.75, longueur: 12.35, surface: 9.26 }
    const fiches = [fraisier(2024, { longueur: 6.17 }), fraisier(2025, { longueur: 6.18 })]
    const sejours = sejoursDeLaPlanche(fiches, petite)
    expect(fiches.map((c) => compteEn(sejours.get(c.id), 2026))).toEqual([true, true])
  })

  it("sans largeur de planche, une longueur ne dit aucune surface : la plus récente tient la place ; avec la largeur seule, deux longueurs comptent", () => {
    const fiches = [fraisier(2024, { longueur: 50 }), fraisier(2025, { longueur: 50 })]
    const lire = (planche: object) => { const sejours = sejoursDeLaPlanche(fiches, planche); return fiches.map((c) => compteEn(sejours.get(c.id), 2026)) }
    expect(lire({})).toEqual([false, true])
    // Ni longueur ni surface de planche : on ne peut pas dire qu'elles se gênent.
    expect(lire({ largeur: 1 })).toEqual([true, true])
  })
})

describe("terminer l'ancienne fiche d'une plante sur une partie de la planche", () => {
  const parts = (fiches: FicheDePlanche[], annee: number) => fiches.map((c) => part(c, annee, fiches.filter((o) => o !== c)))

  it("terminée en février quand la nouvelle est créée, elle compte pour les jours restés, pas pour une seconde année", () => {
    // 50 m de fraisiers sur 100, une fiche par an : 51 jours de 2026 pour l'ancienne fiche.
    const fiches = [fraisier(2025, { longueur: 50, terminee: "x", closeLe: jour("2026-02-20") }), fraisier(2026, { longueur: 50 })]
    expect([parts(fiches, 2025), parts(fiches, 2026), parts(fiches, 2027)]).toEqual([[1, 0], [0.14, 1], [0, 1]])
    // Dans les deux premières semaines de l'année, rien du tout.
    expect(parts([fraisier(2025, { longueur: 50, terminee: "x", closeLe: jour("2026-01-10") }), fraisier(2026, { longueur: 50 })], 2026)).toEqual([0, 1])
  })

  it("terminer d'un coup les vieilles fiches corrige l'année en cours, comme l'écran le conseille", () => {
    const vieilles = (closeLe: string | null) => [2024, 2025, 2026].map((a) => fraisier(a, { longueur: 3, ...(closeLe ? { terminee: "x", closeLe: jour(closeLe) } : {}) }))
    const nouvelle = fraisier(2027, { longueur: 3 })
    expect(parts([...vieilles(null), nouvelle], 2027)).toEqual([1, 1, 1, 1])
    expect(parts([...vieilles("2027-01-05"), nouvelle], 2027)).toEqual([0, 0, 0, 1])
    expect(parts([...vieilles("2027-02-01"), nouvelle], 2027)).toEqual([0.088, 0.088, 0.088, 1])
  })

  it("un vieux rang arraché en avril à côté d'un rang plus récent compte ses 105 jours, avec ou sans fiche l'année suivante", () => {
    const vieux = (closeLe: string) => fraisier(2023, { longueur: 50, terminee: "x", closeLe: jour(closeLe) })
    expect(parts([vieux("2026-04-15"), fraisier(2025, { longueur: 50 })], 2026)).toEqual([0.288, 1])
    // La fiche de 2026 est la suite de celle de 2025, pas du vieux rang.
    const fiches = [vieux("2025-04-15"), fraisier(2025, { longueur: 50, terminee: "x", closeLe: jour("2025-11-20") }), fraisier(2026, { longueur: 50 })]
    expect(parts(fiches, 2025)).toEqual([0.288, 1, 0])
  })

  it("terminée après la récolte, la fiche suivante déjà créée pour l'année d'après : la plante va au bout de l'année", () => {
    expect(parts([fraisier(2025, { longueur: 50, terminee: "x", closeLe: jour("2025-07-10") }), fraisier(2026, { longueur: 50 })], 2025)).toEqual([1, 0])
  })
})

describe("deux fiches de la même plante la même année", () => {
  const lire = (fiches: FicheDePlanche[]) => fiches.map((c) => [part(c, 2025, fiches.filter((o) => o !== c)), surface(c, fiches, 2025)])

  it("une fiche sans longueur prend le reste de la planche, quel que soit l'ordre de saisie", () => {
    const de50m = { longueur: 50 }
    expect(lire([fraisier(2025, { id: 1 }), fraisier(2025, { id: 2, ...de50m })])).toEqual([[1, 50], [1, 50]])
    expect(lire([fraisier(2025, { id: 2 }), fraisier(2025, { id: 1, ...de50m })])).toEqual([[1, 50], [1, 50]])
  })

  it("quand elles dépassent ensemble la planche (longueur remplie d'office par le formulaire), la plus longue tient la place, quel que soit l'ordre", () => {
    expect(lire([fraisier(2025, { id: 1, longueur: 100 }), fraisier(2025, { id: 2, longueur: 50 })])).toEqual([[1, 100], [0, 50]])
    expect(lire([fraisier(2025, { id: 2, longueur: 100 }), fraisier(2025, { id: 1, longueur: 50 })])).toEqual([[1, 100], [0, 50]])
  })

  it("deux fiches sans longueur (deux variétés) se partagent la planche", () => {
    expect(lire([fraisier(2025, { id: 1 }), fraisier(2025, { id: 2 })])).toEqual([[1, 50], [1, 50]])
  })
})

describe("tirages au sort : plusieurs fiches d'une même vivace", () => {
  const hasard = tireur(2027)
  const tirer = () => Array.from({ length: 2 + hasard(4) }, (_, rangDeFiche) => {
    const annee = 2022 + hasard(5), close = hasard(2) === 0
    return fraisier(annee, {
      id: rangDeFiche + 1, longueur: [null, 20, 50, 100][hasard(4)], datePlantation: jour(`${annee}-0${1 + hasard(9)}-${10 + hasard(18)}`),
      ...(close ? { terminee: "x", closeLe: new Date(Date.UTC(annee + hasard(4), hasard(12), 1 + hasard(28), 9)) } : {}),
    })
  })
  /** m² demandés par l'espèce pendant l'année, au prorata de la présence. */
  const demande = (fiches: FicheDePlanche[], annee: number) => {
    const sejours = sejoursDeLaPlanche(fiches, PLANCHE)
    return fiches.reduce((somme, c) => somme + (surfaceEnCampagne(c, fiches, sejours, PLANCHE, annee) ?? 0) * sejours.get(c.id)!.part(annee), 0)
  }

  it("l'ordre de saisie ne change pas ce que la planche demande", () => {
    const fautes: string[] = []
    for (let i = 0; i < 4000; i++) {
      const fiches = tirer(), inverse = fiches.map((c) => ({ ...c, id: 100 - c.id }))
      for (const annee of [2023, 2025, 2027]) {
        const [a, b] = [demande(fiches, annee), demande(inverse, annee)]
        if (Math.abs(a - b) > 1e-6) fautes.push(`${i} en ${annee} : ${a} contre ${b} (${fiches.map((c) => `${c.annee}:${c.longueur}`).join(", ")})`)
      }
    }
    expect([fautes.length, fautes.slice(0, 4)]).toEqual([0, []])
  })

  it("l'année où elle est terminée, une fiche ne compte pas plus que ses jours, sauf si celle de l'année suivante en est la suite", () => {
    const fautes: string[] = []
    for (let i = 0; i < 8000; i++) {
      const fiches = tirer(), sejours = sejoursDeLaPlanche(fiches, PLANCHE)
      for (const c of fiches) {
        if (!c.closeLe) continue
        const annee = c.closeLe.getFullYear()
        if (annee < c.annee!) continue
        // Une fiche close dans son année, suivie d'une fiche l'année d'après et que rien n'a remplacée entre-temps.
        const replantee = fiches.some((o) => o !== c && o.annee === annee && o.datePlantation! > new Date(c.closeLe!.getTime() - 9 * 3_600_000) && !(o.closeLe && o.closeLe < o.datePlantation!))
        if (c.annee === annee && fiches.some((o) => o.annee === annee + 1) && !replantee) continue
        const jours = Math.floor(Date.UTC(annee, c.closeLe.getMonth(), c.closeLe.getDate()) / 86_400_000) - Math.floor(Date.UTC(annee, 0, 1) / 86_400_000) + 1
        const compte = sejours.get(c.id)!.part(annee)
        if (compte > jours / 365 + 1e-9) fautes.push(`${i} fiche ${c.annee} close le ${c.closeLe.toISOString().slice(0, 10)} : ${compte}`)
      }
    }
    expect([fautes.length, fautes.slice(0, 4)]).toEqual([0, []])
  })
})

describe("jours sur la planche", () => {
  it("une annuelle sans date de fin est supposée là six mois, ou jusqu'à la culture de la campagne suivante, jamais jusqu'à une culture associée", () => {
    const sansFin = fiche({ dateRecolte: null, finRecolte: null })
    const radis = fiche({ id: 2, especeId: "radis", datePlantation: null, dateSemis: jour("2026-05-15"), dateRecolte: jour("2026-06-10"), finRecolte: jour("2026-06-15") })
    const suivante = fiche({ id: 3, annee: 2027, datePlantation: jour("2026-10-20"), dateRecolte: jour("2027-06-20"), finRecolte: null })
    expect(sejoursDeLaPlanche([sansFin, radis]).get(1)).toMatchObject({ debut: rang("2026-05-10"), fin: rang("2026-11-06"), finSupposee: true })
    // Bornée par la culture suivante, sa fin est connue : c'est cette culture qui la remplace.
    expect(sejoursDeLaPlanche([sansFin, radis, suivante]).get(1)).toMatchObject({ fin: rang("2026-10-19"), finSupposee: false })
    expect(sejoursDeLaPlanche([fiche()]).get(1)).toMatchObject({ fin: rang("2026-09-30"), finSupposee: false })
  })

  it("une vivace remplacée ne tient plus la planche, et celle qui la remplace n'y est pas avant sa campagne", () => {
    // Date de plantation recopiée d'une fiche à l'autre : la même place n'est pas occupée deux fois.
    const recopiee = { datePlantation: jour("2024-03-01") }
    const sejours = sejoursDeLaPlanche([fraisier(2024, recopiee), fraisier(2025, recopiee), fraisier(2026, recopiee)], PLANCHE)
    const jours = (fiche: number, annee: number) => sejours.get(fiche)!.periode(annee)
    expect([jours(2024, 2024), jours(2024, 2025), jours(2025, 2024), jours(2025, 2025), jours(2026, 2026)]).toEqual([
      [rang("2024-03-01"), rang("2024-12-31")], null, null, [rang("2025-01-01"), rang("2025-12-31")], [rang("2026-01-01"), rang("2026-12-31")],
    ])
  })

  it("une vivace close est là jusqu'au jour de sa clôture, plantée dans l'année à partir de sa plantation", () => {
    const arrachee = sejoursDeLaPlanche([fraisier(2023, { terminee: "x", closeLe: jour("2026-04-15") })], PLANCHE).get(2023)!
    expect([arrachee.periode(2023), arrachee.periode(2026), arrachee.periode(2027)]).toEqual([[rang("2023-03-01"), rang("2023-12-31")], [rang("2026-01-01"), rang("2026-04-15")], null])
  })
})

describe("surface occupée pendant une campagne", () => {
  it("vaut la planche pour une culture seule, sa largeur × longueur avec une longueur propre, rien sans dimensions", () => {
    expect(surface(fiche(), [fiche()], 2026)).toBe(100)
    expect(surface(fiche({ longueur: 40 }), [fiche({ longueur: 40 })], 2026)).toBe(40)
    expect(surfaceEnCampagne(fiche(), [fiche()], sejoursDeLaPlanche([fiche()]), {}, 2026)).toBeNull()
  })

  it("se partage en moyenne sur le cycle : trois semaines de radis ne retirent pas la moitié d'une tomate de cinq mois", () => {
    const tomate = fiche({ datePlantation: jour("2026-05-01") })
    const radis = fiche({ id: 2, especeId: "radis", datePlantation: jour("2026-05-01"), dateRecolte: jour("2026-05-22"), finRecolte: jour("2026-05-22") })
    expect(surface(tomate, [tomate, radis], 2026)).toBeGreaterThan(90)
    expect(surface(radis, [tomate, radis], 2026)).toBe(50)
    // Une voisine sans dates d'une autre campagne, ou « non significative », ne retire rien.
    const prevue = fiche({ id: 3, annee: 2027, especeId: "laitue", datePlantation: null, dateRecolte: null, finRecolte: null })
    const ecartee = fiche({ id: 4, especeId: "laitue", terminee: "NS" })
    expect(surface(tomate, [tomate, radis, prevue, ecartee], 2026)).toBe(surface(tomate, [tomate, radis], 2026))
  })

  it("une voisine sans dates de la même campagne est supposée là toute l'année", () => {
    const tomate = fiche()
    const sansDates = fiche({ id: 2, especeId: "laitue", datePlantation: null, dateRecolte: null, finRecolte: null })
    expect(surface(tomate, [tomate, sansDates], 2026)).toBe(50)
  })

  it("quelques jours de recouvrement sont un relais, pas un partage", () => {
    const laitue = fiche({ especeId: "laitue", datePlantation: jour("2026-03-01"), dateRecolte: jour("2026-05-15"), finRecolte: jour("2026-05-15") })
    const tomate = fiche({ id: 2 })
    expect([surface(laitue, [laitue, tomate], 2026), surface(tomate, [laitue, tomate], 2026)]).toEqual([100, 100])
  })

  it("une vivace garde sa place jusqu'à sa clôture : la clore ne change rien aux surfaces des années d'avant", () => {
    const laitue25 = fiche({ id: 2, annee: 2025, especeId: "laitue", datePlantation: jour("2025-04-01"), dateRecolte: jour("2025-06-01"), finRecolte: jour("2025-06-01") })
    const ouvert = fraisier(2023)
    const clos = fraisier(2023, { terminee: "x", closeLe: jour("2026-11-30") })
    expect(surface(clos, [clos, laitue25], 2025)).toBe(surface(ouvert, [ouvert, laitue25], 2025))
    expect(surface(laitue25, [clos, laitue25], 2025)).toBe(50)
  })

  it("une voisine ne partage la planche qu'avec UNE fiche de la même vivace, même quand toutes portent la vraie date de plantation", () => {
    const recopiee = { datePlantation: jour("2024-03-01") }
    const laitue25 = fiche({ id: 9, annee: 2025, especeId: "laitue", datePlantation: jour("2025-04-01"), dateRecolte: jour("2025-06-01"), finRecolte: jour("2025-06-01") })
    const fiches = [fraisier(2024, recopiee), fraisier(2025, recopiee), fraisier(2026, recopiee), laitue25]
    expect(surface(laitue25, fiches, 2025)).toBe(50)
  })

  it("une culture à qui ses voisines ne laissent aucune place a une surface nulle, pas inconnue", () => {
    const crosne = fiche({ especeId: "crosne", longueur: 100 })
    const laitue = fiche({ id: 2, especeId: "laitue" })
    expect(surface(laitue, [crosne, laitue], 2026)).toBe(0)
  })
})
