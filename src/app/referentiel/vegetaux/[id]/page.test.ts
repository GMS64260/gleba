import { beforeEach, describe, expect, it, vi } from "vitest"
import { createElement, type ReactNode } from "react"
import { renderToString } from "react-dom/server"
import { SessionProvider } from "next-auth/react"

/**
 * Ticket QA cmvnu7ad8 (2026-10-25) : `/referentiel/vegetaux/Pommier` affichait
 * « NON_TROUVE » sous LEVÉE. La ligne du Pommier porte la sentinelle de
 * l'enrichissement automatique dans `temp_germination` (aucun nombre de jours
 * de levée), que la carte « Levée » affichait en repli.
 */

const mocks = vi.hoisted(() => ({ especeFindFirst: vi.fn(), especeFindMany: vi.fn(), lireCommunaute: vi.fn() }))

vi.mock("@/lib/encyclopedie/service", () => ({
  lireCommunauteVegetal: mocks.lireCommunaute,
  ErreurEncyclopedie: class extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status } },
}))
vi.mock("@/lib/prisma", () => ({ default: { espece: { findFirst: mocks.especeFindFirst, findMany: mocks.especeFindMany } } }))
// React 18 renderToString ne déroule pas les Server Components asynchrones.
// Les branches de navigation sont vérifiées dans ReferentielShell.test.ts.
vi.mock("@/components/referentiel/ReferentielShell", () => ({
  ReferentielShell: ({ children }: { children: ReactNode }) => children,
}))
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound")
  },
  permanentRedirect: (url: string) => {
    throw new Error(`permanentRedirect:${url}`)
  },
  usePathname: () => "/referentiel/vegetaux/pommier",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {}, forward() {} }),
}))

import FicheVegetalPage from "./page"

/** Ligne du Pommier telle que l'import des CSV enrichis l'a laissée. */
const POMMIER = {
  id: "Pommier",
  nom: "Pommier",
  nomLatin: "Malus domestica",
  type: "arbre_fruitier",
  description: null,
  userId: null,
  vivace: true,
  besoinEau: null,
  besoinFroid: "INCONNU",
  zonesAdaptees: "NON_TROUVE",
  densite: null,
  temperatureGerm: "NON_TROUVE",
  joursLevee: null,
  irrigation: "Moyen",
  rendement: 40,
  uniteRendement: "kg_arbre",
  besoinN: 3,
  besoinP: null,
  besoinK: null,
  niveau: "NON_TROUVE",
  modeSemis: null,
  tauxGermination: null,
  etalement: 4,
  semaineTaille: 8,
  conservation: true,
  usages: "N/A",
  effet: null,
  famille: { id: "Rosacées", nomFr: "Rosacées", intervalle: 4, description: null },
  associationDetails: [
    { association: { id: "asso-pommier-ciboulette", nom: "Pommier et ciboulette", description: "La ciboulette au pied limite la tavelure.", type: "favorable", details: [
      { espece: { id: "Pommier", nom: "Pommier", userId: null, partageCommunaute: false } },
      { espece: { id: "Ciboulette", nom: "Ciboulette", userId: null, partageCommunaute: false } },
      { espece: { id: "cprive000000000000000000", nom: "Variante privée", userId: "u1", partageCommunaute: false } },
    ] } },
  ],
  bioagresseurs: [{ bioagresseur: { id: "b1", nomCommun: "Carpocapse", nomLatin: "Cydia pomonella", type: "Ravageur", organeCible: "Fruit", periodePression: ["S18-S36"], methodesPbi: ["piège", "traitement_AB"] } }],
  portesGreffe: [{ porteGreffe: { id: "pg1", nom: "M9", vigueur: 1, precocite: 5, sensibilites: ["secheresse"], drageonnement: false } }],
  varietes: [
    {
      id: "Pommier Reine des Reinettes",
      nom: "Reine des Reinettes",
      userId: null,
      bio: false,
      semaineRecolte: null,
      dureeRecolte: null,
      semaineFloraison: null,
      dureeFloraison: null,
      groupePollinisation: "N/A",
      ploidie: null,
    },
  ],
  _count: { itps: 0 },
  itps: [],
  medias: [],
}

/** Espèces publiques : la liste sert à résoudre le slug, puis au maillage par famille. */
const PUBLIQUES = [
  { id: "Pommier", nom: "Pommier", userId: null },
  { id: "Poirier", nom: "Poirier", userId: null },
  { id: "Céleri branche", nom: "Céleri branche", userId: null },
]

async function rendreFiche(id = "pommier"): Promise<string> {
  const page = await FicheVegetalPage({ params: Promise.resolve({ id }) })
  return renderToString(createElement(SessionProvider, null, page))
}

describe("/referentiel/vegetaux/Pommier : sentinelle d'import jamais affichée", () => {
  beforeEach(() => {
    mocks.especeFindFirst.mockReset()
    mocks.especeFindFirst.mockResolvedValue(POMMIER)
    mocks.especeFindMany.mockResolvedValue(PUBLIQUES)
    mocks.lireCommunaute.mockResolvedValue({ sections: [], revisions: [], discussions: [] })
  })

  it("rejoue le ticket : sous LEVÉE, « À documenter » et non « NON_TROUVE »", async () => {
    const html = await rendreFiche()

    expect(html).not.toContain("NON_TROUVE")
    expect(html).toMatch(/>Levée<\/dt><dd[^>]*>À documenter<\/dd>/)
  })

  it("aucune autre caractéristique n'affiche de sentinelle", async () => {
    const html = await rendreFiche()

    expect(html).not.toMatch(/INCONNU|N\/A/)
    expect(html).toContain("Zones adaptées encore non documentées.")
    expect(html).not.toContain("Besoin de froid")
    expect(html).not.toContain("Groupe de floraison")
    // Les vraies valeurs restent.
    expect(html).toContain("Rosacées")
    expect(html).toContain("Moyen")
  })
})


describe("fiche contributive : contenus publiés et références", () => {
  beforeEach(() => {
    mocks.especeFindFirst.mockResolvedValue(POMMIER)
    mocks.especeFindMany.mockResolvedValue(PUBLIQUES)
    mocks.lireCommunaute.mockResolvedValue({
      sections: [{ section: "semis", contenu: "Un passage communautaire relu, servi dès le rendu HTML.", source: "https://example.org/reference", revisionId: "revision-publique", version: 1, signature: "Signature choisie", createdAt: "2026-10-26T10:00:00.000Z", licence: "CC BY 4.0" }],
      revisions: [], discussions: [],
    })
  })

  it("sert les textes relus dans le HTML sans attendre le chargement du client", async () => {
    const html = await rendreFiche()
    expect(html).toContain("Un passage communautaire relu, servi dès le rendu HTML.")
    expect(html).toContain("Signature choisie")
    expect(html).toContain('href="https://example.org/reference"')
    expect(html).toContain('id="communaute-fiche"')
    expect(html).toContain("Images documentaires")
    expect(html).toContain("Itinéraires techniques par contexte")
  })
})

/**
 * Search Console, 2026-12-17 : les fiches étaient servies à l'adresse de leur
 * identifiant (`/referentiel/vegetaux/C%C3%A9leri%20branche`), et les fiches les
 * plus courtes, « explorées, non indexées », taisaient des données du catalogue.
 */
describe("fiche : adresse par slug et contenu du catalogue", () => {
  beforeEach(() => {
    mocks.especeFindFirst.mockReset()
    mocks.especeFindFirst.mockResolvedValue(POMMIER)
    mocks.especeFindMany.mockResolvedValue(PUBLIQUES)
    mocks.lireCommunaute.mockResolvedValue({ sections: [], revisions: [], discussions: [] })
  })

  it("redirige l'ancienne adresse par identifiant vers le slug, requête comprise", async () => {
    await expect(FicheVegetalPage({ params: Promise.resolve({ id: "Pommier" }) })).rejects.toThrow("permanentRedirect:/referentiel/vegetaux/pommier")
    await expect(FicheVegetalPage({
      params: Promise.resolve({ id: "C%C3%A9leri%20branche" }),
      searchParams: Promise.resolve({ corriger: "ESPECE", ref: "Céleri branche" }),
    })).rejects.toThrow("permanentRedirect:/referentiel/vegetaux/celeri-branche?corriger=ESPECE&ref=C%C3%A9leri+branche")
    expect(mocks.especeFindFirst).not.toHaveBeenCalled()
  })

  it("répond introuvable pour un segment qui n'est ni un slug ni un identifiant public", async () => {
    await expect(FicheVegetalPage({ params: Promise.resolve({ id: "inconnu" }) })).rejects.toThrow("notFound")
  })

  it("sert la fiche à l'adresse du slug, en lisant l'espèce par son identifiant", async () => {
    const html = await rendreFiche("pommier")
    expect(mocks.especeFindFirst.mock.calls[0][0].where.AND[0]).toEqual({ id: "Pommier" })
    expect(html).toContain("Fil d’Ariane")
    expect(html).toContain('"@type":"BreadcrumbList"')
    expect(html).toContain("https://gleba.fr/referentiel/vegetaux/pommier")
  })

  it("affiche les repères renseignés du catalogue, sans sentinelle ni ligne vide", async () => {
    const html = await rendreFiche()
    expect(html).toContain("Repères de culture")
    expect(html).toContain("40 kg par arbre")
    expect(html).toContain("azote 3/5")
    expect(html).toContain("Se conserve bien après récolte")
    expect(html).not.toContain("Niveau de difficulté")
    expect(html).not.toContain("Usages")
    expect(html).not.toContain("Taux de germination")
  })

  // Relecture de la vitrine, 2026-12-25 : la fiche du pommier demandait d'attendre
  // quatre ans avant de le remettre « sur la même planche ».
  it("parle de taille sur la fiche d'un arbre, jamais de planche ni de rotation", async () => {
    mocks.especeFindFirst.mockResolvedValue({ ...POMMIER, besoinFroid: "eleve" })
    const html = await rendreFiche()
    expect(html).toContain("Quand tailler et récolter")
    expect(html).toContain("taille, récolte et variétés")
    expect(html).toContain("Besoin de froid\u00a0: <strong>élevé</strong>")
    expect(html).not.toContain("sur la même planche")
    expect(html).not.toContain("Construire sa rotation")
  })

  it("maille la fiche : associations, famille, sans jamais lier une espèce privée", async () => {
    const html = await rendreFiche()
    expect(html).toContain("Associations favorables")
    expect(html).toContain('href="/referentiel/vegetaux/ciboulette"')
    expect(html).not.toContain("Variante privée")
    expect(html).not.toContain("Associations à éviter")
    expect(html).toContain("Carpocapse")
    expect(html).toContain("semaines 18 à 36")
    expect(html).toContain("traitement AB")
    expect(html).toContain("M9")
    expect(html).toContain("Autres végétaux de la même famille")
    expect(html).toContain('href="/referentiel/vegetaux/poirier"')
  })
})
