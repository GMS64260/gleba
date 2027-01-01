/**
 * Défauts relevés par la contre-revue du bilan de fumure (2026-12-31) : chaque
 * essai rejoue le scénario du relecteur et attend le comportement corrigé.
 */
import { describe, expect, it } from "vitest"
import { origineEtatDuSol } from "@/components/planche/RotationAdvice"
import { lectureBilan } from "./affichage"
import {
  bilanDePlanche, campagneDeLApport, culturesDeLaCampagne, cumulerBilans, etatDuSol,
  type ApportDeCampagne, type BilanElement, type CultureDuBilan,
} from "./bilan"

const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const propre = (t: string) => t.replace(/[\u00a0\u202f]/g, " ")
const TOMATE = { n: 110, p2o5: 30, k2o: 160, rendementRef: 5 }
const culture = (extra: Partial<CultureDuBilan> = {}): CultureDuBilan => ({
  id: 1, plancheId: "p1", annee: 2027, especeNom: "Tomate", surfaceM2: 100, reperes: TOMATE, fixeAzote: false,
  especeId: "tomate", longueur: null, etapeFaite: true, closeLe: null, couvert: false,
  dateSemis: null, datePlantation: jour("2027-05-10"), dateRecolte: jour("2027-07-15"), finRecolte: jour("2027-09-30"), terminee: null,
  espece: { vivace: false }, ...extra,
})
const ligne = (extra: Partial<BilanElement> = {}): BilanElement => ({ besoin: 1, besoinPartiel: false, besoinInconnu: false, surfaceInconnue: false, sansPlace: false, sansCulture: false, apport: 1, apportsComptes: 1, apportPartiel: false, ecart: 0, ...extra })
const le = (iso: string) => ({ date: jour(iso), cultureId: null })

describe("campagne d'un apport : couvert d'hiver ou annuelle sans fin", () => {
  const tomate27 = culture()
  const moutarde = culture({ id: 2, annee: 2026, especeNom: "Moutarde", reperes: { n: 0, p2o5: 0, k2o: 0, rendementRef: null }, datePlantation: null, dateSemis: jour("2026-09-10"), dateRecolte: jour("2027-04-01"), finRecolte: null })
  const tomate26SansFin = culture({ id: 3, annee: 2026, datePlantation: jour("2026-05-10"), dateRecolte: null, finRecolte: null })
  const tomate26Recolte = culture({ id: 5, annee: 2026, datePlantation: jour("2026-05-10"), dateRecolte: jour("2026-07-15"), finRecolte: null, terminee: "x" })
  const poireau = culture({ id: 4, annee: 2026, especeNom: "Poireau", datePlantation: jour("2026-07-01"), dateRecolte: jour("2026-10-15"), finRecolte: jour("2027-03-15") })

  it("fumier du 15/03/2027 sur moutarde (semée 09/2026, détruite 04/2027), tomate le 10/05/2027 → campagne 2027", () => {
    expect(campagneDeLApport(le("2027-03-15"), [moutarde, tomate27])).toBe(2027)
  })
  it("fumier du 10/11/2026 sur la même moutarde → campagne 2027 (« la fumure d'automne sert la culture du printemps »)", () => {
    expect(campagneDeLApport(le("2026-11-10"), [moutarde, tomate27])).toBe(2027)
  })
  it("tomate 2026 sans date de récolte puis tomate 2027 : fumiers du 10/11/2026 et du 15/03/2027 → 2027", () => {
    expect([campagneDeLApport(le("2026-11-10"), [tomate26SansFin, tomate27]), campagneDeLApport(le("2027-03-15"), [tomate26SansFin, tomate27])]).toEqual([2027, 2027])
  })
  it("témoin : la même tomate 2026 avec une date de récolte donne bien 2027", () => {
    expect(campagneDeLApport(le("2026-11-10"), [tomate26Recolte, tomate27])).toBe(2027)
  })
  it("poireau 2026 récolté jusqu'au 15/03/2027 : fumier du 01/03/2027 pour la tomate du 10/05/2027", () => {
    expect(campagneDeLApport(le("2027-03-01"), [poireau, tomate27])).toBe(2027)
  })
  it("chiffré : 300 kg de fumier (0,5 % N disponible 30 %) → bilan 2027 de la tomate", () => {
    const recus: ApportDeCampagne[] = [{ plancheId: "p1", annee: campagneDeLApport(le("2027-03-15"), [moutarde, tomate27]), n: 0.45, p2o5: 0.9, k2o: 1.8 }]
    const lu = (annee: number) => { const l = lectureBilan(bilanDePlanche("p1", annee, [moutarde, tomate27], recus).elements.k2o); return propre(`${l.titre} (${l.detail})`) }
    expect({ 2026: lu(2026), 2027: lu(2027) }).toEqual({ 2026: "Besoin couvert (besoin de 0 kg · apport de 0 kg)", 2027: expect.stringContaining("apport de 1,8 kg") })
  })
})

describe("vivace close : les campagnes passées gardent leur besoin", () => {
  const fraisier = (terminee: string | null) => culture({ id: 9, annee: 2023, especeNom: "Fraisier", reperes: { n: 80, p2o5: 40, k2o: 130, rendementRef: 1 }, datePlantation: jour("2023-04-01"), dateRecolte: jour("2023-06-01"), finRecolte: jour("2023-07-01"), espece: { vivace: true }, terminee,
    // La date de clôture dit quand la vivace a quitté la planche.
    closeLe: terminee === "x" ? jour("2026-11-30") : null })
  it("témoin : en place, le fraisier planté en 2023 compte en 2025", () => {
    expect(culturesDeLaCampagne([fraisier(null)], 2025)).toHaveLength(1)
  })
  it("arraché fin 2026 (terminée « x »), il demandait toujours sa fumure en 2024 et 2025", () => {
    expect([2024, 2025].map((a) => culturesDeLaCampagne([fraisier("x")], a).length)).toEqual([1, 1])
  })
  it("marqué « Vivace (continue) » (« v »), il est toujours en place en 2025", () => {
    expect(culturesDeLaCampagne([fraisier("v")], 2025)).toHaveLength(1)
  })
})

describe("tolérance de 10 g : petite planche", () => {
  const radis = (surfaceM2: number) => culture({ especeNom: "Radis", surfaceM2, reperes: { n: 40, p2o5: 10, k2o: 40, rendementRef: 1.5 } })
  it("radis sur 9 m², aucun apport : le phosphore n'est pas « couvert »", () => {
    const l = lectureBilan(bilanDePlanche("p1", 2027, [radis(9)], []).elements.p2o5)
    expect(propre(`${l.titre} (${l.detail})`)).not.toContain("couvert")
  })
  it("tomate sur 3 m², aucun apport : le phosphore n'est pas « couvert »", () => {
    const l = lectureBilan(bilanDePlanche("p1", 2027, [culture({ surfaceM2: 3 })], []).elements.p2o5)
    expect(propre(`${l.titre} (${l.detail})`)).not.toContain("couvert")
  })
  it("laitue sur 1 m² (N 90, P 30, K 90), aucun apport : rien n'est « couvert »", () => {
    const b = bilanDePlanche("p1", 2027, [culture({ surfaceM2: 1, reperes: { n: 90, p2o5: 30, k2o: 90, rendementRef: 2.5 } })], [])
    expect((["n", "p2o5", "k2o"] as const).map((e) => propre(lectureBilan(b.elements[e]).titre + " / " + lectureBilan(b.elements[e]).detail)).filter((t) => t.includes("couvert"))).toEqual([])
  })
})

describe("origine de l'état du sol", () => {
  it("trois ans de légumineuses : l'azote n'est pas « faute de repère ou d'apport compté »", () => {
    const haricots = [2024, 2025, 2026].map((annee, i) => culture({ id: i, annee, especeNom: "Haricot", fixeAzote: true, reperes: { n: 30, p2o5: 60, k2o: 200, rendementRef: 1.5 } }))
    const cumul = cumulerBilans([2024, 2025, 2026].map((a) => bilanDePlanche("p1", a, haricots, [{ plancheId: "p1", annee: a, n: 0.1, p2o5: 0.6, k2o: 2 }])))
    expect([etatDuSol(cumul.n, 0), etatDuSol(cumul.p2o5, 0), etatDuSol(cumul.k2o, 0)]).toEqual([null, "normal", "normal"])
    expect(origineEtatDuSol({ n: "cultures", p: "bilan", k: "bilan" })).not.toContain("faute de repère ou d’apport compté")
  })
})

describe("état du sol sans aucune fertilisation notée", () => {
  it("un cumul sans aucun apport noté ne prouve pas un appauvrissement", () => {
    const cumul = cumulerBilans([2024, 2025, 2026].map((a) => bilanDePlanche("p1", a, [culture({ annee: 2026, surfaceM2: 100, reperes: { n: 40, p2o5: 10, k2o: 40, rendementRef: 1.5 } })], [])))
    expect([etatDuSol(cumul.n, 0), etatDuSol(cumul.p2o5, 0), etatDuSol(cumul.k2o, 0)]).toEqual([null, null, null])
  })
})

describe("mots", () => {
  it("ne parle pas d'excédent quand une culture sans repère a pu consommer le reste", () => {
    const l = lectureBilan(ligne({ besoin: 0.1, apport: 0.5, ecart: 0.4, besoinPartiel: true }))
    expect(propre(`${l.titre} (${l.detail})`)).toBe("Couvert pour les cultures renseignées (besoin d’au moins 0,1 kg · apport de 0,5 kg)")
    expect(l.etat).toBe("couvert")
  })
  it("écrit « non compté », pas « au moins 0 kg », quand aucun apport n'a pu être compté", () => {
    const l = lectureBilan(ligne({ besoin: 1, apport: 0, ecart: -1, apportPartiel: true, apportsComptes: 0 }))
    expect(propre(`${l.titre} (${l.detail})`)).toBe("Il manque au plus 1 kg (besoin de 1 kg · apport non compté)")
  })
})
