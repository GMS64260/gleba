/**
 * Défauts relevés par la cinquième relecture du bilan de fumure (2027-01-01) :
 * scénarios de ferme calculés à la main par le relecteur, et comportement
 * corrigé. Le simulateur de planches qu'il a écrit est dans `bilan-simule.test.ts`.
 */
import { describe, expect, it } from "vitest"
import { bilanDePlanche, campagneDeLApport, culturesDeLaCampagne, type CultureDuBilan } from "./bilan"
import { sejoursDeLaPlanche, surfaceEnCampagne } from "./sejours"

const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const culture = (extra: Partial<CultureDuBilan> = {}): CultureDuBilan => ({
  id: 1, plancheId: "p1", annee: 2026, especeNom: "Tomate", surfaceM2: null, reperes: { n: 110, p2o5: 30, k2o: 160, rendementRef: 5 }, fixeAzote: false,
  especeId: "tomate", longueur: null, etapeFaite: true, closeLe: null, couvert: false,
  dateSemis: null, datePlantation: jour("2026-05-10"), dateRecolte: jour("2026-07-15"), finRecolte: jour("2026-09-30"), terminee: null,
  espece: { vivace: false }, ...extra,
})
let suite = 1000
/** Une plantation de vivace : espèce, campagne, longueur, jour de plantation, jour de clôture (ou « v »). */
const vivace = (especeId: string, annee: number | null, longueur: number | null, plantee: string, close?: string, extra: Partial<CultureDuBilan> = {}) => culture({
  id: ++suite, annee, especeId, especeNom: especeId, longueur, espece: { vivace: true }, reperes: { n: 80, p2o5: 40, k2o: 130, rendementRef: null },
  datePlantation: jour(plantee), dateRecolte: null, finRecolte: null,
  ...(close === "v" ? { terminee: "v", closeLe: jour(`${annee}-11-15`) } : close ? { terminee: "x", closeLe: jour(close) } : {}), ...extra,
})
const planche = (longueur: number) => ({ largeur: 1, longueur, surface: longueur })
const r1 = (n: number) => Math.round(n * 10) / 10
/** m² au prorata de la présence, par espèce et en tout ; `k` : potasse du bilan, en kg. */
const lire = (fiches: CultureDuBilan[], annee: number, p: Parameters<typeof surfaceEnCampagne>[3] = planche(100)) => {
  const sejours = sejoursDeLaPlanche(fiches, p)
  const lues = culturesDeLaCampagne(fiches, annee, sejours).map((c) => ({ ...c, surfaceM2: surfaceEnCampagne(c, fiches, sejours, p, annee) }))
  const par: Record<string, number> = {}
  for (const c of lues) par[c.especeId] = (par[c.especeId] ?? 0) + (c.surfaceM2 ?? 0) * sejours.get(c.id)!.part(annee)
  return { par, total: r1(Object.values(par).reduce((s, v) => s + v, 0)), k: Math.round(bilanDePlanche("p1", annee, lues, [], sejours).elements.k2o.besoin * 100) / 100 }
}
const le = (iso: string, cultureId: number | null = null) => ({ date: jour(iso), cultureId })

describe("une autre vivace part ou arrive en cours d'année : sa place aussi", () => {
  it("rhubarbe (50 m) arrachée le 20 février, replantée en fraisiers ; l'autre moitié, en fraisiers depuis 2024, n'a pas bougé", () => {
    const f = [vivace("rhubarbe", 2022, 50, "2022-03-15", "2026-02-20"), vivace("fraisier", 2024, 50, "2024-03-15"), vivace("fraisier", 2026, 50, "2026-03-20")]
    expect([2025, 2027].map((a) => r1(lire(f, a).par.fraisier))).toEqual([50, 100])
    // 2026 : la nouvelle moitié l'année entière, l'ancienne dès que la rhubarbe laisse la place, 51 jours de rhubarbe.
    expect([r1(lire(f, 2026).par.fraisier), r1(lire(f, 2026).par.rhubarbe), lire(f, 2026).k]).toEqual([93, 7, 1.3])
  })
  it("rhubarbe remplacée par du thym au printemps sur le dernier tiers : les deux tiers de fraisiers gardent leurs 60 m²", () => {
    const f = [vivace("fraisier", 2023, 30, "2023-03-15"), vivace("fraisier", 2024, 30, "2024-03-15"), vivace("rhubarbe", 2020, 30, "2020-03-15", "2026-03-10"), vivace("thym", 2026, 30, "2026-04-01")]
    expect([2024, 2025, 2026, 2027].map((a) => r1(lire(f, a, planche(90)).par.fraisier))).toEqual([60, 60, 60, 60])
  })
  it("aromatiques de 5 m : la sauge cède à du romarin en avril, les deux rangs de ciboulette n'ont pas bougé", () => {
    const f = [vivace("ciboulette", 2022, 5, "2022-04-01"), vivace("ciboulette", 2024, 5, "2024-04-01"), vivace("menthe", 2022, 5, "2022-04-01"), vivace("sauge", 2022, 5, "2022-04-01", "2026-03-20"), vivace("romarin", 2026, 5, "2026-04-05")]
    expect([2025, 2026, 2027].map((a) => r1(lire(f, a, planche(20)).par.ciboulette))).toEqual([10, 10, 10])
  })
})

describe("arrachage d'une vivace tenue par une fiche par campagne", () => {
  const chaine = (ancienne: "v" | "x") => [2023, 2024, 2025].map((a) => vivace("fraisier", a, 100, `${a}-03-15`, ancienne === "v" ? "v" : `${a}-11-15`))
  it.each(["x", "v"] as const)("anciennes fiches « %s », la dernière terminée le 15 juillet 2026 : 196 jours, puis plus rien", (ancienne) => {
    const f = [...chaine(ancienne), vivace("fraisier", 2026, 100, "2026-03-15", "2026-07-15")]
    expect([2025, 2026, 2027].map((a) => lire(f, a).total)).toEqual([100, 53.7, 0])
  })
  it("arrachés le 15 avril, tomates le 10 mai : 105 jours de fraisiers et les tomates, 1,97 kg", () => {
    const f = [...chaine("v"), vivace("fraisier", 2026, 100, "2026-03-15", "2026-04-15"), culture({ id: 7, longueur: 100 })]
    expect([lire(f, 2026).k, lire(f, 2027).par.fraisier]).toEqual([1.97, undefined])
  })
  it("persil (espèce annuelle) « vivace (continue) » en 2024, ressemé et terminé en 2025 : plus rien en 2026", () => {
    const persil = (annee: number, extra: Partial<CultureDuBilan>) => culture({ id: annee, annee, especeId: "persil", longueur: 100, datePlantation: jour(`${annee}-04-01`), dateRecolte: jour(`${annee}-06-01`), finRecolte: jour(`${annee}-10-30`), ...extra })
    const f = [persil(2024, { terminee: "v", closeLe: jour("2024-11-15") }), persil(2025, { terminee: "x", closeLe: jour("2025-11-02") })]
    expect([2024, 2025, 2026].map((a) => lire(f, a).total)).toEqual([100, 100, 0])
  })
})

describe("« au bout de l'année » : pour une fiche de l'année, pas pour un arrachage", () => {
  it("fraisiers de 2023 arrachés le 20 mars 2026, tomates en mai : créer la fiche 2027 ne change pas 2026", () => {
    const f = [vivace("fraisier", 2023, 100, "2023-03-15", "2026-03-20"), culture({ id: 7, longueur: 100 })]
    expect([lire(f, 2026).k, lire([...f, vivace("fraisier", 2027, 100, "2027-03-15")], 2026).k]).toEqual([1.88, 1.88])
  })
  it("deux moitiés plantées en 2023, l'une arrachée le 20 mars 2025 et replantée en mars 2026 : 79 jours de la première", () => {
    const f = [vivace("fraisier", 2023, 50, "2023-03-15", "2025-03-20"), vivace("fraisier", 2023, 50, "2023-03-15"), vivace("fraisier", 2026, 50, "2026-03-15")]
    expect([2024, 2025, 2026].map((a) => lire(f, a).total)).toEqual([100, 60.8, 100])
  })
  it("une fiche par campagne, arrachés le 1er juillet et replantés en septembre, fiche suivante créée : 182 jours et une année", () => {
    const f = [vivace("fraisier", 2024, 50, "2024-03-15", "2024-12-20"), vivace("fraisier", 2025, 50, "2025-03-15", "2025-07-01"), vivace("fraisier", 2025, 50, "2025-09-03", "2025-12-20"), vivace("fraisier", 2026, 50, "2026-03-15")]
    expect([2024, 2025, 2026].map((a) => lire(f, a).total)).toEqual([50, 74.9, 50])
  })
})

describe("fiche de l'année datée d'après sa clôture", () => {
  it("fraisiers en place, fiche 2025 datée du 20 août par l'itinéraire, récoltée en juin et terminée le 10 juillet, fiche 2026 créée : l'année entière", () => {
    const f = [vivace("fraisier", 2025, 50, "2025-08-20", "2025-07-10"), vivace("fraisier", 2026, 50, "2026-08-20")]
    expect([2025, 2026].map((a) => [lire(f, a).total, lire(f, a).k])).toEqual([[50, 0.65], [50, 0.65]])
  })
})

describe("« vivace (continue) » et deux plantations côte à côte", () => {
  it("la marque dit que la suite est sur la fiche suivante ; laissée ouverte, l'ancienne plantation compte aussi", () => {
    const suivante = () => vivace("fraisier", 2025, 50, "2025-03-15")
    expect([2024, 2026].map((a) => lire([vivace("fraisier", 2024, 50, "2024-03-15", "v"), suivante()], a).total)).toEqual([50, 50])
    expect([2024, 2026].map((a) => lire([vivace("fraisier", 2024, 50, "2024-03-15"), suivante()], a).total)).toEqual([50, 100])
  })
  it("une suite qui n'a jamais existé ne prend pas la main : abandonnée avant sa date, ou « non significative »", () => {
    const ancienne = () => vivace("fraisier", 2024, 50, "2024-03-15", "v")
    expect(lire([ancienne(), vivace("fraisier", 2025, 50, "2025-04-15", "2025-02-01", { etapeFaite: false })], 2026).total).toBe(50)
    expect(lire([ancienne(), vivace("fraisier", 2025, 50, "2025-04-15", undefined, { terminee: "NS" })], 2026).total).toBe(50)
  })
})

describe("renouvellement par tiers, par moitié ; dimensions incomplètes", () => {
  it("tiers de 30 m refaits sur quatre ans, clôtures en juillet, mars et novembre : la planche pleine, jamais plus", () => {
    const f = [
      vivace("fraisier", 2021, 30, "2021-03-15", "2024-07-20"), vivace("fraisier", 2024, 30, "2024-08-25"),
      vivace("fraisier", 2022, 30, "2022-03-15", "2025-03-10"), vivace("fraisier", 2025, 30, "2025-04-05"),
      vivace("fraisier", 2023, 30, "2023-03-15", "2026-11-20"), vivace("fraisier", 2027, 30, "2027-03-20"),
    ]
    // 2026 : 60 m² et 324 jours du troisième tiers.
    expect([2023, 2024, 2025, 2026, 2027].map((a) => lire(f, a, planche(90)).total)).toEqual([90, 90, 90, 86.6, 90])
  })
  it("moitiés arrachées en juillet et replantées au printemps suivant : 100, puis 50 et le prorata", () => {
    const f = [vivace("fraisier", 2022, 50, "2022-03-15", "2025-07-15"), vivace("fraisier", 2023, 50, "2023-03-15", "2026-07-15"), vivace("fraisier", 2026, 50, "2026-03-20"), vivace("fraisier", 2027, 50, "2027-03-20")]
    expect([2024, 2025, 2026, 2027].map((a) => lire(f, a).total)).toEqual([100, 76.8, 76.8, 100])
  })
  it("vivace sans année (ancienne ligne), puis fiche 2025 : une plante, une planche", () => {
    const f = [vivace("fraisier", null, null, "2023-04-01"), vivace("fraisier", 2025, null, "2025-03-15")]
    expect([2022, 2023, 2024, 2025, 2026].map((a) => lire(f, a).total)).toEqual([0, 100, 100, 100, 100])
  })
  it("planche qui n'a que sa surface : deux fiches, une seule planche ; qui n'a que sa largeur : la longueur de la culture suffit", () => {
    const f = [vivace("fraisier", 2024, 30, "2024-03-15"), vivace("fraisier", 2025, 20, "2025-03-15")]
    expect([2024, 2025, 2026].map((a) => lire(f, a, { surface: 50, largeur: null, longueur: null }).total)).toEqual([50, 50, 50])
    expect(lire([vivace("fraisier", 2024, 25, "2024-03-15")], 2026, { largeur: 1.2, longueur: null, surface: null }).total).toBe(30)
  })
})

describe("apports autour d'une vivace", () => {
  it("noté sur la fiche 2025, terminée dix jours plus tard au profit de celle de 2026 : il suit la plante", () => {
    const [a, b] = [vivace("fraisier", 2025, 50, "2025-03-15", "2026-02-20"), vivace("fraisier", 2026, 50, "2026-03-15")]
    expect([campagneDeLApport(le("2026-02-10", a.id), [a, b]), campagneDeLApport(le("2025-10-15", a.id), [a, b]), campagneDeLApport(le("2026-02-10"), [a, b])]).toEqual([2026, 2025, 2026])
  })
  it("noté par erreur sur une fiche d'une plante arrachée depuis : la dernière année où elle a compté", () => {
    const [a, b] = [vivace("fraisier", 2024, 100, "2024-03-15", "v"), vivace("fraisier", 2025, 100, "2025-03-15", "2025-07-15")]
    expect([a.id, b.id].map((id) => campagneDeLApport(le("2026-03-20", id), [a, b]))).toEqual([2025, 2025])
  })
  it("compost d'octobre pour des fraisiers plantés en octobre, fiche de l'année suivante : l'année suivante", () => {
    const f = vivace("fraisier", 2027, 50, "2026-10-15")
    expect([campagneDeLApport(le("2026-10-10", f.id), [f]), campagneDeLApport(le("2026-10-10"), [f]), campagneDeLApport(le("2026-11-20"), [f])]).toEqual([2027, 2027, 2027])
  })
  it("notés sur une vivace passée ensuite « non significative » : chacun garde son année", () => {
    const f = vivace("fraisier", 2023, 100, "2023-03-15", undefined, { terminee: "NS" })
    expect(["2024-03-20", "2025-03-20", "2026-03-20"].map((d) => campagneDeLApport(le(d, f.id), [f]))).toEqual([2024, 2025, 2026])
  })
})
