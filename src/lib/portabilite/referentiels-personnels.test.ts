/* eslint-disable no-restricted-syntax -- Identifiants techniques exacts des modèles Prisma. */
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  ajouterFichesCitees, champProprietaire, recreerReferentielPersonnel, referentielsUtilises, remapperCompositionRation, type RelationReferentiel,
} from "./referentiels-personnels"

type Ligne = Record<string, unknown>

/** Table en mémoire : assez pour suivre ce que la recréation lit et écrit. */
function table(initiales: Ligne[] = []) {
  const lignes = [...initiales]
  const correspond = (ligne: Ligne, where: Ligne) => Object.entries(where).every(([champ, valeur]) => ligne[champ] === valeur)
  return {
    lignes,
    findFirst: vi.fn(async ({ where }: { where: Ligne }) => lignes.find((l) => correspond(l, where)) ?? null),
    count: vi.fn(async ({ where }: { where: Ligne }) => lignes.filter((l) => correspond(l, where)).length),
    create: vi.fn(async ({ data }: { data: Ligne }) => { lignes.push(data); return data }),
  }
}

const base = {
  pkField: "id", proprietaire: "userId" as const, utilisateurCible: "compte-cible",
  relations: [] as RelationReferentiel[], resoudre: () => undefined, estDuCompte: () => false, dejaPrise: () => false,
}
const especeDuFichier = {
  id: "cmsourceespece", nom: "Tomate de la ferme", nomNormalise: "tomate de la ferme",
  userId: "compte-source", partageCommunaute: true, familleId: null,
}

describe("propriétaire d'un référentiel personnel", () => {
  it("lit userId pour le communautaire, ownerUserId pour les aliments, rien pour le reste", () => {
    expect(champProprietaire("Espece", true)).toBe("userId")
    expect(champProprietaire("Aliment", false)).toBe("ownerUserId")
    expect(champProprietaire("Famille", false)).toBeNull()
  })
})

describe("recréation d'un référentiel personnel à la restauration (FB-GJLDGZ)", () => {
  it("crée une copie privée du compte cible, sous un nouvel identifiant", async () => {
    // L'entrée privée du compte d'origine existe encore sur l'instance : elle n'est ni reprise ni touchée.
    const t = table([{ ...especeDuFichier }])
    const copie = await recreerReferentielPersonnel({ ...base, modele: "Espece", delegue: t, donnees: { ...especeDuFichier } })
    expect(copie).toMatchObject({ reprise: false, renomme: null })
    expect(copie!.id).not.toBe(especeDuFichier.id)
    expect(String(copie!.id)).toMatch(/^c[0-9a-z]{24}$/)
    expect(t.lignes).toHaveLength(2)
    expect(t.lignes[0]).toEqual(especeDuFichier)
    expect(t.lignes[1]).toMatchObject({ id: copie!.id, nom: "Tomate de la ferme", userId: "compte-cible", partageCommunaute: false })
  })

  it("reprend l'entrée du compte cible qui porte déjà ce nom, sans rien écrire", async () => {
    const t = table([{ id: "cmdejala", nomNormalise: "tomate de la ferme", userId: "compte-cible" }])
    const copie = await recreerReferentielPersonnel({ ...base, modele: "Espece", delegue: t, donnees: { ...especeDuFichier } })
    expect(copie).toEqual({ id: "cmdejala", reprise: true, renomme: null })
    expect(t.create).not.toHaveBeenCalled()
  })

  // Revue du 2026-12-22 : sa propre « Oca » et celle qu'un autre membre a retirée du
  // partage revenaient sur la même espèce ; deux stocks y violaient l'unicité.
  it("ne ramène pas deux entrées du fichier sur la même : la seconde est renommée, puis reprise sous ce nom", async () => {
    const t = table([{ id: "cmsienne", nom: "Oca", nomNormalise: "oca", userId: "compte-cible" }])
    const recreer = () => recreerReferentielPersonnel({
      ...base, modele: "Espece", delegue: t, donnees: { id: "cmautre", nom: "Oca", userId: "communaute" }, dejaPrise: (id) => id === "cmsienne",
    })
    const premiere = await recreer()
    expect(premiere).toMatchObject({ reprise: false, renomme: "Oca (restauré)" })
    expect(t.lignes[1]).toMatchObject({ id: premiere!.id, nom: "Oca (restauré)", nomNormalise: "oca (restaure)", userId: "compte-cible" })
    expect(await recreer()).toEqual({ id: premiere!.id, reprise: true, renomme: "Oca (restauré)" })
    expect(t.lignes).toHaveLength(2)
  })

  it("ne reprend pas l'itinéraire du même nom prévu pour une autre espèce", async () => {
    const t = table([{ id: "cmtomate", nom: "Printemps", nomNormalise: "printemps", especeId: "Tomate", userId: "compte-cible" }])
    const copie = await recreerReferentielPersonnel({
      ...base, modele: "ITP", delegue: t, donnees: { id: "cmcarotte", nom: "Printemps", especeId: "Carotte", userId: "tiers" },
      relations: [{ fkField: "especeId", targetModel: "Espece", nullable: true }], resoudre: () => "Carotte",
    })
    expect(copie).toMatchObject({ reprise: false, renomme: "Printemps (restauré)" })
    expect(t.lignes[1]).toMatchObject({ especeId: "Carotte", nomNormalise: "printemps (restaure)" })
  })

  it("ne reprend pas la copie d'un autre homonyme : sous un nom « (restauré) », les semaines doivent correspondre", async () => {
    const printemps = { nomNormalise: "printemps", nom: "Printemps", especeId: "Tomate", userId: "compte-cible" }
    const t = table([{ ...printemps, id: "cm10", semaineSemis: 10 }, { ...printemps, id: "cm12", nom: "Printemps (restauré)", nomNormalise: "printemps (restaure)", semaineSemis: 12 }])
    const copie = await recreerReferentielPersonnel({
      ...base, modele: "ITP", delegue: t, donnees: { id: "cm14", nom: "Printemps", especeId: "Tomate", semaineSemis: 14, userId: "tiers" }, dejaPrise: (id) => id === "cm10",
      relations: [{ fkField: "especeId", targetModel: "Espece", nullable: true }], resoudre: () => "Tomate",
    })
    expect(copie).toMatchObject({ reprise: false, renomme: "Printemps (restauré 2)" })
  })

  it("reprend une essence bocagère du même nom, sans champ `nom` à changer", async () => {
    const t = table([{ id: "cmaubepine", nomCommun: "Aubépine", nomLatin: "Crataegus", userId: "compte-cible" }])
    const copie = await recreerReferentielPersonnel({
      ...base, modele: "EssenceBocagere", delegue: t, donnees: { id: "cmautre", nomCommun: "Aubépine", nomLatin: "Crataegus", userId: "tiers" }, dejaPrise: () => true,
    })
    expect(copie).toEqual({ id: "cmaubepine", reprise: true, renomme: null })
  })

  it("réécrit les références internes et cherche l'homonyme d'une variété dans son espèce", async () => {
    const t = table([{ id: "cmautre", nomNormalise: "noire de crimee", especeId: "cmautreespece", userId: "compte-cible" }])
    const copie = await recreerReferentielPersonnel({
      ...base, modele: "Variete", delegue: t,
      donnees: { id: "cmvariete", nom: "Noire de Crimée", nomNormalise: "noire de crimee", especeId: "cmsourceespece", fournisseurId: "f-inconnu", userId: "compte-source", partageCommunaute: false },
      relations: [
        { fkField: "especeId", targetModel: "Espece", nullable: false },
        { fkField: "fournisseurId", targetModel: "Fournisseur", nullable: true },
        { fkField: "userId", targetModel: "User", nullable: true },
      ],
      resoudre: (modele, ancien) => (modele === "Espece" && ancien === "cmsourceespece" ? "cmnouvelleespece" : undefined),
    })
    expect(copie!.reprise).toBe(false)
    expect(t.lignes[1]).toMatchObject({ especeId: "cmnouvelleespece", fournisseurId: null, userId: "compte-cible" })
  })

  it("n'écrit rien quand une référence obligatoire de l'entrée est indisponible", async () => {
    const t = table()
    const copie = await recreerReferentielPersonnel({
      ...base, modele: "Variete", delegue: t,
      donnees: { id: "cmvariete", nom: "Orpheline", nomNormalise: "orpheline", especeId: "cmabsente", userId: "compte-source" },
      relations: [{ fkField: "especeId", targetModel: "Espece", nullable: false }],
    })
    expect(copie).toBeNull()
    expect(t.create).not.toHaveBeenCalled()
  })

  it("renomme la copie quand le nom est déjà pris sur l'instance par un autre compte", async () => {
    const t = table([
      { id: "pg1", nom: "Franc maison", userId: "compte-source" },
      { id: "pg2", nom: "Franc maison (restauré)", userId: "un-autre" },
    ])
    const copie = await recreerReferentielPersonnel({
      ...base, modele: "PorteGreffe", delegue: t,
      donnees: { id: "pg1", nom: "Franc maison", userId: "compte-source", partageCommunaute: false },
    })
    expect(copie).toMatchObject({ reprise: false, renomme: "Franc maison (restauré 2)" })
    expect(t.lignes[2]).toMatchObject({ nom: "Franc maison (restauré 2)", userId: "compte-cible" })
  })

  it("ramène un itinéraire et un aliment à leur état personnel, quoi que dise le fichier", async () => {
    const itps = table()
    await recreerReferentielPersonnel({
      ...base, modele: "ITP", delegue: itps,
      donnees: { id: "cmitp", nom: "Mon itinéraire", nomNormalise: "mon itineraire", userId: "compte-source", partageCommunaute: true, statutValidation: "source_documentee", sourceRecordId: "officiel-42" },
    })
    expect(itps.lignes[0]).toMatchObject({ statutValidation: "personnel", sourceRecordId: null, partageCommunaute: false })
    const aliments = table()
    await recreerReferentielPersonnel({
      ...base, modele: "Aliment", delegue: aliments, proprietaire: "ownerUserId",
      donnees: { id: "foin_maison", nom: "Foin maison", ownerUserId: "compte-source", origine: "officiel" },
    })
    expect(aliments.lignes[0]).toMatchObject({ ownerUserId: "compte-cible", origine: "prive" })
    expect(aliments.lignes[0].id).not.toBe("foin_maison")
  })

  // Contre-relecture du 2026-11-22 : la variété « Non spécifiée » d'une espèce est
  // attribuée d'office aux cultures sans variété de TOUS les comptes.
  it("ne garde une variété « Non spécifiée » que sur une espèce du compte lui-même", async () => {
    const variete = { id: "cmv", nom: "Tomate — Non spécifiée", nomNormalise: "peu importe", especeId: "Tomate", isPlaceholder: true, userId: "compte-source" }
    const relations = [{ fkField: "especeId", targetModel: "Espece", nullable: false }]
    const surOfficielle = table()
    await recreerReferentielPersonnel({ ...base, modele: "Variete", delegue: surOfficielle, donnees: { ...variete }, relations, resoudre: () => "Tomate" })
    expect(surOfficielle.lignes[0]).toMatchObject({ especeId: "Tomate", isPlaceholder: false, userId: "compte-cible" })
    const surCopie = table()
    await recreerReferentielPersonnel({ ...base, modele: "Variete", delegue: surCopie, donnees: { ...variete }, relations, resoudre: () => "cmcopie", estDuCompte: (modele, id) => modele === "Espece" && id === "cmcopie" })
    expect(surCopie.lignes[0]).toMatchObject({ especeId: "cmcopie", isPlaceholder: true })
  })

  it("recalcule la clé de dédoublonnage depuis le nom, sans croire le fichier", async () => {
    const t = table([{ id: "cmdejala", nomNormalise: "tomate de la ferme", userId: "compte-cible" }])
    const copie = await recreerReferentielPersonnel({ ...base, modele: "Espece", delegue: t, donnees: { ...especeDuFichier, nomNormalise: "cle forgee" } })
    expect(copie).toMatchObject({ id: "cmdejala", reprise: true })
    // Entrée ancienne du compte, sans clé : reprise par son nom exact.
    const ancienne = table([{ id: "cmancienne", nom: "Tomate de la ferme", nomNormalise: null, userId: "compte-cible" }])
    expect(await recreerReferentielPersonnel({ ...base, modele: "Espece", delegue: ancienne, donnees: { ...especeDuFichier } })).toMatchObject({ id: "cmancienne", reprise: true })
    const sansNom = table()
    expect(await recreerReferentielPersonnel({ ...base, modele: "Variete", delegue: sansNom, donnees: { id: "cmv", nom: null, especeId: null, userId: "compte-source" } })).toBeNull()
    expect(sansNom.create).not.toHaveBeenCalled()
  })

  it("reprend l'itinéraire du compte qui occupe déjà la même période sur l'espèce", async () => {
    const periode = { especeId: "Tomate", semaineSemis: 10, semainePlantation: 18, semaineRecolte: 28, typePlanche: null, sourceRecordId: null }
    const t = table([{ id: "cmitpdeja", nom: "Autre nom", nomNormalise: "autre nom", userId: "compte-cible", ...periode }])
    const copie = await recreerReferentielPersonnel({
      ...base, modele: "ITP", delegue: t,
      donnees: { id: "cmitp", nom: "Tomate de saison", userId: "tiers", partageCommunaute: true, ...periode, typePlanche: undefined },
      relations: [{ fkField: "especeId", targetModel: "Espece", nullable: true }], resoudre: () => "Tomate",
    })
    expect(copie).toMatchObject({ id: "cmitpdeja", reprise: true, reprisePeriode: true })
    expect(t.create).not.toHaveBeenCalled()
  })
})

describe("tri des référentiels utiles au compte", () => {
  const modeles = [
    { name: "Espece", referentiel: true, pkField: "id", relations: [{ fkField: "familleId", targetModel: "Famille", nullable: true }] },
    { name: "Variete", referentiel: true, pkField: "id", relations: [{ fkField: "especeId", targetModel: "Espece", nullable: false }] },
    { name: "Aliment", referentiel: true, pkField: "id", relations: [] },
    { name: "Famille", referentiel: true, pkField: "id", relations: [] },
    { name: "Culture", referentiel: false, pkField: "id", relations: [{ fkField: "varieteId", targetModel: "Variete", nullable: true }, { fkField: "plancheId", targetModel: "Planche", nullable: true }] },
    { name: "PlanRation", referentiel: false, pkField: "id", relations: [] },
  ]

  it("retient ce que les données utilisent, puis ce dont ces entrées dépendent, et rien d'autre", () => {
    const utiles = referentielsUtilises(modeles, {
      Espece: [{ id: "e1", familleId: "f1" }, { id: "e-catalogue", familleId: "f2" }],
      Variete: [{ id: "v1", especeId: "e1" }, { id: "v-catalogue", especeId: "e-catalogue" }],
      Culture: [{ id: 1, varieteId: "v1", plancheId: "p1" }, { id: 2, varieteId: null }],
      PlanRation: [{ id: "r1", composition: [{ alimentId: "a1", quantiteKg: 2 }, null] }],
    }, undefined)
    expect(Object.fromEntries([...utiles].map(([modele, ids]) => [modele, [...ids]]))).toEqual({
      Variete: ["v1"], Aliment: ["a1"], Espece: ["e1"], Famille: ["f1"],
    })
  })

  it("une entrée gardée telle quelle ne tire pas ce dont elle dépend", () => {
    const data = { Espece: [{ id: "e1", familleId: null }], Variete: [{ id: "v1", especeId: "e1" }], Culture: [{ id: 1, varieteId: "v1" }] }
    expect([...referentielsUtilises(modeles, data, undefined).keys()]).toEqual(["Variete", "Espece"])
    expect([...referentielsUtilises(modeles, data, undefined, { gardees: new Set(["Variete:v1"]) }).keys()]).toEqual(["Variete"])
  })
})

// Une fiche qu'un autre membre a retirée du partage, ou laissée en partant, n'est
// pas dans le fichier : une référence obligatoire y faisait refuser toute la restauration.
describe("fiches d'un autre membre dont les données ne peuvent pas se passer (revue du 2026-12-22)", () => {
  const facultative = (fkField: string, targetModel: string) => ({ fkField, targetModel, nullable: true })
  const obligatoire = (fkField: string, targetModel: string) => ({ fkField, targetModel, nullable: false })
  const modeles = [
    { name: "Espece", referentiel: true, pkField: "id", relations: [] },
    { name: "Variete", referentiel: true, pkField: "id", relations: [obligatoire("especeId", "Espece")] },
    { name: "PorteGreffe", referentiel: true, pkField: "id", relations: [] },
    { name: "UserStockVariete", referentiel: false, pkField: "id", relations: [obligatoire("varieteId", "Variete")] },
    { name: "Culture", referentiel: false, pkField: "id", relations: [obligatoire("especeId", "Espece"), facultative("varieteId", "Variete")] },
    { name: "Arbre", referentiel: false, pkField: "id", relations: [facultative("especeId", "Espece"), facultative("porteGreffeId", "PorteGreffe")] },
  ]
  /** Rend une ligne par identifiant, sauf « disparue » ; toutes les fiches ont l'espèce `e-parente`. */
  const lire = vi.fn(async (_modele: { name: string }, ids: unknown[], champs: readonly string[]) =>
    ids.filter((id) => id !== "disparue").map((id) => ({ id, nom: `Fiche ${String(id)}`, ...(champs.includes("especeId") ? { especeId: "e-parente" } : {}) })))
  const demandes = () => lire.mock.calls.map(([modele, ids]) => [modele.name, ids])
  beforeEach(() => { lire.mockClear() })

  it("suit les liens obligatoires, de proche en proche, et ne lit que de quoi nommer la fiche", async () => {
    const data: Record<string, Ligne[]> = {
      Espece: [{ id: "e-visible" }], Variete: [],
      UserStockVariete: [{ id: 1, varieteId: "v-retiree" }],
      Culture: [{ id: 1, especeId: "e-visible" }, { id: 2, especeId: "e-retiree" }, { id: 3, especeId: "disparue" }],
    }
    await ajouterFichesCitees(modeles, data, "compte-source", lire)
    expect(demandes()).toEqual([["Espece", ["e-retiree", "disparue"]], ["Variete", ["v-retiree"]], ["Espece", ["e-parente"]]])
    expect(lire.mock.calls[0][2]).toEqual(["id", "nom", "type", "uniteRendement"])
    // L'auteur n'est pas nommé ; la marque d'un propriétaire suffit à la restauration.
    const autre = { userId: "communaute", partageCommunaute: false }
    expect(data.Variete).toEqual([{ id: "v-retiree", nom: "Fiche v-retiree", especeId: "e-parente", ...autre }])
    expect(data.Espece).toEqual([
      { id: "e-visible" }, { id: "e-retiree", nom: "Fiche e-retiree", ...autre }, { id: "e-parente", nom: "Fiche e-parente", ...autre },
    ])
  })

  it("part aussi des fiches du compte : sa variété, sans usage, garde l'espèce d'un autre", async () => {
    const data: Record<string, Ligne[]> = { Espece: [], Variete: [
      { id: "v-sienne", especeId: "e-retiree", userId: "compte-source" }, { id: "v-partagee", especeId: "e-inutile", userId: "tiers" },
    ] }
    await ajouterFichesCitees(modeles, data, "compte-source", lire)
    expect(demandes()).toEqual([["Espece", ["e-retiree"]]])
    // À la restauration, l'espèce ajoutée compte parmi les fiches utiles.
    expect(referentielsUtilises(modeles, data, "compte-source").get("Espece")).toEqual(new Set(["e-retiree"]))
    // Sauf si le compte qui restaure a encore cette variété : rien n'est à recréer.
    expect(referentielsUtilises(modeles, data, "compte-source", { sauf: new Set(["Variete:v-sienne"]) }).size).toBe(0)
  })

  it("n'ajoute rien pour un lien facultatif, que l'application masque et que la restauration laisse vide", async () => {
    await ajouterFichesCitees(modeles, {
      Espece: [{ id: "e1" }], Culture: [{ id: 1, especeId: "e1", varieteId: "v-retiree" }], Arbre: [{ id: 1, especeId: "e-retiree", porteGreffeId: "p-retire" }],
    }, "compte-source", lire)
    expect(lire).not.toHaveBeenCalled()
  })
})

describe("composition d'une ration", () => {
  it("fait suivre les aliments recréés et compte ceux qui restent indisponibles", () => {
    const resultat = remapperCompositionRation(
      [{ alimentId: "ancien", quantiteKg: 2 }, { alimentId: "perdu", quantiteKg: 1 }, "texte"],
      (id) => (id === "ancien" ? "nouveau" : undefined),
    )
    expect(resultat).toEqual({ composition: [{ alimentId: "nouveau", quantiteKg: 2 }, { alimentId: "perdu", quantiteKg: 1 }, "texte"], nonResolus: 1 })
    expect(remapperCompositionRation(null, () => "x")).toEqual({ composition: null, nonResolus: 0 })
  })
})
