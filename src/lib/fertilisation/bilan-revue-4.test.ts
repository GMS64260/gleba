/**
 * Défauts relevés par la quatrième relecture du bilan de fumure (2027-01-01) :
 * chaque essai rejoue le scénario du relecteur et attend le comportement corrigé.
 *
 * Trois attentes d'origine ont changé. De petites longueurs refaites chaque année
 * avec des dates différentes, fiches laissées ouvertes, ne se distinguent pas de
 * plusieurs plantations côte à côte : elles comptent toutes, jusqu'à ce qu'on
 * termine les anciennes fiches (l'écran le dit). L'année de l'arrachage compte au
 * prorata aussi quand c'est celle de la fiche. Et une fiche remplacée par une plus
 * récente revient quand celle-ci est close : « dernière » ne borne plus seule les
 * années comptées.
 */
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { BesoinsDesCultures } from "@/components/fertilisation/BilanFumure"
import { bilanDePlanche, campagneDeLApport, culturesDeLaCampagne, type CultureDuBilan } from "./bilan"
import { sejoursDeLaPlanche, surfaceEnCampagne, type PlancheMesuree } from "./sejours"
import { tireur } from "./__tests__/tirage"

const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const culture = (extra: Partial<CultureDuBilan> = {}): CultureDuBilan => ({
  id: 1, plancheId: "p1", annee: 2026, especeNom: "Tomate", surfaceM2: null, reperes: { n: 110, p2o5: 30, k2o: 160, rendementRef: 5 }, fixeAzote: false,
  especeId: "tomate", longueur: null, etapeFaite: true, closeLe: null, couvert: false,
  dateSemis: null, datePlantation: jour("2026-05-10"), dateRecolte: jour("2026-07-15"), finRecolte: jour("2026-09-30"), terminee: null,
  espece: { vivace: false }, ...extra,
})
const fraisier = (annee: number, extra: Partial<CultureDuBilan> = {}) => culture({
  id: annee, annee, especeId: "fraisier", especeNom: "Fraisier", espece: { vivace: true }, reperes: { n: 80, p2o5: 40, k2o: 130, rendementRef: null },
  datePlantation: jour(`${annee}-03-01`), dateRecolte: jour(`${annee}-06-01`), finRecolte: jour(`${annee}-06-30`), ...extra,
})
const persil = (annee: number, extra: Partial<CultureDuBilan> = {}) => culture({
  id: annee, annee, especeId: "persil", especeNom: "Persil", datePlantation: jour(`${annee}-04-01`), dateRecolte: jour(`${annee}-06-01`), finRecolte: jour(`${annee}-10-30`), ...extra,
})
const PLANCHE: PlancheMesuree = { largeur: 1, longueur: 100, surface: 100 }
const lire = (fiches: CultureDuBilan[], annee: number, planche = PLANCHE) => {
  const sejours = sejoursDeLaPlanche(fiches, planche)
  const lues = culturesDeLaCampagne(fiches, annee, sejours).map((c) => ({ ...c, surfaceM2: surfaceEnCampagne(c, fiches, sejours, planche, annee) }))
  const b = bilanDePlanche("p1", annee, lues, [], sejours)
  return { m2: Math.round(b.cultures.reduce((s, c) => s + (c.surfaceM2 ?? 0), 0) * 10) / 10, k: Math.round(b.elements.k2o.besoin * 100) / 100 }
}
const le = (iso: string, cultureId: number | null = null) => ({ date: jour(iso), cultureId })

describe("relais par la place", () => {
  it("aromatiques : 3 m sur une planche de 10 m, une fiche par campagne : 3 m² dès que les anciennes fiches sont terminées", () => {
    const planche = { largeur: 1, longueur: 10, surface: 10 }
    const terminees = [2024, 2025].map((a) => fraisier(a, { longueur: 3, terminee: "x", closeLe: jour(`${a}-12-20`) }))
    expect(lire([...terminees, fraisier(2026, { longueur: 3 })], 2026, planche).m2).toBe(3)
    // Laissées ouvertes, avec chacune sa date : rien ne les distingue de trois plantations de 3 m côte à côte.
    expect(lire([2024, 2025, 2026].map((a) => fraisier(a, { longueur: 3 })), 2026, planche).m2).toBe(9)
  })
  it("même plante évidente (même date de plantation recopiée), 50 m, fiches 2025 et 2026 : 50 m² en 2026", () => {
    const recopiee = { datePlantation: jour("2025-03-01"), longueur: 50 }
    expect(lire([fraisier(2025, recopiee), fraisier(2026, recopiee)], 2026).m2).toBe(50)
  })
  it("50 m de fraisiers (fiches 2025 et 2026) à côté de 50 m de rhubarbe : 100 m² en tout, pas 150", () => {
    const rhubarbe = fraisier(2024, { id: 9, especeId: "rhubarbe", especeNom: "Rhubarbe", longueur: 50 })
    expect(lire([rhubarbe, fraisier(2025, { longueur: 50 }), fraisier(2026, { longueur: 50 })], 2026).m2).toBe(100)
  })
  it("moitié de 2023 en place, moitié de 2024 arrachée et close en octobre 2024, replantée en 2025 : 100 m² en 2025 et 2026", () => {
    const f = [fraisier(2023, { longueur: 50 }), fraisier(2024, { longueur: 50, terminee: "x", closeLe: jour("2024-10-15") }), fraisier(2025, { longueur: 50 })]
    expect([lire(f, 2025).m2, lire(f, 2026).m2]).toEqual([100, 100])
  })
  it("deux fiches de 50 m la même année (deux variétés), une seule refaite en 2025 : 100 m² en 2025, pas 150", () => {
    const f = [fraisier(2024, { longueur: 50 }), fraisier(2024, { id: 2, longueur: 50 }), fraisier(2025, { longueur: 50 })]
    expect(lire(f, 2025).m2).toBe(100)
  })
  it("fraisier 2024 en place ; fiche 2025 close en novembre sans étape cochée : 1,3 kg en 2025 ET en 2026", () => {
    const f = [fraisier(2024), fraisier(2025, { etapeFaite: false, terminee: "x", closeLe: jour("2025-11-15") })]
    expect([2024, 2025, 2026].map((a) => lire(f, a).k)).toEqual([1.3, 1.3, 1.3])
  })
  it("la même avec l'étape cochée", () => {
    const f = [fraisier(2024), fraisier(2025, { terminee: "x", closeLe: jour("2025-11-15") })]
    expect(lire(f, 2026).k).toBe(1.3)
  })
  it("persil (non marqué vivace) 2024 « vivace (continue) », fiche 2025 en cours, 100 m chacune : 100 m² en 2025, pas 200", () => {
    expect(lire([persil(2024, { longueur: 100, terminee: "v", closeLe: jour("2024-11-15") }), persil(2025, { longueur: 100 })], 2025).m2).toBe(100)
  })
  it("la même sans longueur propre : 100 m²", () => {
    expect(lire([persil(2024, { terminee: "v", closeLe: jour("2024-11-15") }), persil(2025)], 2025).m2).toBe(100)
  })
  it("arrondis : deux moitiés (6,17 + 6,18 m) d'une planche de 12,35 m × 0,75 m (9,26 m² enregistrés), trois tiers de 16,7 m sur 50 m", () => {
    const petite = { largeur: 0.75, longueur: 12.35, surface: 9.26 }, serre = { largeur: 1, longueur: 50, surface: 50 }
    expect([
      lire([fraisier(2024, { longueur: 6.17 }), fraisier(2025, { longueur: 6.18 })], 2026, petite).m2,
      lire([2023, 2024, 2025].map((a) => fraisier(a, { longueur: 16.7 })), 2026, serre).m2,
    ]).toEqual([9.3, 50.1])
  })
  it("planche avec une largeur mais sans longueur ni surface : 50 m en 2024, 50 m en 2025, 100 m²", () => {
    expect(lire([fraisier(2024, { longueur: 50 }), fraisier(2025, { longueur: 50 })], 2026, { largeur: 1, longueur: null, surface: null }).m2).toBe(100)
  })
  it("fiche « 2025 » plantée en mars 2026, puis fiche 2026 : toute la planche à la fiche 2026", () => {
    expect(lire([fraisier(2025, { datePlantation: jour("2026-03-01") }), fraisier(2026)], 2026).m2).toBe(100)
  })
})

describe("clôture et mise en place", () => {
  it("une fiche par campagne, celle de 2026 arrachée le 15 avril, tomate le 10 mai : 105 jours de fraisier en plus, 1,97 kg", () => {
    const f = [fraisier(2024), fraisier(2025), fraisier(2026, { terminee: "x", closeLe: jour("2026-04-15") }), culture()]
    // Les fiches de 2024 et 2025 sont restées ouvertes : la plante est partie, mais rien ne le dit d'elles. Terminées, le compte est juste.
    const closes = f.map((c) => (c.annee! < 2026 ? { ...c, terminee: "x", closeLe: jour(`${c.annee}-12-20`) } : c))
    expect(lire(closes, 2026).k).toBe(1.97)
  })
  it("annuelle « Terminée » sans aucune date ni étape (historique saisi pour la rotation) : elle compte pour sa campagne, comme ouverte", () => {
    const f = culture({ annee: 2024, etapeFaite: false, datePlantation: null, dateRecolte: null, finRecolte: null })
    expect([lire([f], 2024).m2, lire([{ ...f, terminee: "x", closeLe: jour("2024-11-01") }], 2024).m2]).toEqual([100, 100])
  })
  it("bornes de la part : 14 et 15 janvier, 31 décembre, bissextile, sans date, avant la campagne", () => {
    const part = (annee: number, iso: string | null, extra = {}) => { const s = sejoursDeLaPlanche([fraisier(2022, { terminee: "x", closeLe: iso ? jour(iso) : null, ...extra })], PLANCHE).get(2022)!; return Math.round(s.part(annee) * 10000) / 10000 }
    expect([part(2026, "2026-01-14"), part(2026, "2026-01-15"), part(2025, "2025-12-31"), part(2024, "2024-12-30"), part(2024, "2024-12-31"), part(2022, null), part(2023, null), part(2022, "2021-06-01")])
      .toEqual([0, Math.round((15 / 365) * 10000) / 10000, 1, Math.round((365 / 366) * 10000) / 10000, 1, 1, 0, 1])
    // Arrachée l'année de sa propre fiche : au prorata aussi, et rien si elle part dans les deux premières semaines.
    expect([part(2022, "2022-04-15"), part(2022, "2022-01-02")]).toEqual([Math.round((105 / 365) * 10000) / 10000, 0])
  })
})

describe("campagne d'un apport", () => {
  it("mâche semée le 1er octobre 2025 sans date de récolte, pommes de terre plantées le 25 mars 2026 : le compost du 10 mars est pour 2026", () => {
    const mache = culture({ id: 2, annee: 2025, especeId: "mache", datePlantation: null, dateSemis: jour("2025-10-01"), dateRecolte: null, finRecolte: null })
    const pdt = culture({ id: 3, especeId: "pdt", datePlantation: jour("2026-03-25") })
    expect(campagneDeLApport(le("2026-03-10"), [mache, pdt])).toBe(2026)
  })
  it("apport du 20 mars 2026 noté sur l'ancienne fiche du fraisier (2024), une fiche 2026 existe : il est pour 2026", () => {
    const f = [fraisier(2024), fraisier(2026)]
    expect([campagneDeLApport(le("2026-03-20"), f), campagneDeLApport(le("2026-03-20", 2024), f)]).toEqual([2026, 2026])
  })
  it("autour d'un arrachage : tant que la plante est là, son année ; après, celle de la culture suivante, même l'an prochain", () => {
    const f = [fraisier(2023, { terminee: "x", closeLe: jour("2025-10-15") }), culture()]
    // Arrachés le 15 octobre 2025, tomate le 10 mai 2026 : le compost du 16 octobre est déjà pour la tomate.
    expect(["2025-10-15", "2025-10-16", "2026-05-09", "2026-11-20"].map((d) => campagneDeLApport(le(d), f))).toEqual([2025, 2026, 2026, 2026])
  })
})

describe("textes", () => {
  const ligne = (extra: object) => renderToStaticMarkup(createElement(BesoinsDesCultures, { cultures: [{ id: 1, especeNom: "Pois", surfaceM2: 0, rendementRef: null, fixeAzote: true, partDeLAnnee: 1, besoin: { n: 0, p2o5: null, k2o: null }, ...extra }] })).replace(/<[^>]+>/g, "")
  it("pois (légumineuse) sans place, repères connus : ne dit pas « non renseigné »", () => { expect(ligne({})).not.toContain("non renseigné") })
  it("fraisier clos le 30 décembre : pas « en place 100 % de l'année »", () => {
    expect(ligne({ especeNom: "Fraisier", fixeAzote: false, surfaceM2: 100, partDeLAnnee: 364 / 365, besoin: { n: 1, p2o5: 1, k2o: 1 } })).not.toContain("100 %")
  })
})

describe("tirages au sort : cohérence d'un séjour", () => {
  const hasard = tireur(20270101)
  const tirer = () => Array.from({ length: 1 + hasard(5) }, (_, id) => {
    const a = 2022 + hasard(5), terminee = [null, null, "x", "x", "v", "NS"][hasard(6)]
    return fraisier(a, { id: id + 1, especeId: `e${hasard(2)}`, longueur: [null, 20, 50, 100][hasard(4)], datePlantation: hasard(8) === 0 ? null : jour(`${a}-0${1 + hasard(9)}-15`), terminee, etapeFaite: hasard(3) > 0,
      closeLe: terminee && hasard(8) > 0 ? new Date(Date.UTC(a + hasard(4), hasard(12), 1 + hasard(28))) : null })
  })
  it("une part positive reste entre la première et la dernière année, entre 0 et 1, et va avec des jours dans l'année", () => {
    const fautes: string[] = []
    const premierJour = (a: number) => Math.floor(Date.UTC(a, 0, 1) / 864e5)
    for (let i = 0; i < 20000; i++) {
      const fiches = tirer()
      for (const [id, s] of sejoursDeLaPlanche(fiches, PLANCHE)) for (let a = 2020; a <= 2031; a++) {
        const p = s.part(a), jours = s.periode(a), dedans = s.premiere !== null && s.premiere <= a && a <= s.derniere
        if ((p > 0 && !dedans) || !(p >= 0 && p <= 1)) fautes.push(`${i} #${id} ${a} part ${p} [${s.premiere}, ${s.derniere}]`)
        if ((p > 0) !== (jours !== null)) fautes.push(`${i} #${id} ${a} part ${p} sans jours, ou l'inverse`)
        if (jours && (jours[0] > jours[1] || jours[0] < premierJour(a) || jours[1] >= premierJour(a + 1))) fautes.push(`${i} #${id} ${a} jours hors de l'année`)
      }
    }
    expect([fautes.length, fautes.slice(0, 5)]).toEqual([0, []])
  })
  it("une même espèce vivace ne demande jamais plus que la planche (fiches ouvertes d'années distinctes, longueurs ≤ planche)", () => {
    const fautes: string[] = []
    for (let i = 0; i < 5000; i++) {
      const fiches = [2022, 2023, 2024, 2025, 2026].filter(() => hasard(2) === 0).map((a) => fraisier(a, { longueur: [null, 20, 50, 100][hasard(4)] }))
      for (const a of [2024, 2026, 2027]) { const { m2 } = lire(fiches, a); if (m2 > 100.01) fautes.push(`${fiches.map((c) => `${c.annee}:${c.longueur}`)} en ${a} : ${m2}`) }
    }
    expect([fautes.length, fautes.slice(0, 5)]).toEqual([0, []])
  })
  it("le bilan liste exactement les fiches qui comptent, et son total est leur somme au prorata", () => {
    const fautes: string[] = []
    for (let i = 0; i < 3000; i++) {
      const fiches = tirer(), sejours = sejoursDeLaPlanche(fiches, PLANCHE), annee = 2022 + hasard(6)
      const lues = fiches.map((c) => ({ ...c, surfaceM2: surfaceEnCampagne(c, fiches, sejours, PLANCHE, annee) }))
      const b = bilanDePlanche("p1", annee, lues, [], sejours)
      const attendues = lues.filter((c) => (sejours.get(c.id)?.part(annee) ?? 0) > 0)
      const total = attendues.reduce((somme, c) => somme + (130 * c.surfaceM2! * sejours.get(c.id)!.part(annee)) / 10_000, 0)
      if (b.cultures.length !== attendues.length || Math.abs(b.elements.k2o.besoin - total) > 1e-9) fautes.push(`${i} en ${annee} : ${b.elements.k2o.besoin} contre ${total}`)
    }
    expect([fautes.length, fautes.slice(0, 5)]).toEqual([0, []])
  })
})
