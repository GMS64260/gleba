/**
 * Défauts relevés par la seconde contre-revue du bilan de fumure (2026-12-31) :
 * chaque essai rejoue le scénario du relecteur et attend le comportement corrigé.
 */
import { describe, expect, it } from "vitest"
import { saisonParDefaut } from "@/lib/cultures/saison-culture"
import { lectureBilan } from "./affichage"
import { campagneDeLApport, culturesDeLaCampagne, etatDuSol, type BilanElement, type CultureDuBilan } from "./bilan"

const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const propre = (t: string) => t.replace(/[\u00a0\u202f]/g, " ")
const culture = (extra: Partial<CultureDuBilan> = {}): CultureDuBilan => ({
  id: 1, plancheId: "p1", annee: 2026, especeNom: "Tomate", surfaceM2: 100, reperes: { n: 110, p2o5: 30, k2o: 160, rendementRef: 5 }, fixeAzote: false,
  especeId: "tomate", longueur: null, etapeFaite: true, closeLe: null, couvert: false,
  dateSemis: null, datePlantation: jour("2026-05-10"), dateRecolte: jour("2026-07-15"), finRecolte: jour("2026-09-30"), terminee: null,
  espece: { vivace: false }, ...extra,
})
const le = (iso: string) => ({ date: jour(iso), cultureId: null })
const tomate27 = culture({ id: 27, annee: 2027, datePlantation: jour("2027-05-10"), dateRecolte: jour("2027-07-15"), finRecolte: jour("2027-09-30") })

describe("campagne d'un apport", () => {
  // Convention de l'application : une culture d'hiver porte l'année de sa plantation (cultures-du-plan.ts, saison-culture.ts).
  const ail25 = culture({ id: 2, annee: 2025, especeNom: "Ail", datePlantation: jour("2025-10-20"), dateRecolte: jour("2026-06-25"), finRecolte: jour("2026-07-01") })
  const poireau26 = culture({ id: 3, annee: 2026, especeNom: "Poireau", datePlantation: jour("2026-07-10"), dateRecolte: jour("2026-10-15"), finRecolte: jour("2026-12-15") })

  it("témoin : l'application range l'ail planté le 20/10/2025 dans la saison 2025", () => {
    expect(saisonParDefaut({ datePlantation: "2025-10-20" }, null, new Date("2025-10-20T10:00:00Z"))).toBe(2025)
  })
  it("azote de mars sur l'ail en pleine pousse (récolté fin juin) : à l'ail, pas au poireau planté en juillet", () => {
    expect(campagneDeLApport(le("2026-03-01"), [ail25, poireau26])).toBe(2025)
  })
  it("sans poireau derrière, le même apport revient bien à l'ail", () => {
    expect(campagneDeLApport(le("2026-03-01"), [ail25])).toBe(2025)
  })
  it("tomate sans date de récolte, radis intercalé : l'apport du 10/07/2026 reste à la tomate 2026, pas à celle de 2027", () => {
    const tomate26SansFin = culture({ id: 4, dateRecolte: null, finRecolte: null })
    const radis = culture({ id: 5, especeNom: "Radis", datePlantation: null, dateSemis: jour("2026-05-15"), dateRecolte: jour("2026-06-10"), finRecolte: jour("2026-06-15") })
    expect(campagneDeLApport(le("2026-07-10"), [tomate26SansFin, radis, tomate27])).toBe(2026)
  })
  it("bornes : jour de plantation, jour de fin, veille, ail d'octobre daté de l'année suivante, culture sans date, apport avant tout", () => {
    const t26 = culture()
    const ail27 = culture({ id: 6, annee: 2027, datePlantation: jour("2026-10-20"), dateRecolte: jour("2027-06-25"), finRecolte: null })
    const sansDate = culture({ id: 7, annee: 2028, datePlantation: null, dateRecolte: null, finRecolte: null })
    const c = [t26, ail27, sansDate]
    expect([
      campagneDeLApport(le("2026-05-10"), c), campagneDeLApport(le("2026-09-30"), c), campagneDeLApport(le("2026-10-01"), c),
      campagneDeLApport(le("2026-10-20"), c), campagneDeLApport(le("2027-03-01"), c), campagneDeLApport(le("2025-11-05"), c),
      campagneDeLApport(le("2020-03-01"), c), campagneDeLApport(le("2026-03-01"), [sansDate]),
    ]).toEqual([2026, 2026, 2027, 2027, 2027, 2026, 2020, 2026])
  })
  it("cohérence : un apport fait sous une culture qui demande quelque chose tombe toujours dans une campagne où une culture compte", () => {
    let graine = 12345
    const hasard = (n: number) => { graine = (graine * 1103515245 + 12345) % 2147483648; return graine % n }
    const orphelins: string[] = []
    for (let i = 0; i < 20000; i++) {
      const cultures = Array.from({ length: 1 + hasard(4) }, (_, id) => {
        const a = 2023 + hasard(4), debut = new Date(Date.UTC(a, hasard(12), 1 + hasard(28)))
        const fin = hasard(4) === 0 ? null : new Date(debut.getTime() + (20 + hasard(300)) * 86_400_000)
        const vivace = hasard(4) === 0, terminee = [null, null, "x", "v"][hasard(4)]
        return culture({ id, especeId: `espece-${id}`, annee: a + (debut.getUTCMonth() >= 9 ? hasard(2) : 0), datePlantation: debut, dateRecolte: fin, finRecolte: fin, espece: { vivace }, terminee,
          closeLe: vivace && terminee === "x" ? new Date(debut.getTime() + hasard(900) * 86_400_000) : null })
      })
      const date = new Date(Date.UTC(2023 + hasard(4), hasard(12), 1 + hasard(28)))
      const annee = campagneDeLApport({ date, cultureId: null }, cultures)
      const sous = cultures.some((c) => c.datePlantation! <= date && (c.dateRecolte ? date <= c.dateRecolte : false))
      if (sous && culturesDeLaCampagne(cultures, annee).length === 0) orphelins.push(`${date.toISOString().slice(0, 10)} → ${annee}`)
    }
    expect(orphelins).toEqual([])
  })
})

describe("mots", () => {
  const ligne = (extra: Partial<BilanElement> = {}): BilanElement => ({ besoin: 1, besoinPartiel: false, besoinInconnu: false, surfaceInconnue: false, sansPlace: false, sansCulture: false, apport: 1, apportsComptes: 1, apportPartiel: false, ecart: 0, ...extra })
  it("légumineuse (besoin d'azote nul) et trace d'azote : le bilan ne parle pas d'excédent", () => {
    expect(propre(lectureBilan(ligne({ besoin: 0, apport: 0.0004, ecart: 0.0004 })).titre)).toBe("Besoin couvert")
  })
  it("un seul apport noté sur trois campagnes, au besoin de l'année : le cumul ne prouve pas un appauvrissement", () => {
    // 0,3 kg de P2O5 demandés par an, notés en entier la seule année où la ferme note : deux campagnes sans note.
    const cumul = ligne({ besoin: 0.9, apport: 0.3, ecart: -0.6, apportsComptes: 1 })
    expect(etatDuSol(cumul, 2)).toBeNull()
    // La ferme notait les trois années : le manque est prouvé.
    expect(etatDuSol(cumul, 0)).toBe("depleted")
    // Ce qui est noté dépasse déjà une fois et demie les besoins : « enrichi » tient, notes manquantes ou pas.
    expect(etatDuSol(ligne({ besoin: 0.9, apport: 1.5, ecart: 0.6 }), 2)).toBe("enriched")
  })
})
