import { describe, expect, it } from "vitest"
import type { Culture3D, Planche3D } from "@/components/garden/garden3d/types"
import { projeterPlanche } from "@/components/garden/garden3d/projection"
import { decalerJoursCivils } from "@/lib/dates/jours-civils"
import {
  evenementContact, evenementsDeLaCampagne, libelleEvenement, ligneEvenement, phraseDuJour, prochainJour,
  type EvenementPlan, type JourPlan, type TypeEvenement,
} from "./evenements-plan"

const AUJOURDHUI = "2026-06-15"

function culture(id: number, champs: Partial<Culture3D> = {}, nom = "Tomate"): Culture3D {
  return {
    id, nbRangs: 1, espacement: 30, croissance: 0, itp: null,
    espece: { nom, couleur: null, etalement: null, famille: null }, ...champs,
  }
}

function planche(id: string, cultures: Culture3D[], nom = id.toUpperCase()): Planche3D {
  return { id, nom, largeur: 1, longueur: 5, posX: 0, posY: 0, rotation2D: 0, cultures }
}

/** « jour type état » de chaque événement. */
function dates(cultures: Culture3D[], annee: number | null = 2026, aujourdhui = AUJOURDHUI) {
  return evenementsDeLaCampagne([planche("a1", cultures)], annee, aujourdhui)
    .flatMap(j => j.evenements.map(e => `${e.jour} ${e.type} ${e.etat}`))
}

const minuit = (jour: string) => `${jour}T00:00:00.000Z`

describe("événements d'une campagne", () => {
  it("regroupe les étapes d'un même jour, dans l'ordre des dates puis des planches", () => {
    const jours = evenementsDeLaCampagne([
      planche("p10", [culture(1, { datePlantation: minuit("2026-07-01"), finRecolte: minuit("2026-10-01") })], "B10"),
      planche("p2", [
        culture(2, { datePlantation: minuit("2026-07-01"), dateRecolte: minuit("2026-08-20"), finRecolte: minuit("2026-10-15") }, "Chou"),
        culture(3, { dateSemis: minuit("2026-03-01"), dateRecolte: minuit("2026-05-20"), finRecolte: minuit("2026-07-01") }, "Radis"),
      ], "B2"),
    ], 2026, AUJOURDHUI)
    expect(jours.map(j => j.jour)).toEqual(["2026-03-01", "2026-05-20", "2026-07-01", "2026-08-20", "2026-10-01", "2026-10-15"])
    expect(jours[2].plancheIds).toEqual(["p2", "p10"])
    expect(jours[2].evenements.map(e => `${e.plancheNom} ${e.type} ${e.nom}`))
      .toEqual(["B2 plantation Chou", "B2 fin-recolte Radis", "B10 plantation Tomate"])
  })

  it("s'arrête à l'année affichée, cultures d'hiver de l'année d'avant comprises", () => {
    const ail = culture(1, { datePlantation: minuit("2025-10-20"), dateRecolte: minuit("2026-06-01"), finRecolte: minuit("2026-06-20") })
    const mache = culture(2, { dateSemis: minuit("2026-09-10"), dateRecolte: minuit("2026-12-31"), finRecolte: minuit("2027-01-01") })
    expect(dates([ail, mache])).toEqual([
      "2026-06-01 debut-recolte prevu", "2026-06-20 fin-recolte prevu", "2026-09-10 semis prevu", "2026-12-31 debut-recolte prevu",
    ])
    expect(dates([ail, mache], 2027)).toEqual(["2027-01-01 fin-recolte prevu"])
    // Sans année, pour la fiche d'une planche : toutes les dates de ses cultures.
    expect(dates([ail, mache], null).map(d => d.slice(0, 10))).toEqual([
      "2025-10-20", "2026-06-01", "2026-06-20", "2026-09-10", "2026-12-31", "2027-01-01",
    ])
  })

  it("dit « fait » une étape cochée et passée, « prévu » une date passée jamais cochée", () => {
    const c = { dateSemis: minuit("2026-04-01"), datePlantation: minuit(AUJOURDHUI), dateRecolte: minuit("2026-08-01"), finRecolte: minuit("2026-09-01") }
    expect(dates([culture(1, { ...c, semisFait: true, plantationFaite: true, recolteFaite: true })])).toEqual([
      "2026-04-01 semis fait", "2026-06-15 plantation fait", "2026-08-01 debut-recolte prevu", "2026-09-01 fin-recolte prevu",
    ])
    expect(dates([culture(1, c)])[0]).toBe("2026-04-01 semis prevu")
  })

  it("nomme une espèce sans libellé par son identifiant, comme le reste de l'application", () => {
    const espece = { id: "Phacélie", nom: null, couleur: null, etalement: null, famille: null }
    const [jour] = evenementsDeLaCampagne([planche("a1", [culture(1, { espece, dateSemis: minuit("2026-03-01") })])], 2026, AUJOURDHUI)
    expect(jour.evenements[0].nom).toBe("Phacélie")
  })

  it("distingue le semis en pépinière, où la planche n'est pas encore occupée", () => {
    const [semis, direct] = evenementsDeLaCampagne([planche("a1", [
      culture(1, { dateSemis: minuit("2026-03-01"), datePlantation: minuit("2026-05-01") }),
      culture(2, { dateSemis: minuit("2026-03-02") }),
    ])], 2026, AUJOURDHUI).map(j => j.evenements[0])
    expect(libelleEvenement(semis)).toBe("semis en pépinière prévu")
    expect(libelleEvenement(direct)).toBe("semis prévu")
  })
})

describe("fin de récolte annoncée", () => {
  const itp = { espacementRangs: null, espacement: null, dureeCulture: 60, dureeRecolte: 3 }
  it.each([
    ["saisie", { datePlantation: minuit("2026-05-04"), finRecolte: minuit("2026-08-12") }, "prevu"],
    ["saisie à minuit local, avec l'heure", { datePlantation: "2026-05-03T22:00:00.000Z", finRecolte: "2026-08-11T22:00:00.000Z" }, "prevu"],
    ["calculée sur l'itinéraire", { datePlantation: minuit("2026-05-04"), itp }, "estime"],
    ["calculée depuis le début de récolte", { dateSemis: minuit("2026-05-04"), dateRecolte: minuit("2026-07-20"), itp }, "estime"],
    ["calculée sans itinéraire", { dateSemis: minuit("2026-05-04") }, "estime"],
    ["calculée à travers l'heure d'hiver", { datePlantation: "2026-07-31T22:00:00.000Z", dateRecolte: "2026-09-30T22:00:00.000Z" }, "estime"],
    ["calculée à travers l'heure d'été", { datePlantation: "2026-01-14T23:00:00.000Z", dateRecolte: "2026-02-28T23:00:00.000Z" }, "estime"],
    ["saisie avant la mise en place, donc ignorée", { datePlantation: minuit("2026-05-04"), finRecolte: minuit("2026-04-01") }, "estime"],
  ])("%s : le dernier jour où le plan montre la culture", (_, champs, etat) => {
    const p = planche("a1", [culture(1, champs)])
    const fin = evenementsDeLaCampagne([p], 2026, AUJOURDHUI).at(-1)!
    expect(fin.evenements.map(e => [e.type, e.etat])).toEqual([["fin-recolte", etat]])
    const midi = new Date(`${fin.jour}T12:00:00`)
    expect(projeterPlanche(p, midi).cultures).toHaveLength(1)
    expect(projeterPlanche(p, decalerJoursCivils(midi, 1)).cultures).toHaveLength(0)
  })

  it("n'en donne aucune à une vivace ni à une culture sans date de mise en place, que le plan garde", () => {
    const vivace = { espece: { nom: "Fraise", vivace: true, couleur: null, etalement: null, famille: null } }
    expect(dates([
      culture(1, { ...vivace, datePlantation: minuit("2026-03-01"), dateRecolte: minuit("2026-05-10"), finRecolte: minuit("2026-07-01") }),
      culture(2, { finRecolte: minuit("2026-08-01") }),
    ])).toEqual(["2026-03-01 plantation prevu", "2026-05-10 debut-recolte prevu"])
  })
})

describe("culture terminée", () => {
  const close = {
    terminee: true, semisFait: true, plantationFaite: true, recolteFaite: true,
    dateSemis: minuit("2026-02-01"), datePlantation: minuit("2026-03-10"), dateRecolte: minuit("2026-05-20"), finRecolte: minuit("2026-07-30"),
  }
  it("s'arrête à sa sortie, même si des dates étaient prévues ensuite", () => {
    expect(dates([culture(1, { ...close, sortie: "2026-05-02" })]))
      .toEqual(["2026-02-01 semis fait", "2026-03-10 plantation fait", "2026-05-02 fin-recolte fait"])
    expect(dates([culture(1, { ...close, sortie: "2026-06-10", sortieEstimee: true })]).at(-1)).toBe("2026-06-10 fin-recolte estime")
  })

  it("ne dit récoltée que celle dont une récolte est cochée ou pesée", () => {
    const fin = (c: Partial<Culture3D>) => evenementsDeLaCampagne([planche("a1", [culture(1, { ...close, sortie: "2026-06-10", ...c })])], 2026, AUJOURDHUI)
      .at(-1)!.evenements.map(e => libelleEvenement(e))
    expect(fin({})).toEqual(["récolte terminée"])
    // Sans case cochée, une sortie sûre vient d'une pesée.
    expect(fin({ recolteFaite: false })).toEqual(["récolte terminée"])
    expect(fin({ recolteFaite: false, sortieEstimee: true })).toEqual(["fin de culture estimée"])
  })

  it("n'invente pas de fin quand la sortie est inconnue, et n'annonce plus rien à venir", () => {
    expect(dates([culture(1, { ...close, dateRecolte: minuit("2026-07-01"), sortie: null })]))
      .toEqual(["2026-02-01 semis fait", "2026-03-10 plantation fait"])
  })

  it("ne dit pas terminée la récolte d'une plante restée en place", () => {
    const vivace = { nom: "Fraise", vivace: true, couleur: null, etalement: null, famille: null }
    for (const reste of [{ vivaceContinue: true }, { espece: vivace }]) {
      expect(dates([culture(1, { ...close, ...reste, sortie: "2026-06-14" })]).map(d => d.split(" ")[1]))
        .toEqual(["semis", "plantation", "debut-recolte"])
    }
  })
})

it("ne parle jamais de récolte pour un engrais vert", () => {
  const phacelie = {
    dateSemis: minuit("2026-03-01"), dateRecolte: minuit("2026-05-20"),
    espece: { nom: "Phacélie", type: "engrais_vert", couleur: null, etalement: null, famille: null },
  }
  const libelles = (c: Partial<Culture3D>) => evenementsDeLaCampagne([planche("a1", [culture(1, { ...phacelie, ...c })])], 2026, AUJOURDHUI)
    .flatMap(j => j.evenements.map(e => libelleEvenement(e)))
  expect(libelles({})).toEqual(["semis prévu", "fauche prévue", "fin de culture estimée"])
  expect(libelles({ finRecolte: minuit("2026-07-01") }).at(-1)).toBe("fin de culture prévue")
  expect(libelles({ recolteFaite: true, terminee: true, sortie: "2026-05-28" })).toEqual(["semis prévu", "fauche faite", "culture terminée"])
})

describe("jour suivant", () => {
  const jours = evenementsDeLaCampagne([
    planche("a1", [culture(1, { datePlantation: minuit("2026-05-01"), finRecolte: minuit("2026-08-01") })]),
    planche("a2", [culture(2, { datePlantation: minuit("2026-05-01"), finRecolte: minuit("2026-09-01") }, "Chou")]),
  ], 2026, AUJOURDHUI, [evenementContact({ id: "a2", nom: "A2" }, { date: "2026-07-05", id: 2, noms: "Chou et Laitue" })])

  it("rejoint la prochaine date du plan, sans rester sur le jour affiché", () => {
    expect(prochainJour(jours, "2026-04-30")?.plancheIds).toEqual(["a1", "a2"])
    expect(prochainJour(jours, "2026-05-01")?.jour).toBe("2026-07-05")
    expect(prochainJour(jours, "2026-09-01")).toBeNull()
  })

  it("se limite à la planche choisie : ses dates et ses seuls événements", () => {
    const premier = prochainJour(jours, "2026-04-30", "a1")!
    expect(premier.plancheIds).toEqual(["a1"])
    expect(premier.evenements.map(e => e.nom)).toEqual(["Tomate"])
    expect(prochainJour(jours, "2026-05-01", "a1")?.jour).toBe("2026-08-01")
    expect(prochainJour(jours, "2026-08-01", "a1")).toBeNull()
  })
})

it("dans une liste, une ligne par étape et sa culture", () => {
  const [jour] = evenementsDeLaCampagne([planche("a1", [culture(1, { datePlantation: minuit("2026-05-01") }, "Chou")])], 2026, AUJOURDHUI)
  expect(ligneEvenement(jour.evenements[0])).toBe("Plantation prévue · Chou")
})

describe("phrase du jour", () => {
  const jour = (...sortes: [number, TypeEvenement, EvenementPlan["etat"], pepiniere?: boolean][]): JourPlan => ({
    jour: "2026-05-12", plancheIds: ["a1"],
    evenements: sortes.flatMap(([n, type, etat, pepiniere]) => Array.from({ length: n }, (_, i) => ({
      jour: "2026-05-12", type, etat, pepiniere, plancheId: "a1", plancheNom: "A1", cultureId: i, nom: "Tomate",
    }))),
  })

  it("accorde le nombre et le genre, dans un ordre stable", () => {
    expect(phraseDuJour(jour([1, "fin-recolte", "prevu"], [3, "plantation", "prevu"]))).toBe("3 plantations prévues et 1 fin de récolte prévue")
    expect(phraseDuJour(jour([1, "semis", "prevu"]))).toBe("1 semis prévu")
    expect(phraseDuJour(jour([2, "semis", "fait"], [1, "plantation", "fait"]))).toBe("2 semis faits et 1 plantation faite")
    expect(phraseDuJour(jour([2, "debut-recolte", "prevu"], [2, "fin-recolte", "estime"]))).toBe("2 débuts de récolte prévus et 2 fins de récolte estimées")
    expect(phraseDuJour(jour([1, "debut-recolte", "fait"], [3, "fin-recolte", "fait"]))).toBe("1 récolte commencée et 3 récoltes terminées")
    expect(phraseDuJour(jour([2, "fauche", "prevu"], [2, "fin-culture", "fait"]))).toBe("2 fauches prévues et 2 cultures terminées")
    expect(phraseDuJour(jour([1, "contact", "estime"]))).toBe("1 contact de feuillages estimé")
  })

  it("sépare ce qui est fait, prévu ou estimé, et le semis en pépinière du semis en place", () => {
    expect(phraseDuJour(jour([1, "plantation", "prevu"], [2, "plantation", "fait"]))).toBe("2 plantations faites et 1 plantation prévue")
    expect(phraseDuJour(jour([1, "semis", "prevu", true], [1, "semis", "prevu"]))).toBe("1 semis prévu et 1 semis en pépinière prévu")
  })

  it("nomme trois sortes d'étapes au plus, moins si la phrase dépasse une ligne et demie sur téléphone", () => {
    expect(phraseDuJour(jour([3, "semis", "prevu"], [2, "plantation", "prevu"], [1, "fin-recolte", "prevu"])))
      .toBe("3 semis prévus, 2 plantations prévues et 1 autre étape")
    expect(phraseDuJour(jour([1, "semis", "fait"], [1, "semis", "prevu"], [1, "plantation", "fait"])))
      .toBe("1 semis fait, 1 semis prévu et 1 plantation faite")
    expect(phraseDuJour(jour([1, "semis", "fait"], [1, "semis", "prevu"], [1, "plantation", "fait"], [2, "contact", "estime"])))
      .toBe("1 semis fait, 1 semis prévu et 3 autres étapes")
    expect(phraseDuJour(jour([12, "debut-recolte", "prevu"], [12, "fin-recolte", "estime"], [1, "contact", "estime"])))
      .toBe("12 débuts de récolte prévus et 13 autres étapes")
  })
})
