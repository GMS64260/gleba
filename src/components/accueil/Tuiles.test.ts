/**
 * Rendu serveur des tuiles de l'accueil v2 dans leurs trois états
 * (chargement, vide, données) : la preuve visuelle se fait au navigateur sur
 * le build Docker (jamais de `next build` sur l'hôte), ceci garantit au
 * moins qu'aucune tuile ne lève et que l'information est portée en texte.
 */

import { describe, expect, it, vi } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

// Le bouton « Noter » de l'en-tête lit les univers actifs de la ferme.
vi.mock("@/hooks/use-modules", () => ({ useModules: () => ({ modules: ["maraichage", "verger", "elevage"], loading: false }) }))
vi.mock("@/hooks/use-acces-service", () => ({ useAccesService: () => ({ acces: {} }) }))

import { AccueilEnTete, libelleDate } from "./AccueilEnTete"
import { PlanVignette } from "./PlanVignette"
import { TuileAgent, alerteMeteoPrioritaire } from "./TuileAgent"
import { TuileAujourdhui } from "./TuileAujourdhui"
import { TuileElevage } from "./TuileElevage"
import { TuileCarte, TuileJournal, TuileRaccourcis, TuileStocks, TuileTresorerie, TuileVentes, TuileVerger } from "./TuilesCatalogue"
import { TuilePlan, TuilePlanVide } from "./TuilePlan"
import { TuileSemaine } from "./TuileSemaine"
import { ContexteDroitEcriture } from "@/components/exploitation/ZoneSaisie"
import { calculerFenetreTravail, phraseFenetreTravail } from "@/lib/accueil/fenetre-travail"
import type { ElementAujourdhui, PlanVignetteDonnees } from "@/lib/accueil/types"

const element = (p: Partial<ElementAujourdhui> & Pick<ElementAujourdhui, "id" | "etat" | "titre">): ElementAujourdhui => ({
  source: "recolte",
  module: "maraichage",
  meta: [],
  action: { libelle: "Ouvrir", href: "/taches" },
  retardJours: 0,
  plancheIds: [],
  ...p,
})

const plan: PlanVignetteDonnees = {
  planches: [
    { id: "a", nom: "A1", posX: 0, posY: 0, largeur: 0.8, longueur: 10, rotation2D: 0, etat: "arroser" },
    { id: "b", nom: "B1", posX: 2, posY: 0, largeur: 0.8, longueur: 10, rotation2D: 0, etat: "recolter" },
    { id: "c", nom: "C1", posX: 4, posY: 0, largeur: 0.8, longueur: 10, rotation2D: 15, etat: "libre" },
  ],
  arbres: [{ id: 1, posX: 10, posY: 5, envergure: 3 }],
  objets: [{ id: 1, type: "serre", posX: -8, posY: 0, largeur: 4, longueur: 8, rotation2D: 0 }],
}

describe("AccueilEnTete", () => {
  it("date longue capitalisée et fenêtre de travail en texte", () => {
    expect(libelleDate("2026-10-08")).toBe("Jeudi 8 octobre")
    const html = renderToStaticMarkup(
      createElement(AccueilEnTete, {
        date: "2026-10-08",
        fenetre: { principal: "sec jusqu'à samedi", details: ["6 mm dimanche"] },
      }),
    )
    expect(html).toContain("Jeudi 8 octobre")
    expect(html).toContain("sec jusqu&#x27;à samedi")
    expect(html).toContain("6 mm dimanche")
    expect(html).toContain("+ Récolte")
  })

  it("n'accuse pas une parcelle manquante quand la météo est en panne ou absente du compte", () => {
    const rendu = (p: Partial<Parameters<typeof AccueilEnTete>[0]>) =>
      renderToStaticMarkup(createElement(AccueilEnTete, { date: "2026-10-08", fenetre: null, ...p }))
    expect(rendu({})).toContain("indisponible sans parcelle géolocalisée")
    expect(rendu({ erreurFenetre: true })).toContain("météo indisponible pour le moment")
    expect(rendu({ erreurFenetre: true })).not.toContain("sans parcelle")
    expect(rendu({ sansMeteo: true })).not.toContain("Fenêtre de travail")
  })
})

describe("TuileAujourdhui", () => {
  it("chargement, puis état vide honnête quand une source manque", () => {
    const chargement = renderToStaticMarkup(
      createElement(TuileAujourdhui, { elements: [], sourcesEnErreur: [], chargement: true, erreur: null }),
    )
    expect(chargement).toContain("lecture en cours")

    const vide = renderToStaticMarkup(
      createElement(TuileAujourdhui, { elements: [], sourcesEnErreur: ["irrigation"], chargement: false, erreur: null }),
    )
    expect(vide).toContain("Sources indisponibles : irrigation")
    expect(vide).not.toContain("Rien d&#x27;urgent aujourd")
  })

  it("rend les lignes avec leur état en texte et replie au-delà de huit", () => {
    const elements = Array.from({ length: 10 }, (_, i) =>
      element({ id: `e${i}`, etat: i === 0 ? "critique" : i === 1 ? "attention" : "info", titre: `Ligne ${i}`, retardJours: i === 1 ? 3 : 0 }),
    )
    const html = renderToStaticMarkup(
      createElement(TuileAujourdhui, { elements, sourcesEnErreur: [], chargement: false, erreur: null }),
    )
    expect(html).toContain("10 choses · classées par urgence")
    expect(html).toContain("Urgent")
    expect(html).toContain("En retard")
    expect(html).toContain("Ligne 7")
    expect(html).not.toContain("Ligne 8")
    expect(html).toContain("Voir les 2 autres")
  })

  it("une ligne qui porte sa mutation a un bouton, les autres un lien", () => {
    const html = renderToStaticMarkup(
      createElement(TuileAujourdhui, {
        elements: [
          element({
            id: "semis:1",
            etat: "attention",
            titre: "Semer phacélie B4",
            retardJours: 2,
            action: {
              libelle: "Fait",
              href: "/taches",
              mutation: { url: "/api/cultures/1", corps: { semisFait: true }, inverse: { semisFait: false }, titre: "Semis noté" },
            },
          }),
          element({ id: "recolte:2", etat: "info", titre: "Récolter radis B1", action: { libelle: "Récolte", href: "/maraichage/recoltes" } }),
        ],
        sourcesEnErreur: [],
        chargement: false,
        erreur: null,
      }),
    )
    expect(html).toMatch(/<button[^>]*>Fait<\/button>/)
    expect(html).toMatch(/<a[^>]*href="\/maraichage\/recoltes"[^>]*>Récolte<\/a>/)
  })
})

describe("TuilePlan et PlanVignette", () => {
  it("peint les états et les dit en texte", () => {
    const html = renderToStaticMarkup(createElement(TuilePlan, { plan, nomFerme: "Ferme du Bois Joli", chargement: false }))
    expect(html).toContain("Ferme du Bois Joli")
    expect(html).toContain("1 à arroser")
    expect(html).toContain("1 à récolter")
    expect(html).toContain("Ouvrir le plan")
    expect(html).toContain("var(--argile)")
    expect(html).toContain("rotate(15")
  })

  const vide = { planches: [], arbres: [], objets: [] }
  const rendu = (plan: PlanVignetteDonnees | null, erreur = false) =>
    renderToStaticMarkup(createElement(TuilePlan, { plan, nomFerme: null, chargement: false, erreur }))

  it("montre aussi la ferme sans planches, sans compteur nul", () => {
    for (const [contenu, texte] of [[{ arbres: plan.arbres }, "1 arbre"], [{ objets: plan.objets }, "1 aménagement"]] as const) {
      const html = rendu({ ...vide, ...contenu })
      expect(html).toContain(texte)
      expect(html).toContain("Ouvrir le plan")
      expect(html).not.toMatch(/0 en place|Dessiner la ferme/)
    }
    expect(rendu({ ...vide, fondGlobal: true })).toContain("Ouvrir le plan")
    expect(rendu({ ...plan, placementsAutomatiques: 2 })).toContain("Placement automatique de 2 planches")
  })

  it("ouvre la carte si seules des parcelles sont dessinées", () => {
    const carte = { nbParcelles: 1, surfaceHa: 1, vignette: { largeur: 80, hauteur: 80, formes: [
      { nom: "Pré", id: "p", anneaux: ["0,0 30,30 0,30"], couleur: null },
    ] } }
    const html = rendu({ ...vide, carte })
    expect(html).toContain("1 parcelle")
    expect(html).toContain("<polygon")
    expect(html).toContain('href="/jardin/carte"')
    expect(html).not.toContain("Dessiner la ferme")
  })

  it("distingue un plan vide, indisponible et incomplet", () => {
    expect(rendu(vide)).toContain("Dessiner la ferme")
    expect(rendu(null)).toContain("Aperçu indisponible")
    expect(rendu(vide, true)).not.toContain("Dessiner la ferme")
    expect(rendu(plan, true)).toContain("Aperçu incomplet")
  })

  it("état vide et chargement sans lever", () => {
    expect(renderToStaticMarkup(createElement(TuilePlanVide, {}))).toContain("Dessiner la ferme")
    expect(renderToStaticMarkup(createElement(TuilePlan, { plan: null, nomFerme: null, chargement: true }))).toContain("chargement")
    expect(renderToStaticMarkup(createElement(PlanVignette, { plan: { planches: [], arbres: [], objets: [] } }))).toContain("<svg")
  })
})

describe("TuileSemaine", () => {
  it("sept jours, pluie et gel en texte, parcelle en sous-titre", () => {
    const previsions = Array.from({ length: 7 }, (_, i) => ({
      date: `2026-10-${String(8 + i).padStart(2, "0")}`,
      tempMin: i === 5 ? -1 : 6,
      tempMax: 17,
      precipitation: i === 3 ? 6 : 0,
      sunshine: 7,
    }))
    const html = renderToStaticMarkup(
      createElement(TuileSemaine, {
        meteo: { parcelle: { id: "p", nom: "Serre" }, actuelle: null, previsions, alertes: [] },
        chargement: false,
        erreur: null,
      }),
    )
    expect(html).toContain("Serre")
    expect(html).toContain("6 mm")
    expect(html).toContain("gel")
    expect((html.match(/<li/g) ?? []).length).toBe(7)
  })

  it("un jour de gel et de pluie montre les deux, avec la même quantité que le résumé de la page", () => {
    const previsions = Array.from({ length: 7 }, (_, i) => ({
      date: `2026-12-${String(31 - 6 + i).padStart(2, "0")}`,
      tempMin: i === 0 ? -1 : 6,
      tempMax: 5,
      precipitation: i === 0 ? 18 : 0,
      sunshine: 1,
    }))
    const html = renderToStaticMarkup(
      createElement(TuileSemaine, {
        meteo: { parcelle: { id: "p", nom: "Champ" }, actuelle: null, previsions, alertes: [] },
        chargement: false,
        erreur: null,
      }),
    )
    const premiereCase = html.slice(html.indexOf("<li"), html.indexOf("</li>"))
    expect(premiereCase).toContain("gel")
    expect(premiereCase).toContain("18 mm")
    // Le résumé sous le titre de la page lit le même tableau : même jour, même quantité.
    const phrase = phraseFenetreTravail(calculerFenetreTravail(previsions), new Date(2026, 11, 25, 9))
    expect(phrase.principal).toBe("pluie aujourd'hui · 18 mm")
  })

  it("sans parcelle : le dit et propose de placer la ferme", () => {
    const html = renderToStaticMarkup(createElement(TuileSemaine, { meteo: null, chargement: false, erreur: null }))
    expect(html).toContain("Aucune parcelle géolocalisée")
    expect(html).toContain("Placer la ferme")
  })
})

describe("TuileAgent", () => {
  it("alerte météo d'abord, danger avant attention", () => {
    const alertes = [
      { type: "vent_traitement", niveau: "attention" as const, date: "2026-10-09", message: "Vent fort", details: "" },
      { type: "gel", niveau: "danger" as const, date: "2026-10-13", message: "Gel probable mardi nuit", details: "-1 °C à la parcelle." },
    ]
    expect(alerteMeteoPrioritaire(alertes)?.type).toBe("gel")
    const html = renderToStaticMarkup(
      createElement(TuileAgent, { alerteMeteo: alertes[1], elements: [], chargement: false }),
    )
    expect(html).toContain("Gel probable mardi nuit")
    expect(html).toContain("Ouvrir la météo")
    expect(html).toContain("Demander à Gleba")
  })

  it("sinon la ligne critique du jour, sinon une invitation", () => {
    const critique = renderToStaticMarkup(
      createElement(TuileAgent, {
        alerteMeteo: null,
        elements: [element({ id: "i", etat: "critique", titre: "Arroser C1, C2", meta: ["6 cultures"], action: { libelle: "Noter", href: "/x" } })],
        chargement: false,
      }),
    )
    expect(critique).toContain("Arroser C1, C2")
    expect(critique).toContain("Noter")
    const calme = renderToStaticMarkup(createElement(TuileAgent, { alerteMeteo: null, elements: [], chargement: false }))
    expect(calme).toContain("Rien d&#x27;urgent signalé")
  })
})

describe("TuileElevage", () => {
  it("échéances avec état et lien, état vide sinon", () => {
    const html = renderToStaticMarkup(
      createElement(TuileElevage, {
        elevage: {
          animauxActifs: 48,
          counts: { total: 2, urgent: 1, dansListeDuJour: 0 },
          echeances: [
            { id: "soin-1", kind: "soin_retard", date: null, joursRestants: -2, titre: "Vermifuge — Noisette", detail: "en retard de 2 j", gravite: "urgent" },
            { id: "att-1", kind: "attente_lait", date: null, joursRestants: 6, titre: "Lait non commercialisable — Noisette", detail: "remise en vente le 15/10", gravite: "urgent" },
          ],
        },
        chargement: false,
      }),
    )
    expect(html).toContain("48 animaux · 1 urgent")
    expect(html).toContain('data-etat="critique"')
    expect(html).toContain('data-etat="info"')
    expect(html).toContain("/elevage?tab=alimentation&amp;sub=soins")
    const dejaDansLaListe = renderToStaticMarkup(
      createElement(TuileElevage, {
        elevage: { animauxActifs: 19, counts: { total: 2, urgent: 2, dansListeDuJour: 2 }, echeances: [] },
        chargement: false,
      }),
    )
    expect(dejaDansLaListe).toContain("2 dans la liste du jour")
    expect(dejaDansLaListe).toContain("Rien d&#x27;autre sous 7 jours")
    const vide = renderToStaticMarkup(createElement(TuileElevage, { elevage: null, chargement: false }))
    expect(vide).toContain("Aucune échéance sous 7 jours")
  })
})

describe("tuiles du catalogue", () => {
  it("Résultat : créances en lignes de registre, retard en verbe, total à encaisser", () => {
    const html = renderToStaticMarkup(
      createElement(TuileTresorerie, {
        chargement: false,
        tresorerie: {
          devise: "EUR", revenusYtd: 12000, depensesYtd: 8000, beneficeYtd: 4000, margePercentYtd: 33,
          revenusYtdParDevise: [{ monnaie: "EUR", total: 12000 }], depensesYtdParDevise: [{ monnaie: "EUR", total: 8000 }],
          beneficeYtdParDevise: [{ monnaie: "EUR", total: 4000 }],
          creances: [
            { id: 1, numero: "F-2026-0002", client: "La Table du Bocage", montant: 1111.24, monnaie: "EUR", echeance: "2026-08-15T00:00:00.000Z", retardJours: 56 },
            { id: 2, numero: "F-2026-0009", client: "AMAP du Bourg", montant: 240, monnaie: "EUR", echeance: "2026-10-20T00:00:00.000Z", retardJours: 0 },
          ],
          totalCreances: 1351, totalCreancesParDevise: [{ monnaie: "EUR", total: 1351.24 }],
          nbDepensesNonPayees: 2, depensesNonPayees: 380, depensesNonPayeesParDevise: [{ monnaie: "EUR", total: 380 }],
        },
      }),
    )
    expect(html).toContain('data-etat="critique"')
    expect(html).toContain("À relancer")
    expect(html).toContain("À encaisser")
    expect(html).toContain("échue depuis 56 j")
    expect(html).toContain("2 dépenses à régler")
  })

  it("Trésorerie et Ventes : deux devises, deux totaux, jamais une somme (lot devise-totaux-api)", () => {
    const net = (h: string) => h.replace(/[\u00a0\u202f]/g, " ")
    const html = net(renderToStaticMarkup(
      createElement(TuileTresorerie, {
        chargement: false,
        tresorerie: {
          devise: "XPF", revenusYtd: null, depensesYtd: 0, beneficeYtd: null, margePercentYtd: null,
          revenusYtdParDevise: [{ monnaie: "EUR", total: 316.5 }, { monnaie: "XPF", total: 1000 }],
          depensesYtdParDevise: [{ monnaie: "XPF", total: 0 }],
          beneficeYtdParDevise: [{ monnaie: "EUR", total: 316.5 }, { monnaie: "XPF", total: 1000 }],
          creances: [
            { id: 1, numero: "F-2026-0001", client: "Client fictif", montant: 105.5, monnaie: "EUR", echeance: null, retardJours: 0 },
            { id: 3, numero: "F-2026-0003", client: "Client fictif", montant: 1000, monnaie: "XPF", echeance: null, retardJours: 0 },
          ],
          totalCreances: null, totalCreancesParDevise: [{ monnaie: "EUR", total: 316.5 }, { monnaie: "XPF", total: 1000 }],
          nbDepensesNonPayees: 0, depensesNonPayees: 0, depensesNonPayeesParDevise: [{ monnaie: "XPF", total: 0 }],
        },
      }),
    ))
    expect(html).toContain("316,50 €")
    expect(html).toContain("1 000 F")
    expect(html).toContain("105,50 €")
    expect(html).not.toContain("1 316")
    expect(html).not.toContain("marge")
    const ventes = net(renderToStaticMarkup(
      createElement(TuileVentes, { chargement: false, ventes: { devise: "XPF", totalMois: null, nbMois: 3,
        totalMoisParDevise: [{ monnaie: "EUR", total: 316.5 }, { monnaie: "XPF", total: 1000 }],
        dernieres: [{ id: "facture-1", date: "2026-11-16T00:00:00.000Z", description: "Facture F-2026-0001", montant: 105.5, monnaie: "EUR", client: null, paye: false }] } }),
    ))
    expect(ventes).toContain("316,50 € · 1 000 F ce mois")
    expect(ventes).toContain("105,50 €")
  })

  it("Verger : un lot par geste, « Fait » n'est pas promis ici, l'état vide parle", () => {
    const html = renderToStaticMarkup(
      createElement(TuileVerger, {
        chargement: false,
        verger: { lots: [{ cle: "taille|Taille en vert", libelle: "Taille en vert", type: "taille", nbArbres: 4, arbres: ["P1", "P2", "P3"], fenetre: "septembre-octobre", echeance: null, enRetard: false }], counts: { aFaire: 4, aVenir: 2 } },
      }),
    )
    expect(html).toContain("Taille en vert")
    expect(html).toContain("4 arbres")
    expect(html).toContain("fenêtre septembre-octobre")
    expect(html).toContain("4 à faire · 2 à venir")
    const vide = renderToStaticMarkup(createElement(TuileVerger, { chargement: false, verger: { lots: [], counts: { aFaire: 0, aVenir: 0 } } }))
    expect(vide).toContain("Rien à faire au verger")
  })

  it("Stocks, Ventes, Journal : états en verbe, aucune couleur seule", () => {
    const stocks = renderToStaticMarkup(
      createElement(TuileStocks, { chargement: false, stocks: { aliments: [{ id: "foin", nom: "Foin", stock: 0, stockMin: 200 }], peremptions: [{ id: "m1", titre: "Vermifuge X périme", detail: null, joursRestants: 3 }] } }),
    )
    expect(stocks).toContain("Épuisé")
    expect(stocks).toContain("Bientôt périmé")
    const ventes = renderToStaticMarkup(
      createElement(TuileVentes, { chargement: false, ventes: { devise: "EUR", totalMois: 420, totalMoisParDevise: [{ monnaie: "EUR", total: 420 }], nbMois: 3, dernieres: [{ id: "vente-1", date: "2026-10-09T00:00:00.000Z", description: "Panier légumes", montant: 25, monnaie: "EUR", client: "Marie", paye: false }] } }),
    )
    expect(ventes).toContain("Panier légumes")
    expect(ventes).toContain("À encaisser")
    const journal = renderToStaticMarkup(
      createElement(TuileJournal, { chargement: false, journal: { entrees: [{ id: "intervention:1", date: "2026-10-09T00:00:00.000Z", titre: "desherbage", detail: "Planche B1", href: "/interventions" }] } }),
    )
    expect(journal).toContain("desherbage")
    expect(journal).toContain("Planche B1")
  })

  it("Raccourcis : seuls les modules actifs ont leur raccourci ; Carte dessine les parcelles", () => {
    const raccourcis = renderToStaticMarkup(createElement(TuileRaccourcis, { modules: ["maraichage"] }))
    expect(raccourcis).toContain("Noter une récolte")
    expect(raccourcis).not.toContain("Soin")
    expect(raccourcis).toContain("Demander à Gleba")
    const carte = renderToStaticMarkup(
      createElement(TuileCarte, {
        chargement: false,
        carte: { nbParcelles: 1, surfaceHa: 0.5, vignette: { largeur: 320, hauteur: 180, formes: [{ id: "a", nom: "Le Clos", anneaux: ["10,10 100,10 100,100"], couleur: null }] } },
      }),
    )
    expect(carte).toContain("<polygon")
    expect(carte).toContain("1 parcelle · 0,5 ha")
    expect(carte).toContain("Le Clos")
  })
})

describe("accueil d'un accès en consultation (FB-MEN7W7)", () => {
  const consulter = (noeud: React.ReactElement) => renderToStaticMarkup(createElement(ContexteDroitEcriture.Provider, { value: false }, noeud))

  it("ne propose aucune saisie, et garde la lecture", () => {
    expect(consulter(createElement(AccueilEnTete, { date: "2026-08-17", fenetre: null }))).not.toMatch(/Noter|Récolte/)
    const raccourcis = consulter(createElement(TuileRaccourcis, { modules: ["maraichage", "verger", "elevage", "comptabilite"] }))
    expect(raccourcis).not.toMatch(/Noter|nouvelle=1|action=nouveau|tab=saisie|href="\/taches"/)
    expect(raccourcis).toContain("href=")
    expect(consulter(createElement(TuileJournal, { chargement: false, journal: { entrees: [] } }))).not.toContain("Noter une intervention")
  })

  it("une ligne du jour s'ouvre au lieu de se marquer faite", () => {
    const html = consulter(createElement(TuileAujourdhui, {
      elements: [element({ id: "m", etat: "attention", titre: "Semis carotte", action: { libelle: "Fait", href: "/taches", mutation: { methode: "PATCH", url: "/api/cultures/1", corps: {} } } as never })],
      sourcesEnErreur: [], chargement: false, erreur: null,
    }))
    expect(html).toContain("Semis carotte")
    expect(html).toMatch(/<a [^>]*href="\/taches"[^>]*>[^<]*Ouvrir/)
    expect(html).not.toContain("Fait</button>")
  })
})
