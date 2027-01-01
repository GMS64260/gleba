/**
 * Défauts relevés par la troisième contre-revue du bilan de fumure (2026-12-31) :
 * chaque essai rejoue le scénario du relecteur et attend le comportement corrigé.
 *
 * Trois essais d'origine ne sont pas repris tels quels. Les bornes de 89, 90 et
 * 91 jours n'existent plus : l'année de clôture compte au prorata (essais dans
 * `sejours.test.ts`). Un apport nommé sur une vivace close en février revient à
 * l'année de sa clôture, puisqu'elle y compte désormais pour sa part. Et une
 * espèce annuelle marquée « vivace (continue) » puis close perd toujours ses
 * années intermédiaires : rien ne la distingue d'une annuelle close en retard,
 * qu'on ferait sinon compter des années de trop.
 *
 * Depuis la quatrième relecture, la place se juge année par année : une fiche
 * ouverte remplacée par une plus récente revient l'année où celle-ci n'est plus là.
 */
import { describe, expect, it } from "vitest"
import { campagneDeLApport, culturesDeLaCampagne, type CultureDuBilan } from "./bilan"
import { compteEn, sejoursDeLaPlanche, surfaceEnCampagne } from "./sejours"
import { tireur } from "./__tests__/tirage"

const jour = (iso: string) => new Date(`${iso}T00:00:00.000Z`)
const culture = (extra: Partial<CultureDuBilan> = {}): CultureDuBilan => ({
  id: 1, plancheId: "p1", annee: 2026, especeNom: "Tomate", surfaceM2: null, reperes: { n: 110, p2o5: 30, k2o: 160, rendementRef: 5 }, fixeAzote: false,
  especeId: "tomate", longueur: null, etapeFaite: true, closeLe: null, couvert: false,
  dateSemis: null, datePlantation: jour("2026-05-10"), dateRecolte: jour("2026-07-15"), finRecolte: jour("2026-09-30"), terminee: null,
  espece: { vivace: false }, ...extra,
})
const fraisier = (annee: number, extra: Partial<CultureDuBilan> = {}) => culture({
  id: annee, annee, especeId: "fraisier", especeNom: "Fraisier", espece: { vivace: true },
  datePlantation: jour(`${annee}-03-01`), dateRecolte: jour(`${annee}-06-01`), finRecolte: jour(`${annee}-06-30`), ...extra,
})
const PLANCHE = { largeur: 1, longueur: 100, surface: 100 }
/** « Fraisier 2024 : 50 » pour chaque culture comptée dans la campagne. */
const lire = (fiches: CultureDuBilan[], annee: number) => {
  const sejours = sejoursDeLaPlanche(fiches, PLANCHE)
  return culturesDeLaCampagne(fiches, annee, sejours).map((c) => `${c.especeNom} ${c.annee} : ${Math.round(surfaceEnCampagne(c, fiches, sejours, PLANCHE, annee)! * 10) / 10}`)
}
const annees = (fiches: CultureDuBilan[], id: number) => {
  const sejours = sejoursDeLaPlanche(fiches, PLANCHE)
  return [2022, 2023, 2024, 2025, 2026, 2027, 2028].filter((a) => compteEn(sejours.get(id), a))
}
const le = (iso: string) => ({ date: jour(iso), cultureId: null })

describe("relais d'une vivace", () => {
  it("fraisiers plantés en deux fois, 50 m en 2024 puis les 50 m restants en 2025 : 100 m² demandent leur fumure en 2026", () => {
    expect(lire([fraisier(2024, { longueur: 50 }), fraisier(2025, { longueur: 50 })], 2026)).toEqual(["Fraisier 2024 : 50", "Fraisier 2025 : 50"])
  })
  it("la même plante refaite chaque année sur toute la planche (longueur remplie par le formulaire) ne compte qu'une fois", () => {
    expect(lire([fraisier(2024, { longueur: 100 }), fraisier(2025, { longueur: 100 })], 2026)).toEqual(["Fraisier 2025 : 100"])
  })
  it("fiche 2025 close sans étape cochée, fraisier de 2024 toujours en place : une plante, une fumure en 2025", () => {
    // La fiche de l'année tient la planche jusqu'au 15 novembre, l'ancienne ensuite : 100 m² à elles deux sur l'année.
    const fiches = [fraisier(2024), fraisier(2025, { terminee: "x", etapeFaite: false, closeLe: jour("2025-11-15") })]
    const sejours = sejoursDeLaPlanche(fiches, PLANCHE)
    const surLAnnee = fiches.reduce((somme, c) => somme + (surfaceEnCampagne(c, fiches, sejours, PLANCHE, 2025) ?? 0) * sejours.get(c.id)!.part(2025), 0)
    expect(Math.round(surLAnnee * 10) / 10).toBe(100)
  })
  it("fiches 2024, 2025 et 2026 portant la vraie date de plantation (mars 2024) : la laitue de 2025 partage avec UN fraisier, pas deux", () => {
    const recopiee = { datePlantation: jour("2024-03-01") }
    const laitue = culture({ id: 9, annee: 2025, especeId: "laitue", especeNom: "Laitue", datePlantation: jour("2025-04-01"), dateRecolte: jour("2025-06-01"), finRecolte: jour("2025-06-01") })
    const fiches = [fraisier(2024, recopiee), fraisier(2025, recopiee), fraisier(2026, recopiee), laitue]
    expect(lire(fiches, 2025).filter((l) => l.startsWith("Laitue"))).toEqual(["Laitue 2025 : 50"])
  })
  it("avec une seule fiche fraisier, la laitue a 50 m²", () => {
    const laitue = culture({ id: 9, annee: 2025, especeId: "laitue", especeNom: "Laitue", datePlantation: jour("2025-04-01"), dateRecolte: jour("2025-06-01"), finRecolte: jour("2025-06-01") })
    expect(lire([fraisier(2024), laitue], 2025).filter((l) => l.startsWith("Laitue"))).toEqual(["Laitue 2025 : 50"])
  })
  it("trois fiches en chaîne, fiche « non significative » et fiche d'une autre variété au milieu", () => {
    const f = [fraisier(2023), fraisier(2024, { terminee: "NS" }), fraisier(2025, { terminee: "x", closeLe: jour("2025-12-01") }), fraisier(2027)]
    // La fiche de 2025 est close le 1er décembre 2025 et celle de 2027 n'est pas encore là : la fiche de 2023,
    // restée ouverte, tient la planche en décembre 2025 et toute l'année 2026.
    expect([annees(f, 2023), annees(f, 2024), annees(f, 2025), annees(f, 2027)]).toEqual([[2023, 2024, 2025, 2026], [], [2025], [2027, 2028]])
  })
  it("relais daté avant la fiche relayée : la campagne change quand même de fiche, sans séjour à l'envers", () => {
    const f = [fraisier(2025), fraisier(2026, { datePlantation: jour("2023-04-01") })]
    expect([annees(f, 2025), annees(f, 2026)]).toEqual([[2025], [2026, 2027, 2028]])
    for (const s of sejoursDeLaPlanche(f, PLANCHE).values()) for (const a of [2025, 2026]) { const jours = s.periode(a); expect(jours === null || jours[0] <= jours[1]).toBe(true) }
  })
})

describe("clôture", () => {
    it("une clôture le 31 décembre à 23 h 30 UTC est du 1er janvier à Paris, et ne fait pas compter l'année qui commence", () => {
    expect(annees([fraisier(2023, { terminee: "x", closeLe: new Date("2025-12-31T23:30:00.000Z") })], 2023)).toEqual([2023, 2024, 2025])
  })
  it("fraisier de 2023 dont aucune étape n'a été cochée : le clore fin 2026 ne retire pas son besoin des bilans 2024 et 2025", () => {
    const ouvert = annees([fraisier(2023, { etapeFaite: false })], 2023).filter((a) => a <= 2026)
    const clos = annees([fraisier(2023, { etapeFaite: false, terminee: "x", closeLe: jour("2026-11-30") })], 2023)
    expect({ ouvert, clos }).toEqual({ ouvert: [2023, 2024, 2025, 2026], clos: [2023, 2024, 2025, 2026] })
  })
  it("clôture antérieure à la plantation : la fiche compte pour sa campagne, sans surface négative ni infinie", () => {
    const f = fraisier(2026, { datePlantation: jour("2026-09-01"), terminee: "x", closeLe: jour("2026-02-01") })
    expect(lire([f], 2026)).toEqual(["Fraisier 2026 : 100"])
  })
})

describe("campagne d'un apport", () => {
  const poireau25 = culture({ id: 2, annee: 2025, especeId: "poireau", especeNom: "Poireau", datePlantation: jour("2025-07-10"), dateRecolte: jour("2025-11-01"), finRecolte: jour("2026-03-31") })
  const tomate26 = culture({ id: 3 })
  it("seuil : 31 jours avant la fin, à la culture en place ; 30 et 29, à la suivante", () => {
    expect(["2026-02-28", "2026-03-01", "2026-03-02", "2026-03-31", "2026-04-01"].map((d) => campagneDeLApport(le(d), [poireau25, tomate26]))).toEqual([2025, 2026, 2026, 2026, 2026])
  })
  it("ail d'octobre 2025 SANS date de récolte, laitue en juillet 2026 : l'azote du 20 mars est à l'ail (une fin supposée n'est pas une fin proche)", () => {
    const ail = culture({ id: 4, annee: 2025, especeId: "ail", especeNom: "Ail", datePlantation: jour("2025-10-20"), dateRecolte: null, finRecolte: null })
    const laitue = culture({ id: 5, especeId: "laitue", especeNom: "Laitue", datePlantation: jour("2026-07-10"), dateRecolte: jour("2026-09-10"), finRecolte: jour("2026-09-10") })
    expect(["2026-03-01", "2026-03-20", "2026-04-10"].map((d) => campagneDeLApport(le(d), [ail, laitue]))).toEqual([2025, 2025, 2025])
  })
  it("apport le jour du relais, la veille, et entre la clôture et la fiche suivante", () => {
    const f = [fraisier(2025), fraisier(2026)]
    expect(["2025-12-31", "2026-01-15", "2026-02-28", "2026-03-01"].map((d) => campagneDeLApport(le(d), f))).toEqual([2025, 2026, 2026, 2026])
  })
  it("apport nommé : sa culture, même « non significative » ; une vivace close en février le garde pour l'année où elle est partie", () => {
    const ns = culture({ id: 7, annee: 2025, terminee: "NS" })
    const f = fraisier(2023, { terminee: "x", closeLe: jour("2026-02-15") })
    // Arrachée le 15 février, elle compte en 2026 pour sa part de l'année : son apport de janvier aussi.
    expect([campagneDeLApport({ date: jour("2026-03-01"), cultureId: 7 }, [ns, tomate26]), campagneDeLApport({ date: jour("2026-01-20"), cultureId: 2023 }, [f])]).toEqual([2025, 2026])
  })
  it("cultures d'hiver de campagnes différentes en place ensemble", () => {
    const ail27 = culture({ id: 8, annee: 2027, especeId: "ail", datePlantation: jour("2026-10-20"), dateRecolte: jour("2027-06-25"), finRecolte: null })
    const poireau26 = culture({ id: 9, annee: 2026, especeId: "poireau", datePlantation: jour("2026-07-10"), dateRecolte: jour("2026-11-01"), finRecolte: jour("2027-03-20") })
    expect([campagneDeLApport(le("2026-12-01"), [ail27, poireau26]), campagneDeLApport(le("2027-02-01"), [ail27, poireau26])]).toEqual([2026, 2027])
  })
})

describe("tirages au sort", () => {
  const hasard = tireur(987654321)
  const tirer = () => Array.from({ length: 1 + hasard(6) }, (_, id) => {
    const a = 2022 + hasard(5), debut = hasard(6) === 0 ? null : new Date(Date.UTC(a, hasard(12), 1 + hasard(28)))
    const fin = !debut || hasard(4) === 0 ? null : new Date(debut.getTime() + hasard(320) * 86_400_000)
    const terminee = [null, null, "x", "x", "v", "NS"][hasard(6)]
    return culture({
      id: id + 1, annee: hasard(12) === 0 ? null : a + hasard(3) - 1, especeId: `e${hasard(3)}`, longueur: [null, null, 30, 60, 150][hasard(5)],
      datePlantation: debut, dateRecolte: fin, finRecolte: fin, espece: { vivace: hasard(2) === 0 }, terminee, etapeFaite: hasard(4) > 0,
      closeLe: terminee ? new Date(Date.UTC(2021 + hasard(7), hasard(12), 1 + hasard(28), hasard(24))) : null,
    })
  })
  it("la surface est toujours finie, jamais négative, jamais plus que la planche pour une culture sans longueur propre", () => {
    const fautes: string[] = []
    for (let i = 0; i < 20000; i++) {
      const fiches = tirer(), sejours = sejoursDeLaPlanche(fiches, PLANCHE)
      for (const annee of [2022, 2024, 2026, 2028]) for (const c of culturesDeLaCampagne(fiches, annee, sejours)) {
        const s = surfaceEnCampagne(c, fiches, sejours, PLANCHE, annee)
        if (s === null || !Number.isFinite(s) || s < 0 || (c.longueur === null && s > 100 + 1e-9)) fautes.push(`${i} ${annee} ${s}`)
      }
      for (const s of sejours.values()) if (s.debut !== null && s.fin !== null && s.fin < s.debut) fautes.push(`${i} séjour à l'envers`)
    }
    expect(fautes.slice(0, 5)).toEqual([])
  })
  it("un apport fait un jour où une culture qui demande est sur la planche tombe dans une campagne où une culture compte (relais, variétés, fiches abandonnées compris)", () => {
    const orphelins: string[] = []
    let sous = 0
    for (let i = 0; i < 20000; i++) {
      const fiches = tirer(), sejours = sejoursDeLaPlanche(fiches, PLANCHE)
      const date = new Date(Date.UTC(2022 + hasard(6), hasard(12), 1 + hasard(28))), rang = Math.floor(date.getTime() / 86_400_000)
      const annee = date.getUTCFullYear()
      if (!fiches.some((c) => { const s = sejours.get(c.id), jours = c.espece?.vivace || c.terminee === "v" ? s?.periode(annee) : s?.datee && s.debut !== null && s.fin !== null ? [s.debut, s.fin] : null; return !!jours && jours[0] <= rang && rang <= jours[1] })) continue
      sous++
      const campagne = campagneDeLApport({ date, cultureId: null }, fiches, sejours)
      if (culturesDeLaCampagne(fiches, campagne, sejours).length === 0) orphelins.push(`${i} ${date.toISOString().slice(0, 10)} → ${campagne}`)
    }
    expect(sous).toBeGreaterThan(5000)
    expect(orphelins.slice(0, 5)).toEqual([])
  })
  it("clore une vivace dont une étape est faite ne change rien aux campagnes d'avant la clôture", () => {
    const fautes: string[] = []
    let verifiees = 0
    for (let i = 0; i < 20000; i++) {
      const fiches = tirer()
      // Terminée avant d'être plantée : une contradiction que la fiche refuse d'enregistrer.
      const cible = fiches.find((c) => c.terminee === null && c.espece?.vivace && c.etapeFaite && !(c.datePlantation && c.datePlantation > jour("2026-11-30")))
      if (!cible) continue
      // Une culture dont le cycle dépasse la clôture gagne la place laissée : c'est juste, et hors de cet essai.
      const sejours = sejoursDeLaPlanche(fiches, PLANCHE), cloture = Math.floor(Date.UTC(2026, 10, 30) / 86_400_000)
      if (fiches.some((c) => (sejours.get(c.id)?.fin ?? 0) > cloture)) continue
      verifiees++
      const closes = fiches.map((c) => (c === cible ? { ...c, terminee: "x", closeLe: new Date("2026-11-30T09:00:00Z") } : c))
      for (const annee of [2022, 2023, 2024, 2025]) if (JSON.stringify(lire(fiches, annee)) !== JSON.stringify(lire(closes, annee))) fautes.push(`${i} ${annee} ${lire(fiches, annee)} | ${lire(closes, annee)}`)
    }
    expect(verifiees).toBeGreaterThan(3000)
    expect(fautes.slice(0, 3)).toEqual([])
  })
})
