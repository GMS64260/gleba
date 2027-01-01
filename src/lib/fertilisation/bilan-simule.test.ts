/**
 * Planches simulées : le bilan comparé à ce qui est vraiment en terre.
 *
 * Le simulateur ne lit pas le code du bilan. Il fait vivre des BANDES de terre :
 * chaque bande porte une vivace après l'autre, avec son jour de plantation et
 * son jour d'arrachage ; les fiches en sont tirées comme une ferme les remplit.
 * Ce que le bilan demande doit alors tenir entre deux bornes, à un quart près :
 *  - plancher : m² × jours réellement en terre dans l'année ;
 *  - plafond : m² × années pleines, de la plantation à la veille de l'arrachage,
 *    puis au prorata l'année où la plante part.
 *
 * Écrit par le relecteur de la cinquième passe (2027-01-01), après quatre
 * relectures où chaque correction des vivaces en abîmait une autre.
 */
import { describe, expect, it } from "vitest"
import { tireur } from "./__tests__/tirage"
import { campagneDeLApport, type CultureDuBilan } from "./bilan"
import { compteEn, sejoursDeLaPlanche, surfaceEnCampagne } from "./sejours"

const hasard = tireur(51515)
const MS = 86_400_000
const rang = (annee: number, mois: number, jour: number) => Math.floor(Date.UTC(annee, mois, jour) / MS)
const date = (r: number) => new Date(r * MS)
const anneeDe = (r: number) => date(r).getUTCFullYear()
const iso = (r: number) => date(r).toISOString().slice(0, 10)
const premier = (annee: number) => rang(annee, 0, 1)
const duree = (annee: number) => premier(annee + 1) - premier(annee)
const AUJOURDHUI = rang(2026, 11, 31)
const PLANCHE = { largeur: 1, longueur: 100, surface: 100 }

const fiche = (id: number, especeId: string, annee: number, longueur: number | null, plantee: number, extra: Partial<CultureDuBilan> = {}): CultureDuBilan => ({
  id, plancheId: "p1", annee, especeId, especeNom: especeId, longueur, surfaceM2: null, reperes: { n: 80, p2o5: 40, k2o: 130, rendementRef: null },
  fixeAzote: false, couvert: false, etapeFaite: true, closeLe: null, terminee: null, espece: { vivace: true },
  dateSemis: null, datePlantation: date(plantee), dateRecolte: null, finRecolte: null, ...extra,
})
const terminee = (jour: number | null): Partial<CultureDuBilan> => (jour === null ? {} : { terminee: "x", closeLe: date(jour) })

interface Plante { espece: string; longueur: number; plantee: number; arrachee: number | null }
/** Une planche de 100 m en une à quatre bandes, chacune avec ses vivaces successives de 2021 à 2026. */
function simuler(especes: readonly string[], decoupes: readonly (readonly number[])[]): Plante[] {
  const plantes: Plante[] = []
  for (const longueur of decoupes[hasard(decoupes.length)]) {
    let libre = rang(2021 + hasard(3), 0, 1)
    while (libre < AUJOURDHUI) {
      // Plantée en mars-avril, ou de fin août à octobre.
      const annee = anneeDe(libre), printemps = rang(annee, 2, 1 + hasard(50)), automne = rang(annee, 7, 20 + hasard(60))
      const plantee = printemps >= libre && hasard(3) > 0 ? printemps : automne >= libre ? automne : rang(annee + 1, 2, 1 + hasard(50))
      if (plantee > AUJOURDHUI) break
      const arrachage = rang(anneeDe(plantee) + 1 + hasard(4), [2, 6, 10, 1, 8][hasard(5)], 1 + hasard(28))
      const arrachee = arrachage <= AUJOURDHUI ? arrachage : null
      plantes.push({ espece: especes[hasard(especes.length)], longueur, plantee, arrachee })
      if (arrachee === null) break
      // Replantée aussitôt, ou après quelques semaines ou quelques mois d'annuelles.
      libre = arrachee + 1 + [0, 15, 120, 300][hasard(4)]
    }
  }
  return plantes
}
const DECOUPES = [[100], [50, 50], [30, 30, 40], [25, 25, 25, 25], [50], [30, 30]]

/** m² demandés pendant l'année, au prorata de la présence. */
const demande = (fiches: readonly CultureDuBilan[], annee: number, espece?: string) => {
  const sejours = sejoursDeLaPlanche(fiches, PLANCHE)
  return fiches.filter((c) => !espece || c.especeId === espece)
    .reduce((somme, c) => somme + (surfaceEnCampagne(c, fiches, sejours, PLANCHE, annee) ?? 0) * (sejours.get(c.id)?.part(annee) ?? 0), 0)
}
const plancher = (plantes: readonly Plante[], annee: number) => plantes.reduce((somme, p) => {
  const jours = Math.min(p.arrachee ?? Infinity, premier(annee + 1) - 1) - Math.max(p.plantee, premier(annee)) + 1
  return somme + (p.longueur * Math.max(0, jours)) / duree(annee)
}, 0)
/** `auBout` : la plante arrachée cette année-là est comptée l'année entière (voir plus bas). */
const plafond = (plantes: readonly Plante[], annee: number, auBout: (p: Plante) => boolean) => plantes.reduce((somme, p) => {
  const depart = p.arrachee === null ? null : anneeDe(p.arrachee)
  if (annee < anneeDe(p.plantee) || (depart !== null && annee > depart)) return somme
  return somme + (annee === depart && !auBout(p) ? (p.longueur * (p.arrachee! - premier(annee) + 1)) / duree(annee) : p.longueur)
}, 0)
const conter = (plantes: readonly Plante[]) => plantes.map((p) => `${p.espece} ${p.longueur} m ${iso(p.plantee)}→${p.arrachee === null ? "…" : iso(p.arrachee)}`).join(" | ")

/** Écarts de plus d'un quart (et de plus de 1 m²) entre le bilan et les bornes, espèce par espèce et année par année. */
function ecarts(
  tirages: number, especes: readonly string[], decoupes: readonly (readonly number[])[],
  remplir: (plantes: readonly Plante[]) => CultureDuBilan[], auBout: (p: Plante, plantes: readonly Plante[]) => boolean = () => false,
) {
  const fautes: string[] = [], planches = new Set<string>()
  let lues = 0
  for (let i = 0; i < tirages; i++) {
    const plantes = simuler(especes, decoupes), fiches = remplir(plantes)
    planches.add(conter(plantes))
    for (const annee of [2022, 2023, 2024, 2025, 2026]) for (const espece of new Set(plantes.map((p) => p.espece))) {
      const siennes = plantes.filter((p) => p.espece === espece)
      const bas = plancher(siennes, annee), haut = plafond(siennes, annee, (p) => auBout(p, siennes)), obtenu = demande(fiches, annee, espece)
      if (haut < 1 && obtenu < 1) continue
      lues++
      if (obtenu < bas * 0.75 - 1 || obtenu > haut * 1.25 + 1) fautes.push(`${espece} en ${annee} : ${obtenu.toFixed(1)} m², entre ${bas.toFixed(1)} et ${haut.toFixed(1)} (${conter(plantes)})`)
    }
  }
  return { fautes: fautes.length, exemples: fautes.sort((a, b) => a.length - b.length).slice(0, 4), planches: planches.size, lues }
}
const SANS_FAUTE = { fautes: 0, exemples: [] }

describe("une fiche par plantation, chaque arrachage daté", () => {
  const parPlantation = (plantes: readonly Plante[]) => plantes.map((p, n) => fiche(n + 1, p.espece, anneeDe(p.plantee), p.longueur, p.plantee, terminee(p.arrachee)))

  it.each([[["fraisier"]], [["fraisier", "rhubarbe"]], [["fraisier", "rhubarbe", "thym"]]])("espèces %j : le bilan demande ce qui est en terre", (especes) => {
    const r = ecarts(2500, especes, DECOUPES, parPlantation)
    expect(r).toMatchObject(SANS_FAUTE)
    // Les tirages varient vraiment : un générateur qui tourne en rond ne prouverait rien.
    expect([r.planches > 2300, r.lues > 9000]).toEqual([true, true])
  })
})

describe("une fiche par campagne, une seule bande", () => {
  /** La fiche de chaque année passée est close (« terminée » le 20 décembre, ou « vivace continue ») ; la dernière, le jour de l'arrachage. */
  const parCampagne = (marque: "x" | "v") => (plantes: readonly Plante[]) => {
    let id = 0
    return plantes.flatMap((p) => {
      const debut = anneeDe(p.plantee), fin = anneeDe(p.arrachee ?? AUJOURDHUI)
      return Array.from({ length: fin - debut + 1 }, (_, n) => debut + n).map((annee) => {
        const cloture = annee === fin ? terminee(p.arrachee) : marque === "v" ? { terminee: "v", closeLe: date(rang(annee, 10, 15)) } : terminee(rang(annee, 11, 20))
        return fiche(++id, p.espece, annee, p.longueur, annee === debut ? p.plantee : rang(annee, 2, 15), cloture)
      })
    })
  }
  // Arrachée, puis replantée l'année d'après sans rien entre-temps : on lit une fiche de l'année close en fin de
  // saison, suivie de la suivante. Rien ne distingue les deux, la règle compte l'année entière.
  const auBout = (p: Plante, plantes: readonly Plante[]) => {
    const depart = anneeDe(p.arrachee!)
    return plantes.some((q) => anneeDe(q.plantee) === depart + 1) && !plantes.some((q) => q.plantee > p.arrachee! && anneeDe(q.plantee) === depart)
  }
  it.each([["terminées le 20 décembre", "x"], ["marquées « vivace (continue) »", "v"]] as const)("anciennes fiches %s : une plante, une fumure par an", (_, marque) => {
    const r = ecarts(2500, ["fraisier"], [[100], [50], [5]], parCampagne(marque), auBout)
    expect(r).toMatchObject(SANS_FAUTE)
    expect(r.planches).toBeGreaterThan(2300)
  })
})

describe("propriétés", () => {
  const tirer = (distinctes: boolean) => {
    const campagnes = distinctes ? [2021, 2022, 2023, 2024, 2025, 2026].filter(() => hasard(2) === 0) : Array.from({ length: 2 + hasard(4) }, () => 2021 + hasard(6))
    return campagnes.map((annee, n) => {
      const cloture = hasard(8) === 0 ? { terminee: "v" } : terminee(hasard(2) === 0 ? rang(annee + hasard(4), hasard(12), 1 + hasard(28)) : null)
      return fiche(n + 1, "fraisier", annee, [null, 20, 33, 50, 67, 100][hasard(6)], hasard(6) === 0 ? rang(2021, 2, 15) : rang(annee, hasard(12), 1 + hasard(28)), cloture)
    })
  }
  const raconter = (fiches: readonly CultureDuBilan[]) => fiches.map((c) => `${c.annee}:${c.longueur ?? "-"}:${c.terminee ?? "ouverte"}${c.closeLe ? ` ${c.closeLe.toISOString().slice(0, 10)}` : ""}`).join(", ")

  it("une espèce seule, fiches de campagnes différentes, ne demande jamais plus que la planche", () => {
    const fautes: string[] = []
    for (let i = 0; i < 6000; i++) {
      const fiches = tirer(true)
      for (let annee = 2021; annee <= 2028; annee++) { const m2 = demande(fiches, annee); if (m2 > 101.001) fautes.push(`${annee} : ${m2.toFixed(1)} (${raconter(fiches)})`) }
    }
    expect([fautes.length, fautes.slice(0, 4)]).toEqual([0, []])
  })

  it("terminer une fiche n'augmente jamais le besoin des années d'avant", () => {
    const fautes: string[] = []
    for (let i = 0; i < 6000; i++) {
      const fiches = tirer(false), ouvertes = fiches.filter((c) => c.terminee === null)
      if (ouvertes.length === 0) continue
      const cible = ouvertes[hasard(ouvertes.length)], fin = rang(Math.max(cible.annee!, 2023) + hasard(3), hasard(12), 1 + hasard(28))
      const closes = fiches.map((c) => (c === cible ? { ...c, ...terminee(fin) } : c))
      for (let annee = 2021; annee < anneeDe(fin); annee++) {
        const [avant, apres] = [demande(fiches, annee), demande(closes, annee)]
        if (apres > avant + 1e-6) fautes.push(`${annee} : ${avant.toFixed(1)} → ${apres.toFixed(1)} en terminant ${cible.annee}:${cible.longueur} le ${iso(fin)} (${raconter(fiches)})`)
      }
    }
    expect([fautes.length, fautes.slice(0, 4)]).toEqual([0, []])
  })

  it("un apport a une campagne et une seule, à un an au plus de sa date, et une culture y compte quand il est noté sur l'une d'elles", () => {
    const fautes: string[] = []
    for (let i = 0; i < 8000; i++) {
      const fiches = [...tirer(false), ...Array.from({ length: hasard(4) }, (_, n) => {
        const annee = 2022 + hasard(5), debut = rang(annee, hasard(12), 1 + hasard(28)), fin = hasard(5) === 0 ? null : date(debut + 20 + hasard(250))
        return fiche(50 + n, `annuelle${n}`, annee, [null, 50, 100][hasard(3)], debut, { espece: { vivace: false }, dateRecolte: fin, finRecolte: fin })
      })]
      const sejours = sejoursDeLaPlanche(fiches, PLANCHE), jour = rang(2022 + hasard(6), hasard(12), 1 + hasard(28))
      const choisie = hasard(4) === 0 ? fiches[hasard(fiches.length)] : undefined
      // Un apport se note sur une culture en place ou à venir, pas sur une fiche terminée avant lui, ni sur une fiche
      // qui n'a jamais compté (terminée dans les deux premières semaines de sa propre année).
      const aCompte = (c: CultureDuBilan) => Array.from({ length: 12 }, (_, n) => 2021 + n).some((annee) => compteEn(sejours.get(c.id), annee))
      const nommee = choisie && aCompte(choisie) && !(choisie.closeLe && choisie.closeLe.getTime() < jour * MS) ? choisie : undefined
      const campagne = campagneDeLApport({ date: date(jour), cultureId: nommee?.id ?? null }, fiches, sejours)
      if (!Number.isInteger(campagne)) fautes.push(`campagne ${campagne}`)
      if (!nommee && Math.abs(campagne - anneeDe(jour)) > 1) fautes.push(`${iso(jour)} → ${campagne} (${raconter(fiches)})`)
      if (nommee && !fiches.some((c) => compteEn(sejours.get(c.id), campagne))) fautes.push(`noté sur ${nommee.annee}, ${iso(jour)} → ${campagne}, où rien ne compte (${raconter(fiches)})`)
    }
    expect([fautes.length, fautes.slice(0, 4)]).toEqual([0, []])
  })
})
