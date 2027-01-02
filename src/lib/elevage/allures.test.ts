import { describe, expect, it } from "vitest"

import { allures, type BeteLue } from "./allures"
import { ESPECES_COMPAGNIE, RACES_COMPAGNIE } from "./catalogue-compagnie"

const maintenant = new Date("2026-12-30T09:00:00Z")
const ilYA = (jours: number) => new Date(maintenant.getTime() - jours * 86_400_000)
const voir = (id: string, tetes: number, betes: BeteLue[] = [], nom?: string) =>
  allures({ espece: { id, nom }, tetes }, betes, maintenant).map((a) => `${a.nombre} ${a.modele} ${a.stature}`)

describe("allure des bêtes d'un lot", () => {
  it("un lot compté sans fiches a l'allure de son espèce", () => {
    expect(voir("chevre_alpine", 13)).toEqual(["13 chevre/alpine femelle"])
    expect(voir("poulet_chair", 40)).toEqual(["40 poule/chair femelle"])
    expect(voir("poule_pondeuse", 6)).toEqual(["6 poule/rousse femelle"])
  })

  it("les bêtes enregistrées se montrent avec leur race, leur sexe et leur âge", () => {
    expect(voir("chevre_laitiere", 6, [
      { raceAnimale: { nom: "Saanen" }, sexe: "femelle", dateNaissance: ilYA(900) },
      { race: "Alpine chamoisée", sexe: "male", dateNaissance: ilYA(700) },
      { race: "alpine", sexe: "femelle", dateNaissance: ilYA(20) },
    ])).toEqual(["3 chevre/commune femelle", "1 chevre/alpine male", "1 chevre/alpine petit", "1 chevre/saanen femelle"])
  })

  it("le bouc d'un troupeau garde son espèce ; le nom de l'espèce suffit à dire son sexe", () => {
    expect(voir("chevre_alpine", 2, [{ especeAnimaleId: "bouc_alpin", sexe: "inconnu" }])).toEqual(["1 chevre/alpine femelle", "1 chevre/alpine male"])
    expect(voir("agneau", 4)).toEqual(["4 mouton/commune petit"])
  })

  it("les petits nés dans le lot se montrent avant d'avoir leur fiche, tant qu'ils sont petits", () => {
    const avec = (tetes: number, naissances: { date: Date; nombre: number }[], betes: BeteLue[] = []) =>
      allures({ espece: { id: "brebis_lacaune" }, tetes, naissances }, betes, maintenant).map((a) => `${a.nombre} ${a.modele} ${a.stature}`)
    expect(avec(27, [{ date: ilYA(20), nombre: 15 }])).toEqual(["15 mouton/lacaune petit", "12 mouton/lacaune femelle"])
    expect(avec(27, [{ date: ilYA(20), nombre: 5 }, { date: ilYA(200), nombre: 10 }])).toEqual(["22 mouton/lacaune femelle", "5 mouton/lacaune petit"])
    // Passés en fiche : jamais plus de petits qu'il ne reste de têtes sans fiche.
    expect(avec(4, [{ date: ilYA(3), nombre: 9 }, { date: ilYA(9), nombre: -2 }], [{ sexe: "femelle" }])).toEqual(["3 mouton/lacaune petit", "1 mouton/lacaune femelle"])
  })

  it("les agneaux partis, il reste les brebis", () => {
    const naissances = [{ date: ilYA(15), nombre: 4 }, { date: ilYA(60), nombre: 10 }]
    const apres = (tetes: number) => allures({ espece: { id: "brebis_lacaune" }, tetes, arrivees: 12, naissances }, [], maintenant).map((a) => `${a.nombre} ${a.stature}`)
    expect(apres(26)).toEqual(["14 petit", "12 femelle"])
    expect(apres(15)).toEqual(["12 femelle", "3 petit"])
    expect(apres(12)).toEqual(["12 femelle"])
    expect(apres(9)).toEqual(["9 femelle"])
  })

  it("un agneau dont on connaît le sexe reste un agneau, jusqu'à ce que son âge dise le contraire", () => {
    expect(voir("agneau", 2, [{ sexe: "femelle" }, { sexe: "male" }])).toEqual(["2 mouton/commune petit"])
    expect(voir("agneau", 3, [{ sexe: "male", dateNaissance: ilYA(300) }, { dateNaissance: ilYA(300) }, { sexe: "male", dateNaissance: ilYA(30) }]))
      .toEqual(["1 mouton/commune femelle", "1 mouton/commune male", "1 mouton/commune petit"])
    expect(voir("bouc", 1, [{ dateNaissance: ilYA(900) }])).toEqual(["1 chevre/commune male"])
  })

  it("un sexe inconnu ne fait pas inventer de mâle", () => {
    expect(voir("vache_salers", 2, [{ sexe: "inconnu" }, { sexe: null }])).toEqual(["2 bovin/salers femelle"])
  })

  it("jamais plus de bêtes que le lot n'en compte", () => {
    expect(voir("brebis_lacaune", 1, [{ sexe: "male" }, { sexe: "femelle" }])).toEqual(["1 mouton/lacaune male"])
    expect(voir("brebis_lacaune", 0, [{ sexe: "male" }])).toEqual([])
  })

  it("une espèce sans modèle n'est pas dessinée, un profil personnel l'est si son espèce se reconnaît", () => {
    expect(voir("abeille", 30)).toEqual([])
    expect(voir("mes_betes", 3)).toEqual([])
    expect(voir("caille_japon", 30)).toEqual(["30 gallinace/caille femelle"])
    expect(voir("poules_marans_noires", 3)).toEqual(["3 poule/marans femelle"])
    expect(voir("vaches_du_haut", 2, [], "Vaches Montbéliardes")).toEqual(["2 bovin/montbeliarde femelle"])
  })

  it("la robe d'un chat sans race se lit dans sa couleur", () => {
    const chat = (b: BeteLue) => voir("chat", 1, [b])[0]
    expect(chat({ couleur: "Noir et blanc" })).toBe("1 chat/bicolore femelle")
    expect(chat({ couleur: "gris tigré" })).toBe("1 chat/tigre femelle")
    expect(chat({ couleur: "Roux" })).toBe("1 chat/roux femelle")
    expect(chat({ couleur: "Roux", raceAnimale: { nom: "Chartreux" } })).toBe("1 chat/chartreux femelle")
  })

  it("un cochon nain, un lapin nain et un cochon d'Inde ne se confondent pas avec ceux de la ferme", () => {
    expect([voir("cochon_nain", 1), voir("lapin_nain", 1, [{ race: "Papillon nain" }]), voir("cobaye", 1, [], "Cochon d'Inde")].flat())
      .toEqual(["1 porc/nain femelle", "1 lapin/nain femelle", "1 rongeur/cobaye femelle"])
  })

  it("toutes les espèces de compagnie du catalogue ont une allure, et toutes leurs races", () => {
    for (const { id } of ESPECES_COMPAGNIE) {
      expect(voir(id, 1), id).toHaveLength(1)
      for (const { nom } of RACES_COMPAGNIE[id] ?? []) expect(voir(id, 1, [{ raceAnimale: { nom } }]), `${id} ${nom}`).toHaveLength(1)
    }
  })

  it.each([
    ["cheval", "Percheron", "equin/trait"], ["cheval", "Irish cob", "equin/trait"], ["cheval", "Haflinger", "equin/poney"], ["cheval", "Selle français", "equin/selle"], ["poney", "Shetland", "equin/poney"],
    ["chien", "Border collie", "chien/border"], ["chien", "Montagne des Pyrénées", "chien/patou"], ["chien", "Braque français type Pyrénées", "chien/courant"], ["chien", "Jack Russell terrier", "chien/terrier"], ["chien", "Golden retriever", "chien/labrador"],
    ["chien", "Berger belge Malinois", "chien/berger_allemand"], ["chat", "Sacré de Birmanie", "chat/siamois"], ["chat", "Maine coon", "chat/poil_long"], ["gecko_crete", "Harlequin", "rampant/gecko_crete"],
  ])("%s %s : %s", (id, nom, modele) => {
    expect(allures({ espece: { id }, tetes: 1 }, [{ raceAnimale: { nom } }], maintenant)[0].modele).toBe(modele)
  })
})
