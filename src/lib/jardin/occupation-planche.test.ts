import { describe, expect, it } from "vitest"
import type { Culture3D, Planche3D } from "@/components/garden/garden3d/types"
import { culturesIncertaines, direIncertaines, direSansCulture } from "./occupation-planche"

const aujourdhui = new Date(2026, 11, 25, 12)
const midi = (jour: string) => new Date(`${jour}T12:00:00`)

function culture(nom: string, c: Partial<Culture3D> = {}): Culture3D {
  return {
    id: 1, croissance: 0, nbRangs: null, espacement: null, itp: null, dateSemis: null, datePlantation: null, dateRecolte: null, finRecolte: null,
    espece: { id: nom, nom, couleur: null, etalement: null, famille: null }, ...c,
  }
}
/** Close le 1er septembre, sans rien de daté. */
const terminee = (nom: string, c: Partial<Culture3D> = {}) => culture(nom, { terminee: true, sortie: null, sortieEstimee: false, jusque: "2026-09-01", ...c })
const planche = (...cultures: Culture3D[]): Planche3D => ({ id: "p1", nom: "Nord", largeur: 1, longueur: 10, rotation2D: 0, posX: 0, posY: 0, cultures })
const le = (jour: string, ...cultures: Culture3D[]) => culturesIncertaines(planche(...cultures), midi(jour), aujourdhui)
/** Les jours, parmi ceux donnés, où la culture est dite incertaine. */
const jours = (c: Culture3D, ...dates: string[]) => dates.filter(jour => le(jour, c).length)

describe("cultures dont la présence reste inconnue à une date", () => {
  it("après une sortie estimée, jusqu'au dernier jour possible, ni avant ni après", () => {
    const phacelie = terminee("Phacélie", { dateSemis: "2026-04-10", sortie: "2026-06-12", sortieEstimee: true })
    expect(jours(phacelie, "2026-04-09", "2026-04-10", "2026-06-12", "2026-06-13", "2026-09-01", "2026-09-02", "2026-12-25", "2027-03-01"))
      .toEqual(["2026-06-13", "2026-09-01"])
    expect(le("2026-06-13", phacelie)).toEqual(["Phacélie"])
  })

  it("rien quand la sortie est sûre", () => {
    const radis = terminee("Radis", { datePlantation: "2026-04-10", sortie: "2026-06-12", jusque: "2026-06-12" })
    expect(jours(radis, "2026-04-09", "2026-05-01", "2026-06-13", "2026-12-24", "2026-12-25")).toEqual([])
  })

  it("jamais close, sa fin calculée dépassée : dans le passé seulement", () => {
    const courge = culture("Courge", { datePlantation: "2026-04-10" })
    expect(jours(courge, "2026-04-09", "2026-08-20", "2026-08-21", "2026-12-24", "2026-12-25", "2026-12-26")).toEqual(["2026-08-21", "2026-12-24"])
    // Une fin enregistrée se croit ; sans date ou vivace, le plan garde la culture.
    expect(jours(culture("Courge", { datePlantation: "2026-04-10", finRecolte: "2026-07-01" }), "2026-07-02", "2026-12-24")).toEqual([])
    expect(jours(culture("Courge"), "2026-12-24")).toEqual([])
    expect(jours(culture("Asperge", { datePlantation: "2026-04-10", espece: { nom: "Asperge", vivace: true, couleur: null, etalement: null, famille: null } }), "2026-12-24")).toEqual([])
  })

  it("semée en pépinière, sans plantation connue : de la plantation prévue au dernier jour possible", () => {
    const poireau = terminee("Poireau", { dateSemis: "2026-03-10", datePlantation: "2026-06-10" })
    expect(jours(poireau, "2026-03-20", "2026-06-09", "2026-06-10", "2026-09-01", "2026-09-02")).toEqual(["2026-06-10", "2026-09-01"])
  })

  it("nomme une fois chaque culture qu'on ne sait pas dater, jusqu'à sa dernière récolte connue", () => {
    const sansDate = [terminee("Laitue"), terminee("Laitue", { id: 2 }), terminee("Ail", { id: 3, sortie: "2026-06-12", jusque: "2026-06-12" })]
    expect(le("2026-05-01", ...sansDate)).toEqual(["Laitue", "Ail"])
    expect(le("2026-07-01", ...sansDate)).toEqual(["Laitue"])
    expect(le("2026-12-25", ...sansDate)).toEqual([])
    // Une espèce du catalogue peut n'avoir qu'un identifiant.
    expect(le("2026-05-01", terminee("", { espece: { id: "Moutarde", nom: null, couleur: null, etalement: null, famille: null } }))).toEqual(["Moutarde"])
  })

  it("ne met pas en doute une espèce déjà dessinée ce jour-là", () => {
    const laitue = culture("Laitue", { id: 4, datePlantation: "2026-04-10", finRecolte: "2026-06-12" })
    expect(le("2026-05-01", laitue, terminee("Laitue"), terminee("Ail"))).toEqual(["Ail"])
    expect(le("2026-07-01", laitue, terminee("Laitue"))).toEqual(["Laitue"])
  })

  it("dit peut-être encore là une vivace dont seule la fiche est close", () => {
    const fraisier = { datePlantation: "2022-09-15", sortie: "2026-12-24", sortieEstimee: true, jusque: null, vivaceContinue: true }
    expect(jours(terminee("Fraisier", fraisier), "2026-12-24", "2026-12-25", "2027-03-01")).toEqual(["2026-12-25", "2027-03-01"])
    // La fiche de la campagne suivante a pris le relais, puis a été arrachée.
    const relayee = { ...fraisier, sortie: "2024-02-29", jusque: "2024-02-29" }
    expect(jours(terminee("Fraisier", relayee), "2024-03-01", "2027-03-01")).toEqual([])
  })
})

it("la phrase dit de quand elle parle", () => {
  expect(["2026-12-24", "2026-12-25", "2026-12-26"].map(jour => direSansCulture(midi(jour), aujourdhui))).toEqual([
    "Aucune culture enregistrée à cette date", "Aucune culture en cours", "Aucune culture prévue à cette date",
  ])
  expect(direIncertaines(["Tomate"], midi("2026-12-24"), aujourdhui)).toBe("Historique incomplet : Tomate a pu être en place à cette date.")
  expect(direIncertaines(["Ail", "Radis", "Chou"], midi("2026-12-24"), aujourdhui))
    .toBe("Historique incomplet : Ail, Radis et Chou ont pu être en place à cette date.")
  expect(direIncertaines(["Fraisier"], aujourdhui, aujourdhui)).toBe("Historique incomplet : Fraisier est peut-être encore en place.")
})
