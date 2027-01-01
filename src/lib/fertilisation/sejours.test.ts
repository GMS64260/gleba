import { describe, expect, it } from "vitest"
import { compteEn, sejoursDeLaPlanche, surfaceEnCampagne, type FicheDePlanche } from "./sejours"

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

  it("non quand rien n'est fait et que la date n'a jamais été atteinte, ou manque : elle ne compte nulle part", () => {
    // Prévue pour mai, abandonnée en mars.
    expect(campagnes([fiche({ etapeFaite: false, terminee: "x", closeLe: jour("2026-03-01") })])[1]).toEqual([])
    expect(campagnes([fraisier(2024, { etapeFaite: false, datePlantation: null, terminee: "x", closeLe: jour("2026-03-10") })])[2024]).toEqual([])
    // Une étape faite suffit, même close avant la date prévue.
    expect(campagnes([fiche({ terminee: "x", closeLe: jour("2026-03-01") })])[1]).toEqual([2026])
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

  it("sa propre campagne compte en entier, même close avant d'avoir commencé ou sans date de clôture", () => {
    const avantPlantation = fraisier(2026, { datePlantation: jour("2026-09-01"), terminee: "x", closeLe: jour("2026-02-01") })
    expect([campagnes([avantPlantation])[2026], part(avantPlantation, 2026)]).toEqual([[2026], 1])
    expect(surface(avantPlantation, [avantPlantation], 2026)).toBe(100)
    expect(campagnes([fraisier(2024, { terminee: "x", closeLe: null })])[2024]).toEqual([2024])
  })
})

describe("une fiche par campagne : relais, ou deux plantations ?", () => {
  it("la fiche plus récente remplace la précédente quand elles ne tiennent pas côte à côte : une plante, une fumure par an", () => {
    expect(campagnes([fraisier(2024), fraisier(2025), fraisier(2026)])).toEqual({ 2024: [2024], 2025: [2025], 2026: [2026, 2027] })
    // Longueur remplie par le formulaire sur toute la planche : même lecture.
    expect(campagnes([fraisier(2024, { longueur: 100 }), fraisier(2025, { longueur: 100 })])).toEqual({ 2024: [2024], 2025: [2025, 2026, 2027] })
    // La fiche relayée, close plus tard, ne revient pas.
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

  it("une fiche de campagne close sans étape cochée, la vivace toujours là : une plante, une fumure cette année-là", () => {
    // La fiche 2025 porte une date atteinte : elle tient la campagne 2025 en entier, à la place de celle de 2024.
    const fiches = [fraisier(2024), fraisier(2025, { etapeFaite: false, terminee: "x", closeLe: jour("2025-11-15") })]
    const sejours = sejoursDeLaPlanche(fiches, PLANCHE)
    expect(fiches.filter((c) => compteEn(sejours.get(c.id), 2025)).map((c) => [c.id, sejours.get(c.id)!.part(2025)])).toEqual([[2025, 1]])
  })

  it("sans les dimensions de la planche, rien ne dit que deux plantations tiennent : la plus récente relaie", () => {
    const fiches = [fraisier(2024, { longueur: 50 }), fraisier(2025, { longueur: 50 })]
    const sejours = sejoursDeLaPlanche(fiches)
    expect(fiches.map((c) => compteEn(sejours.get(c.id), 2026))).toEqual([false, true])
  })
})

describe("jours sur la planche", () => {
  it("une annuelle sans date de fin est supposée là six mois, ou jusqu'à la culture de la campagne suivante, jamais jusqu'à une culture associée", () => {
    const sansFin = fiche({ dateRecolte: null, finRecolte: null })
    const radis = fiche({ id: 2, especeId: "radis", datePlantation: null, dateSemis: jour("2026-05-15"), dateRecolte: jour("2026-06-10"), finRecolte: jour("2026-06-15") })
    const suivante = fiche({ id: 3, annee: 2027, datePlantation: jour("2026-10-20"), dateRecolte: jour("2027-06-20"), finRecolte: null })
    expect(sejoursDeLaPlanche([sansFin, radis]).get(1)).toMatchObject({ debut: rang("2026-05-10"), fin: rang("2026-11-06"), finSupposee: true })
    expect(sejoursDeLaPlanche([sansFin, radis, suivante]).get(1)).toMatchObject({ fin: rang("2026-10-19"), finSupposee: true })
    expect(sejoursDeLaPlanche([fiche()]).get(1)).toMatchObject({ fin: rang("2026-09-30"), finSupposee: false })
  })

  it("une vivace relayée quitte la planche à la fin de sa dernière campagne, et celle qui la remplace n'y est pas avant la sienne", () => {
    // Date de plantation recopiée d'une fiche à l'autre : la même place n'est pas occupée deux fois.
    const recopiee = { datePlantation: jour("2024-03-01") }
    const sejours = sejoursDeLaPlanche([fraisier(2024, recopiee), fraisier(2025, recopiee), fraisier(2026, recopiee)], PLANCHE)
    expect([2024, 2025, 2026].map((a) => [sejours.get(a)!.debut, sejours.get(a)!.fin])).toEqual([
      [rang("2024-03-01"), rang("2024-12-31")], [rang("2025-01-01"), rang("2025-12-31")], [rang("2026-01-01"), null],
    ])
  })

  it("une vivace close est là jusqu'au jour de sa clôture", () => {
    expect(sejoursDeLaPlanche([fraisier(2023, { terminee: "x", closeLe: jour("2026-04-15") })], PLANCHE).get(2023)).toMatchObject({ debut: rang("2023-03-01"), fin: rang("2026-04-15") })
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
