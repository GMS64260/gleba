import { describe, expect, it } from "vitest"

import { budgetPlants, contacts, implantation } from "../implantation"
import { premierContact, projeterPlanche } from "../projection"
import type { Culture3D, Planche3D } from "../types"

const aujourdhui = new Date(2026, 7, 1, 12)

function culture(id: number, datePlantation: string | null, finRecolte: string | null): Culture3D {
  return {
    id,
    datePlantation,
    finRecolte,
    croissance: 0,
    nbRangs: null,
    espacement: 50,
    itp: null,
    espece: { id: "Laitue", nom: "Salade", couleur: null, famille: null, etalement: 0.3 },
  }
}

function planche(...cultures: Culture3D[]): Planche3D {
  return { id: "p1", nom: "Nord", largeur: 1.2, longueur: 8, rotation2D: 0, posX: 0, posY: 0, cultures }
}

function positions(p: Planche3D, id: number) {
  return implantation(p)
    .filter((lot) => lot.culture.id === id)
    .flatMap((lot) => lot.instances.map(({ x, z, rotY }) => ({ x, z, rotY })))
}

describe("projection des planches 3D au fil du calendrier", () => {
  it("distingue le semis direct du repiquage et retire la culture après son dernier jour", () => {
    const direct = { ...culture(1, null, "2026-07-12"), dateSemis: "2026-05-01" }
    const repique = { ...direct, id: 2, datePlantation: "2026-06-01" }
    const p = planche(direct, repique)
    expect(projeterPlanche(p, new Date("2026-04-30")).cultures).toEqual([])
    const semis = projeterPlanche(p, new Date("2026-05-01"))
    expect(semis.cultures.map((c) => c.croissance)).toEqual([0])
    expect(implantation(semis)).toEqual([])
    const plantation = projeterPlanche(p, new Date("2026-06-01"))
    expect(plantation.cultures[1].croissance).toBe(0.22)
    expect(projeterPlanche(p, new Date(2026, 6, 12, 21)).cultures).toHaveLength(2)
    expect(projeterPlanche(p, new Date(2026, 6, 13, 0)).cultures).toEqual([])
    expect(repique.croissance).toBe(0)
  })

  it("réserve la bande d'une voisine avant son arrivée, puis garde les pieds en place après sa récolte", () => {
    const p = planche(culture(1, "2026-05-01", "2026-09-10"), culture(2, "2026-06-02", "2026-07-10"))
    const avant = projeterPlanche(p, new Date("2026-05-20"))
    const pendant = projeterPlanche(p, new Date("2026-07-01"))
    const apres = projeterPlanche(p, new Date("2026-08-15"))
    expect([avant, pendant, apres].map((jour) => jour.cultures.length)).toEqual([1, 2, 1])
    expect(positions(avant, 1)).toHaveLength(32)
    expect(positions(pendant, 1)).toEqual(positions(avant, 1))
    expect(positions(apres, 1)).toEqual(positions(avant, 1))
  })

  it("réutilise une bande libérée au milieu d'une association, puis rend toute la planche à la culture suivante", () => {
    const p = planche(
      culture(1, "2026-03-01", "2026-05-01"),
      culture(2, "2026-04-01", "2026-06-01"),
      culture(3, "2026-05-02", "2026-07-01"),
      culture(4, "2026-07-02", "2026-08-01"),
    )
    const premiere = projeterPlanche(p, new Date("2026-04-01"))
    const seconde = projeterPlanche(p, new Date("2026-05-02"))
    expect(positions(premiere, 2)).toEqual(positions(seconde, 2))
    expect(seconde.cultures).toMatchObject([
      { id: 2, bande: 1 },
      { id: 3, bande: 0 },
    ])
    const seule = projeterPlanche(p, new Date("2026-07-02"))
    expect(seule.nbBandes).toBe(1)
    expect(positions(seule, 4)).toHaveLength(64)
    expect([premiere, seconde, seule].map((jour) => jour.maxBandes)).toEqual([2, 2, 2])
  })

  it("applique les durées ITP et garde deux bandes si la dernière récolte et la plantation coïncident", () => {
    const courte = {
      ...culture(1, "2026-02-01", null),
      itp: { espacement: null, espacementRangs: null, dureeCulture: 10, dureeRecolte: 1 },
    }
    const dernierJour = planche(courte, culture(2, "2026-02-18", null))
    expect(projeterPlanche(dernierJour, new Date("2026-02-18")).cultures).toHaveLength(2)
    expect(projeterPlanche(dernierJour, new Date("2026-02-19")).nbBandes).toBe(2)
    const lendemain = planche(courte, culture(2, "2026-02-19", null))
    expect(projeterPlanche(lendemain, new Date("2026-02-19")).maxBandes).toBe(1)
  })

  it("conserve vivaces et imports sans date, même si les cultures arrivent dans un autre ordre", () => {
    const vivace = culture(1, "2024-01-01", "2024-06-30")
    vivace.espece.vivace = true
    const p = planche(
      culture(8, null, null),
      culture(4, "2026-05-01", null),
      vivace,
      culture(2, "2026-05-01", null),
    )
    const date = new Date("2026-06-01")
    const a = projeterPlanche(p, date)
    const b = projeterPlanche(planche(...p.cultures.slice().reverse()), date)
    expect(a.nbBandes).toBe(4)
    expect(a.cultures.map((c) => c.id)).toEqual([8, 4, 1, 2])
    for (const c of p.cultures) expect(positions(a, c.id)).toEqual(positions(b, c.id))
  })
})

it("trouve le premier contact avant la libération du rang, même si les cultures ne sont plus là en décembre", () => {
  const a = culture(1, "2028-03-08", "2028-09-10")
  const b = culture(2, "2028-04-04", "2028-08-03")
  a.espece.etalement = 1.25
  const p = planche(a, b)
  const rencontre = premierContact(p, 2028, 160, aujourdhui)!
  expect(rencontre.date).toMatch(/^2028-0[45]/)
  const date = new Date(rencontre.date + "T12:00:00")
  expect(contacts(implantation(projeterPlanche(p, date))).length).toBeGreaterThan(0)
  date.setDate(date.getDate() - 1)
  expect(contacts(implantation(projeterPlanche(p, date)))).toEqual([])
  expect(premierContact(p, 2029, 160, aujourdhui)).toBeNull()
  expect(
    premierContact(planche(a, { ...b, datePlantation: "2028-09-11", finRecolte: "2028-11-01" }), 2028, 160, aujourdhui),
  ).toBeNull()
})

describe("cultures terminées", () => {
  const midi = (jour: string) => new Date(`${jour}T12:00:00`)
  const terminee = (id: number, debut: string | null, sortie: string | null, c: Partial<Culture3D> = {}): Culture3D =>
    ({ ...culture(id, debut, null), terminee: true, sortie, ...c })
  const presentes = (p: Planche3D, jour: string) => projeterPlanche(p, midi(jour), aujourdhui).cultures.map((c) => c.id)

  it("les dessine de leur mise en place à leur sortie, dans le passé seulement", () => {
    const p = planche(terminee(1, "2026-04-10", "2026-06-12"), terminee(2, "2026-07-01", "2026-07-31"))
    expect(["2026-04-09", "2026-04-10", "2026-06-12", "2026-06-13", "2026-07-31", "2026-08-01", "2026-08-02"].map((j) => presentes(p, j)))
      .toEqual([[], [1], [1], [], [2], [], []])
    expect(projeterPlanche(p, new Date(2026, 5, 12, 23, 30), aujourdhui).cultures).toHaveLength(1)
    // Qui ne dit pas quel jour on est ne montre pas le passé.
    expect(projeterPlanche(p, midi("2026-05-01")).cultures).toEqual([])
  })

  it("suit leur sortie réelle, avant ou après la fin que calcule le dessin", () => {
    const fin = { finRecolte: "2026-05-20", dateRecolte: "2026-05-10" }
    expect(presentes(planche(terminee(1, "2026-04-10", "2026-06-12", fin)), "2026-06-01")).toEqual([1])
    expect(presentes(planche(terminee(1, "2026-04-10", "2026-05-02", fin)), "2026-05-10")).toEqual([])
  })

  it("ne dessine ni ne compte celles dont le séjour n'est pas daté", () => {
    const p = planche(culture(1, "2026-04-01", null), terminee(2, null, null), terminee(3, null, "2026-06-01"), terminee(4, "2026-04-01", null))
    expect(projeterPlanche(p, midi("2026-05-01"), aujourdhui)).toMatchObject({ cultures: [{ id: 1 }], nbBandes: 1, maxBandes: 1 })
  })

  it("les range à côté des cultures en cours, qui gardent leur place d'aujourd'hui", () => {
    const p = planche(terminee(1, "2026-04-01", "2026-06-01"), culture(2, "2026-05-01", null), terminee(3, "2026-06-02", "2026-07-01"))
    expect(projeterPlanche(p, midi("2026-05-15"), aujourdhui)).toMatchObject({ cultures: [{ id: 1, bande: 1 }, { id: 2, bande: 0 }], nbBandes: 2 })
    expect(projeterPlanche(p, midi("2026-06-02"), aujourdhui)).toMatchObject({ cultures: [{ id: 2, bande: 0 }, { id: 3, bande: 1 }], nbBandes: 2 })
    expect(projeterPlanche(p, aujourdhui, aujourdhui)).toMatchObject({ cultures: [{ id: 2, bande: 0 }], nbBandes: 1 })
  })

  it("laisse le plan d'aujourd'hui et des jours suivants exactement comme sans elles", () => {
    const enCours = [culture(1, "2026-05-01", null), culture(4, "2026-07-15", "2026-10-01"), culture(5, null, null)]
    const avec = planche(terminee(2, "2026-04-01", "2026-07-31"), ...enCours, terminee(3, "2026-07-01", "2026-07-20"), terminee(6, null, null))
    const sans = planche(...enCours)
    for (const jour of ["2026-08-01", "2026-08-20", "2026-12-31", "2027-06-01"]) {
      const projetee = projeterPlanche(avec, midi(jour), aujourdhui)
      expect(projetee).toEqual(projeterPlanche(sans, midi(jour)))
      expect(budgetPlants([projetee])).toBe(budgetPlants([projeterPlanche(sans, midi(jour))]))
    }
    expect(projeterPlanche(avec, midi("2026-07-31"), aujourdhui).maxBandes).toBeGreaterThan(projeterPlanche(sans, midi("2026-07-31")).maxBandes!)
  })

  it("rend le même objet tant que rien ne change sur la planche", () => {
    const p = planche(terminee(1, "2026-04-10", "2026-06-12", { dateRecolte: "2026-05-01" }))
    const nue = projeterPlanche(p, midi("2026-03-01"), aujourdhui)
    expect(projeterPlanche(p, midi("2026-03-08"), aujourdhui)).toBe(nue)
    const jeune = projeterPlanche(p, midi("2026-04-15"), aujourdhui)
    expect(projeterPlanche(p, midi("2026-04-22"), aujourdhui)).not.toBe(jeune)
    const mure = projeterPlanche(p, midi("2026-05-10"), aujourdhui)
    expect(projeterPlanche(p, midi("2026-05-17"), aujourdhui)).toBe(mure)
    expect(projeterPlanche(p, midi("2026-06-20"), aujourdhui).cultures).toEqual([])
    // Une lecture plus récente de la planche est une autre planche.
    expect(projeterPlanche({ ...p, nom: "Sud" }, midi("2026-06-20"), aujourdhui).nom).toBe("Sud")
  })

  it("n'annonce aucun contact quand une culture terminée de l'année a déjà touché sa voisine", () => {
    const ample = (c: Culture3D): Culture3D => ({ ...c, espece: { ...c.espece, etalement: 1.25 } })
    const a = ample(culture(1, "2026-08-08", "2027-02-10"))
    const b = culture(2, "2026-09-04", "2027-01-03")
    const prevu = premierContact(planche(a, b), 2026, 160, aujourdhui)
    expect(prevu).not.toBeNull()
    const passees = [ample(terminee(3, "2026-03-08", "2026-07-20")), terminee(4, "2026-04-04", "2026-07-03")]
    expect(premierContact(planche(a, b, ...passees), 2026, 160, aujourdhui)).toBeNull()
    // Parties sans se toucher, ou avant cette année : l'annonce ne change pas.
    expect(premierContact(planche(a, b, passees[0]), 2026, 160, aujourdhui)).toEqual(prevu)
    const ancienne = passees.map(c => ({ ...c, datePlantation: c.datePlantation!.replace("2026", "2025"), sortie: c.sortie!.replace("2026", "2025") }))
    expect(premierContact(planche(a, b, ...ancienne), 2026, 160, aujourdhui)).toEqual(prevu)
  })
})
