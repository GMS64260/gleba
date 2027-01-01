import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { origineEtatDuSol } from "@/components/planche/RotationAdvice"
import { lectureBilan } from "@/lib/fertilisation/affichage"
import type { BilanElement } from "@/lib/fertilisation/bilan"
import type { BilanPlancheNomme } from "@/lib/fertilisation/charger-bilan"
import { BesoinsDesCultures, BilanDePlanche, BilanFerme, PrudenceBilan } from "./BilanFumure"

const ligne = (extra: Partial<BilanElement> = {}): BilanElement =>
  ({ besoin: 1.2, besoinPartiel: false, besoinInconnu: false, surfaceInconnue: false, sansPlace: false, sansCulture: false, apport: 0.8, apportsComptes: 1, apportPartiel: false, ecart: -0.4, ...extra })
const propre = (texte: string) => texte.replace(/[\u00a0\u202f]/g, " ").replace(/&#x27;/g, "'")
const lire = (b: BilanElement) => { const l = lectureBilan(b); return { ...l, titre: propre(l.titre), detail: propre(l.detail) } }
const bilan = (extra: Partial<BilanPlancheNomme> = {}): BilanPlancheNomme => ({
  plancheId: "p1", plancheNom: "Nord 1", annee: 2026, surfaceM2: 12, apports: 2,
  cultures: [
    { id: 1, especeNom: "Tomate", surfaceM2: 12, rendementRef: 5, fixeAzote: false, partDeLAnnee: 1, besoin: { n: 0.132, p2o5: 0.036, k2o: 0.192 } },
    { id: 2, especeNom: "Haricot vert", surfaceM2: 12, rendementRef: 1.5, fixeAzote: true, partDeLAnnee: 1, besoin: { n: 0, p2o5: 0.072, k2o: 0.24 } },
    { id: 3, especeNom: "Crosne", surfaceM2: 12, rendementRef: null, fixeAzote: false, partDeLAnnee: 1, besoin: { n: null, p2o5: null, k2o: null } },
  ],
  elements: { n: ligne(), p2o5: ligne({ besoin: 1, apport: 1.05, ecart: 0.05 }), k2o: ligne({ besoinInconnu: true, besoin: 0, ecart: null }) },
  cumul: { campagnes: [2024, 2025, 2026], campagnesSansNote: [], elements: { n: ligne(), p2o5: ligne({ besoin: 3, apport: 6, ecart: 3 }), k2o: ligne({ besoin: 9, apport: 2, ecart: -7 }) } },
  ...extra,
})

describe("une ligne du bilan, en mots", () => {
  it("dit le besoin, l'apport et ce qui manque", () => {
    expect(lire(ligne())).toEqual({ titre: "Il manque 0,4 kg", detail: "besoin de 1,2 kg · apport de 0,8 kg", etat: "manque" })
  })

  it("dit « couvert » à dix pour cent près, et l'excédent au-delà", () => {
    expect(lire(ligne({ apport: 1.25, ecart: 0.05 })).titre).toBe("Besoin couvert")
    expect(lire(ligne({ apport: 1.7, ecart: 0.5 }))).toMatchObject({ titre: "0,5 kg de plus que le besoin", etat: "excedent" })
  })

  it("borne l'écart quand un terme est incomplet, et renonce quand les deux le sont", () => {
    // Un apport non compté : le manque réel est plus petit. Une culture sans repère : il est plus grand.
    expect(lire(ligne({ apportPartiel: true }))).toMatchObject({ titre: "Il manque au plus 0,4 kg", detail: "besoin de 1,2 kg · apport d’au moins 0,8 kg" })
    expect(lire(ligne({ besoinPartiel: true }))).toMatchObject({ titre: "Il manque au moins 0,4 kg", detail: "besoin d’au moins 1,2 kg · apport de 0,8 kg" })
    expect(lire(ligne({ besoinPartiel: true, apportPartiel: true }))).toMatchObject({ titre: "Écart non calculable", etat: "inconnu" })
    expect(lire(ligne({ apport: 1.7, ecart: 0.5, apportPartiel: true })).titre).toBe("Au moins 0,5 kg de plus que le besoin")
    // Une culture sans repère a pu consommer le reste : pas d'« excédent », seulement « couvert pour ce qui est connu ».
    expect(lire(ligne({ apport: 1.7, ecart: 0.5, besoinPartiel: true }))).toMatchObject({ titre: "Couvert pour les cultures renseignées", etat: "couvert" })
    expect(lire(ligne({ apport: 1.2, ecart: 0, besoinPartiel: true })).titre).toBe("Couvert pour les cultures renseignées")
  })

  it("ne confond ni « besoin non renseigné » ni « aucune culture » avec un besoin nul", () => {
    expect(lire(ligne({ besoinInconnu: true, besoin: 0, ecart: null }))).toEqual({ titre: "Besoin non renseigné", detail: "apport de 0,8 kg", etat: "inconnu" })
    // Le repère existe, c'est la surface de la planche qui manque : le dire, puisque cela se corrige.
    expect(lire(ligne({ besoinInconnu: true, surfaceInconnue: true, besoin: 0, ecart: null })).titre).toBe("Surface de la planche inconnue")
    // Rien n'a pu être compté : « non compté », pas « au moins 0 kg ».
    expect(lire(ligne({ apport: 0, apportsComptes: 0, apportPartiel: true, ecart: -1.2 })).detail).toBe("besoin de 1,2 kg · apport non compté")
    expect(lire(ligne({ sansCulture: true, besoin: 0, ecart: null }))).toEqual({ titre: "Aucune culture", detail: "apport de 0,8 kg", etat: "inconnu" })
    // Un vrai besoin nul (engrais vert, légumineuse pour l'azote) se lit, lui.
    expect(lire(ligne({ besoin: 0, apport: 0, ecart: 0 })).titre).toBe("Besoin couvert")
  })

  it("écrit les petites quantités en grammes, jamais « 0 kg »", () => {
    expect(lire(ligne({ besoin: 0.132, apport: 0.05, ecart: -0.082 }))).toMatchObject({ titre: "Il manque 82 g", detail: "besoin de 0,13 kg · apport de 50 g" })
  })
})

describe("bilan affiché", () => {
  it("montre, pour une planche, l'écart de chaque élément et le besoin de chaque culture", () => {
    const html = propre(renderToStaticMarkup(createElement(BilanDePlanche, { bilan: bilan() })))
    expect(html).toContain("Azote (N)")
    expect(html).toContain("Il manque 0,4 kg")
    expect(html).toContain("Besoin couvert")
    expect(html).toContain("Besoin non renseigné")
    expect(html).toContain("Tomate, 12 m²")
    expect(html).toContain("N 0,13 kg · P₂O₅ 36 g · K₂O 0,19 kg (repère pour 5 kg/m²)")
    expect(html).toContain("N : légumineuse, aucun azote compté · P₂O₅ 72 g · K₂O 0,24 kg")
    expect(html).toContain("pas de repère de fumure pour cette espèce")
    // Phosphore et potasse sur la rotation.
    expect(html).toContain("Sur 3 campagnes (2024 à 2026)")
    expect(html).toContain("P₂O₅, 3 kg de plus que le besoin")
    expect(html).toContain("K₂O, il manque 7 kg")
  })

  it("dit quand le cumul couvre des campagnes où la ferme ne notait aucune fertilisation", () => {
    const debutante = bilan({ cumul: { ...bilan().cumul, campagnesSansNote: [2024, 2025] } })
    const html = propre(renderToStaticMarkup(createElement(BilanDePlanche, { bilan: debutante })))
    expect(html).toContain("Aucune fertilisation notée en 2024 ni 2025 : ce cumul ne compte que ce qui a été noté.")
    expect(propre(renderToStaticMarkup(createElement(BilanDePlanche, { bilan: bilan() })))).not.toContain("Aucune fertilisation notée")
  })

  it("ne dit pas d'une culture sans place que son espèce n'a pas de repère", () => {
    // Les longueurs des autres cultures prennent toute la planche : 0 m², alors que l'espèce a son repère.
    const sansPlace = bilan({ cultures: [{ id: 1, especeNom: "Laitue", surfaceM2: 0, rendementRef: 2.5, fixeAzote: false, partDeLAnnee: 1, besoin: { n: null, p2o5: null, k2o: null } }] })
    const html = propre(renderToStaticMarkup(createElement(BilanDePlanche, { bilan: sansPlace })))
    expect(html).toContain("Laitue, 0 m²")
    expect(html).toContain("aucune place laissée par les autres cultures, besoin non calculé")
    expect(html).not.toContain("pas de repère de fumure pour cette espèce")
    expect(lire(ligne({ besoinInconnu: true, sansPlace: true, besoin: 0, ecart: null })).titre).toBe("Culture sans place sur la planche")
  })

  it("dit aussi d'une légumineuse sans place qu'elle n'a pas de place, pas que ses besoins ne sont pas renseignés", () => {
    const pois = [{ id: 1, especeNom: "Pois", surfaceM2: 0, rendementRef: null, fixeAzote: true, partDeLAnnee: 1, besoin: { n: 0, p2o5: null, k2o: null } }]
    const html = propre(renderToStaticMarkup(createElement(BesoinsDesCultures, { cultures: pois })))
    expect(html).toContain("Pois, 0 m²")
    expect(html).toContain("aucune place laissée par les autres cultures")
    expect(html).not.toContain("non renseigné")
  })

  it("n'écrit pas « en place 100 % de l'année » pour une vivace close le 30 décembre", () => {
    const close = bilan({ cultures: [{ id: 1, especeNom: "Fraisier", surfaceM2: 100, rendementRef: 1, fixeAzote: false, partDeLAnnee: 364 / 365, besoin: { n: 1, p2o5: 1, k2o: 1 } }] })
    expect(propre(renderToStaticMarkup(createElement(BilanDePlanche, { bilan: close })))).not.toContain("en place")
  })

  it("dit la part de l'année comptée pour une vivace arrachée en cours d'année", () => {
    const arrachee = bilan({ cultures: [{ id: 1, especeNom: "Fraisier", surfaceM2: 100, rendementRef: 1, fixeAzote: false, partDeLAnnee: 105 / 365, besoin: { n: 0.23, p2o5: 0.115, k2o: 0.374 } }] })
    expect(propre(renderToStaticMarkup(createElement(BilanDePlanche, { bilan: arrachee })))).toContain("Fraisier, 100 m², en place 29 % de l’année")
  })

  it("dit qu'une planche sans dimensions ne permet pas de calculer le besoin", () => {
    const sansSurface = bilan({ surfaceM2: null, cultures: [{ id: 1, especeNom: "Tomate", surfaceM2: null, rendementRef: 5, fixeAzote: false, partDeLAnnee: 1, besoin: { n: null, p2o5: null, k2o: null } }] })
    expect(propre(renderToStaticMarkup(createElement(BilanDePlanche, { bilan: sansSurface })))).toContain("surface inconnue, besoin non calculé")
  })

  it("liste les planches de la ferme avec leurs cultures, et explique un bilan vide", () => {
    const html = propre(renderToStaticMarkup(createElement(BilanFerme, { annee: 2026, planches: [bilan(), bilan({ plancheId: "p2", plancheNom: "Nord 2", cultures: [], surfaceM2: null })] })))
    expect(html).toContain(">Nord 1<")
    expect(html).toContain("Tomate, Haricot vert, Crosne · 12 m²")
    expect(html).toContain("aucune culture cette campagne")
    const vide = propre(renderToStaticMarkup(createElement(BilanFerme, { annee: 2026, planches: [] })))
    expect(vide).toContain("Aucune culture ni fertilisation en 2026")
  })

  it("rappelle ce que le bilan ne dit pas", () => {
    const html = propre(renderToStaticMarkup(createElement(PrudenceBilan)))
    expect(html).toContain("pas une dose à épandre")
    expect(html).toContain("ni analyse de sol, ni reliquat, ni engrais vert")
    expect(html).toContain("azote disponible")
    // La règle de campagne est dite : sans elle, les kilos du bilan et ceux du tableau de l'année semblent se contredire.
    expect(html).toContain("la fumure d’automne sert la culture du printemps")
    // Et la convention qui surprend : l'ail planté en octobre est de la campagne de sa plantation.
    expect(html).toContain("Une culture d’hiver porte l’année de sa plantation")
    // Les règles qui surprennent sont dites, repliées : dernier mois d'une culture d'hiver, prorata, relais.
    expect(html).toContain("Comment ce bilan est calculé")
    expect(html).toContain("Dans son dernier mois seulement, un apport prépare déjà la culture suivante")
    expect(html).toContain("au prorata du temps resté sur la planche")
    expect(html).toContain("sauf si leurs longueurs tiennent côte à côte")
    expect(html).toContain("marquez l’ancienne « Vivace (continue) » : la suivante prend sa place")
    expect(html).toContain("Sans date de récolte, une culture est supposée rester six mois")
  })
})

describe("origine de l'état du sol", () => {
  it("dit d'où vient chaque état", () => {
    expect(origineEtatDuSol(undefined)).toContain("Estimation tirée des cultures des trois dernières années")
    // Phosphore et potasse viennent du bilan ; l'azote jamais, et la raison est dite.
    const bilan = origineEtatDuSol({ n: "cultures", p: "bilan", k: "bilan" })
    expect(bilan).toContain("Pour le phosphore et la potasse : bilan de fumure des trois dernières campagnes")
    expect(bilan).toContain("Pour l’azote : estimation tirée des cultures. L’azote se raisonne culture par culture")
    const mixte = origineEtatDuSol({ n: "cultures", p: "bilan", k: "cultures" })
    expect(mixte).toContain("Pour le phosphore : bilan de fumure")
    expect(mixte).toContain("Pour l’azote et la potasse : estimation tirée des cultures.")
    // Sans élément lu sur le bilan, la phrase d'avant reste.
    expect(origineEtatDuSol({ n: "cultures", p: "cultures", k: "cultures" })).toBe(origineEtatDuSol(undefined))
  })
})
