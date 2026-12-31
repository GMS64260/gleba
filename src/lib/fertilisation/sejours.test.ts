import { describe, expect, it } from "vitest"
import { compteEn, sejoursDeLaPlanche, surfaceEnCampagne, type FicheDePlanche } from "./sejours"

const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const fiche = (extra: Partial<FicheDePlanche> = {}): FicheDePlanche => ({
  id: 1, annee: 2026, especeId: "tomate", varieteId: null, longueur: null, etapeFaite: true, closeLe: null,
  dateSemis: null, datePlantation: jour("2026-05-10"), dateRecolte: jour("2026-07-15"), finRecolte: jour("2026-09-30"), terminee: null,
  espece: { vivace: false }, ...extra,
})
const fraisier = (annee: number, extra: Partial<FicheDePlanche> = {}) =>
  fiche({ id: annee, annee, especeId: "fraisier", espece: { vivace: true }, datePlantation: jour(`${annee}-03-01`), dateRecolte: jour(`${annee}-06-01`), finRecolte: jour(`${annee}-06-30`), ...extra })
/** Campagnes, de 2023 à 2027, où chaque fiche compte. */
const campagnes = (fiches: FicheDePlanche[]) => {
  const sejours = sejoursDeLaPlanche(fiches)
  return Object.fromEntries(fiches.map((c) => [c.id, [2023, 2024, 2025, 2026, 2027].filter((a) => compteEn(sejours.get(c.id), a))]))
}
const PLANCHE = { largeur: 1, longueur: 100, surface: 100 }
const surface = (c: FicheDePlanche, fiches: FicheDePlanche[], annee: number) => {
  const m2 = surfaceEnCampagne(c, fiches, sejoursDeLaPlanche(fiches), PLANCHE, annee)
  return m2 === null ? null : Math.round(m2 * 10) / 10
}

describe("campagnes où une fiche compte", () => {
  it("une annuelle compte pour sa campagne, une fiche « non significative » pour aucune", () => {
    expect(campagnes([fiche(), fiche({ id: 2, terminee: "NS" }), fiche({ id: 3, annee: null, datePlantation: null })])).toEqual({ 1: [2026], 2: [], 3: [] })
  })

  it("une vivace en place compte chaque année depuis la sienne", () => {
    expect(campagnes([fraisier(2024)])).toEqual({ 2024: [2024, 2025, 2026, 2027] })
  })

  it("une fiche plus récente de la même plante prend le relais : une plante, une fumure par an", () => {
    // Une fiche par campagne, ouvertes ou closes : chacune ne compte que jusqu'à la suivante.
    expect(campagnes([fraisier(2024), fraisier(2025), fraisier(2026)])).toEqual({ 2024: [2024], 2025: [2025], 2026: [2026, 2027] })
    expect(campagnes([fraisier(2024, { terminee: "x", closeLe: jour("2026-12-30") }), fraisier(2026)])).toEqual({ 2024: [2024, 2025], 2026: [2026, 2027] })
    expect(campagnes([fraisier(2025, { terminee: "v", closeLe: jour("2025-11-15") }), fraisier(2026)])).toEqual({ 2025: [2025], 2026: [2026, 2027] })
  })

  it("une autre espèce, ou une autre variété, ne relaie rien", () => {
    const rhubarbe = fraisier(2026, { id: 99, especeId: "rhubarbe" })
    const autreVariete = fraisier(2026, { id: 98, varieteId: "Mara des bois" })
    expect(campagnes([fraisier(2024), rhubarbe, autreVariete])[2024]).toEqual([2024, 2025, 2026, 2027])
  })

  it("une fiche abandonnée (close, rien de fait) ne relaie pas la plante en place", () => {
    const abandonnee = fraisier(2025, { terminee: "x", etapeFaite: false, closeLe: jour("2025-06-01") })
    expect(campagnes([fraisier(2024), abandonnee])).toEqual({ 2024: [2024, 2025, 2026, 2027], 2025: [2025] })
  })

  it("close, une vivace compte jusqu'à sa clôture ; l'année de sa clôture seulement si elle y est restée trois mois", () => {
    expect(campagnes([fraisier(2023, { terminee: "x", closeLe: jour("2025-10-01") })])[2023]).toEqual([2023, 2024, 2025])
    // Arrachée en février : elle n'a pas demandé la fumure de l'année.
    expect(campagnes([fraisier(2023, { terminee: "x", closeLe: jour("2026-02-15") })])[2023]).toEqual([2023, 2024, 2025])
    expect(campagnes([fraisier(2023, { terminee: "x", closeLe: jour("2026-03-30") })])[2023]).toEqual([2023, 2024, 2025])
    expect(campagnes([fraisier(2023, { terminee: "x", closeLe: jour("2026-04-02") })])[2023]).toEqual([2023, 2024, 2025, 2026])
    // Jamais avant sa propre campagne : une fiche compte au moins pour l'année qu'elle porte.
    expect(campagnes([fraisier(2026, { terminee: "x", closeLe: jour("2026-01-20") })])[2026]).toEqual([2026])
  })

  it("close sans aucune étape faite ni récolte, elle n'a pas occupé la planche au-delà de sa campagne", () => {
    expect(campagnes([fraisier(2024, { terminee: "x", etapeFaite: false, closeLe: jour("2026-03-10") })])[2024]).toEqual([2024])
  })

  it("« vivace (continue) » garde en place une espèce qui n'est pas marquée vivace", () => {
    const persil = fiche({ annee: 2024, especeId: "persil", datePlantation: jour("2024-04-01"), dateRecolte: jour("2024-06-01"), finRecolte: jour("2024-10-30"), terminee: "v", closeLe: jour("2024-11-15") })
    expect(campagnes([persil])[1]).toEqual([2024, 2025, 2026, 2027])
  })
})

describe("jours sur la planche", () => {
  it("une annuelle sans date de fin s'arrête à six mois, ou à la culture de la campagne suivante, jamais à une culture associée", () => {
    const sansFin = fiche({ dateRecolte: null, finRecolte: null })
    const radis = fiche({ id: 2, especeId: "radis", datePlantation: null, dateSemis: jour("2026-05-15"), dateRecolte: jour("2026-06-10"), finRecolte: jour("2026-06-15") })
    const suivante = fiche({ id: 3, annee: 2027, datePlantation: jour("2026-10-20"), dateRecolte: jour("2027-06-20"), finRecolte: null })
    const rang = (iso: string) => Math.floor(jour(iso).getTime() / 86_400_000)
    expect(sejoursDeLaPlanche([sansFin, radis]).get(1)).toMatchObject({ debut: rang("2026-05-10"), fin: rang("2026-11-06") })
    expect(sejoursDeLaPlanche([sansFin, radis, suivante]).get(1)).toMatchObject({ fin: rang("2026-10-19") })
  })

  it("une vivace relayée quitte la planche la veille du relais ; date recopiée, à la fin de sa dernière campagne", () => {
    const rang = (iso: string) => Math.floor(jour(iso).getTime() / 86_400_000)
    expect(sejoursDeLaPlanche([fraisier(2025), fraisier(2026, { datePlantation: jour("2025-10-01") })]).get(2025)).toMatchObject({ fin: rang("2025-09-30") })
    const recopiee = { datePlantation: jour("2024-03-01") }
    expect(sejoursDeLaPlanche([fraisier(2025, recopiee), fraisier(2026, recopiee)]).get(2025)).toMatchObject({ fin: rang("2025-12-31") })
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

  it("une vivace garde sa place jusqu'à sa clôture, et ses fiches successives ne se la disputent pas", () => {
    const laitue25 = fiche({ id: 2, annee: 2025, especeId: "laitue", datePlantation: jour("2025-04-01"), dateRecolte: jour("2025-06-01"), finRecolte: jour("2025-06-01") })
    const ouvert = fraisier(2023)
    const clos = fraisier(2023, { terminee: "x", closeLe: jour("2026-11-30") })
    // Clore ne change rien aux surfaces de 2025.
    expect(surface(clos, [clos, laitue25], 2025)).toBe(surface(ouvert, [ouvert, laitue25], 2025))
    expect(surface(laitue25, [clos, laitue25], 2025)).toBe(50)
    // Deux fiches de la même plante : la seconde a toute la planche.
    const [f25, f26] = [fraisier(2025), fraisier(2026)]
    expect(surface(f26, [f25, f26], 2026)).toBe(100)
  })

  it("une culture à qui ses voisines ne laissent aucune place a une surface nulle, pas inconnue", () => {
    const crosne = fiche({ especeId: "crosne", longueur: 100 })
    const laitue = fiche({ id: 2, especeId: "laitue" })
    expect(surface(laitue, [crosne, laitue], 2026)).toBe(0)
  })
})
