import PDFDocument from "pdfkit"
import { describe, expect, it } from "vitest"

import { paiementParMode, type PaiementFacture } from "@/lib/comptabilite/encaissement-facture"
import {
  decimalesPrixUnitaire,
  formatPrixUnitaire,
  mentionPrixUnitaireTTC,
  prixUnitaireTTCSaisi,
} from "@/lib/comptabilite/prix-unitaire"
import { blocNotesFacture, dessinerFacture } from "@/lib/facture-pdf"
import type { FacturePourExport } from "@/lib/facture-structuree"
import type { EmetteurSnapshot } from "@/lib/facture-utils"

/**
 * Ticket cmvflhyyu (QA 2026-10-19) : le texte saisi dans « Notes / Conditions »
 * n'apparaissait pas sur le PDF de la facture. Il est imprimé dans un bloc
 * « Conditions et notes », retours à la ligne compris, sans régresser le
 * correctif du 2026-10-12 (pas de page vide pour le pied).
 */

const emetteur: EmetteurSnapshot = {
  raisonSociale: "Ferme des Essais",
  formeJuridique: "EARL",
  territoire: "METROPOLE",
  siret: "73282932000074",
  siren: "732829320",
  identifiantLegal: null,
  devise: "EUR",
  numeroTvaIntracom: "FR44732829320",
  regimeFiscal: "micro-BA",
  regimeTva: "reel-simplifie",
  optionTvaDebits: false,
  adresseSiege: "12 chemin des Vignes",
  codePostal: "64000",
  ville: "Pau",
  pays: "France",
  emailContact: "contact@ferme-essais.example",
  telContact: null,
  capitalSocial: null,
  rib: "FR7630006000011234567890189",
  bic: "AGRIFRPP",
  banqueNom: "Banque",
  logoUrl: null,
  certifBioOrganisme: null,
  tauxPenalitesRetard: "3 fois le taux légal",
  indemniteRecouvrement: 40,
  tauxEscompte: "néant",
}

const facture = (extra: Record<string, unknown> = {}): FacturePourExport =>
  ({
    id: 1, userId: "u", numero: "F-2026-0050", type: "facture", clientId: null, client: null,
    clientNom: "Client de test", clientAdresse: "1 rue de l'Essai, 64000 Pau", clientSiret: null, clientSiren: null, clientTvaIntra: null,
    date: new Date("2026-10-19T00:00:00+02:00"), dateEcheance: new Date("2026-11-18T00:00:00+01:00"), objet: "Légumes de saison",
    categorieOperation: "mixte", dateLivraison: null, adresseLivraison: null, codePostalLivraison: null, villeLivraison: null, paysLivraison: null,
    totalHT: 150, totalTVA: 15.5, totalTTC: 165.5, totauxParTauxTva: { "5.5": { ht: 100, tva: 5.5, ttc: 105.5 }, "20": { ht: 50, tva: 10, ttc: 60 } },
    statut: "emise", datePaiement: null, modePaiement: null, factureOrigineId: null, conditionsPaiement: null,
    mentionsSpecifiques: ["escompte", "penalites", "indemnite-40"], emetteurSnapshot: emetteur, notes: null, mentionsLegales: null,
    createdAt: new Date(), updatedAt: new Date(),
    lignes: [
      { id: 1, factureId: 1, ordre: 0, description: "Légumes", quantite: 10, unite: "kg", prixUnitaire: 10, tauxTVA: 5.5, montantHT: 100, montantTVA: 5.5, montantTTC: 105.5, statutBio: null },
      { id: 2, factureId: 1, ordre: 1, description: "Livraison", quantite: 1, unite: "forfait", prixUnitaire: 50, tauxTVA: 20, montantHT: 50, montantTVA: 10, montantTTC: 60, statutBio: null },
    ],
    ...extra,
  }) as unknown as FacturePourExport

type Evenement = { page: true } | { texte: string; y: number }

/** Dessine la facture en relevant chaque texte posé et chaque page ouverte. */
async function dessiner(f: FacturePourExport, paiement?: PaiementFacture | null): Promise<Evenement[]> {
  const doc = new PDFDocument({ size: "A4", margin: 50 })
  const evenements: Evenement[] = []
  doc.on("pageAdded", () => evenements.push({ page: true }))
  const texteOriginal = doc.text.bind(doc) as unknown as (...args: unknown[]) => PDFKit.PDFDocument
  ;(doc as unknown as { text: (...args: unknown[]) => PDFKit.PDFDocument }).text = (...args: unknown[]) => {
    evenements.push({ texte: String(args[0]), y: typeof args[2] === "number" ? args[2] : doc.y })
    return texteOriginal(...args)
  }
  const fin = new Promise<void>((resolve) => doc.on("end", () => resolve()))
  doc.on("data", () => {})
  dessinerFacture(doc, f, emetteur, null, paiement)
  doc.end()
  await fin
  return evenements
}

const textes = (ev: Evenement[]) => ev.flatMap((e) => ("texte" in e ? [e.texte] : []))
const pagesAjoutees = (ev: Evenement[]) => ev.filter((e) => "page" in e).length

describe("PDF remis au client après un retour de marchandise", () => {
  it("affiche le total de l’avoir sans demander au client de le payer", async () => {
    const ev = await dessiner(facture({
      type: "avoir", numero: "AV-2026-0012", factureOrigineId: 11,
      objet: "Avoir sur facture F-2026-0011", dateEcheance: null,
    }))
    const texte = textes(ev).join("\n")
    expect(texte).toMatch(/Total avoir TTC\n165,50 €/)
    expect(texte).toContain("Émis le ")
    expect(texte).toContain("BÉNÉFICIAIRE")
    expect(texte).not.toMatch(/à payer|Règlement par virement|IBAN |FACTURÉ À/i)
    expect(pagesAjoutees(ev)).toBe(0)
  })

  it("l’annulation d’un avoir ne présente pas la facture comme annulée", async () => {
    const texte = textes(await dessiner(facture({ type: "avoir", statut: "annulee" }))).join("\n")
    expect(texte).toContain("AVOIR ANNULÉ")
    expect(texte).not.toContain("FACTURE ANNULÉE")
  })

  it("garde le total à payer et les instructions de virement de la facture d’origine", async () => {
    const texte = textes(await dessiner(facture())).join("\n")
    expect(texte).toMatch(/Net à payer TTC\n165,50 €/)
    expect(texte).toContain("Émise le ")
    expect(texte).toContain("FACTURÉ À")
    expect(texte).toContain("Règlement par virement")
    expect(texte).toContain("IBAN ")
  })
})

describe("PDF de facture : conditions et notes saisies", () => {
  it("imprime le texte de « Notes / Conditions » avec ses retours à la ligne, sur une seule page", async () => {
    const notes = "Paiement à 30 jours par virement.\nRéférence à rappeler : F-2026-0050."
    const ev = await dessiner(facture({ notes }))
    expect(textes(ev)).toContain("Conditions et notes")
    expect(textes(ev)).toContain(notes)
    expect(pagesAjoutees(ev)).toBe(0)
  })

  it("n'imprime aucun bloc quand les notes sont vides ou ne répètent que l'objet", async () => {
    expect(blocNotesFacture({ type: "facture", notes: "  ", objet: null })).toBeNull()
    expect(blocNotesFacture({ type: "facture", notes: "Légumes de saison", objet: "Légumes de saison" })).toBeNull()
    const ev = await dessiner(facture())
    expect(textes(ev)).not.toContain("Conditions et notes")
    expect(pagesAjoutees(ev)).toBe(0)
  })

  it("titre le bloc « Motif de l'avoir » sur un avoir", () => {
    expect(blocNotesFacture({ type: "avoir", notes: "Retour de marchandise", objet: "Avoir sur facture F-2026-0001 — Retour de marchandise" })).toEqual({
      titre: "Motif de l'avoir",
      texte: "Retour de marchandise",
    })
  })

  it("de longues notes repoussent le pied sur une page qui a un contenu, jamais sur une page vide", async () => {
    const notes = Array.from({ length: 30 }, (_, i) => `Ligne de condition ${i + 1} : règlement par virement à réception.`).join("\n")
    const ev = await dessiner(facture({ notes }))
    expect(textes(ev)).toContain(notes)
    expect(textes(ev)).toContain("Mentions légales")
    // Au plus une page de plus, et la dernière porte autre chose que la seule
    // ligne « Document généré le… ».
    expect(pagesAjoutees(ev)).toBeLessThanOrEqual(1)
    const dernierePage = ev.slice(ev.map((e) => "page" in e).lastIndexOf(true) + 1)
    const contenus = textes(dernierePage).filter((t) => !t.startsWith("Document généré le"))
    expect(contenus.length).toBeGreaterThan(0)
    // Aucun texte posé sous la marge basse (hors pied « Document généré »), ce
    // qui ferait ouvrir une page en cascade par pdfkit.
    for (const e of ev) {
      if ("texte" in e && !e.texte.startsWith("Document généré le")) expect(e.y).toBeLessThan(842 - 50)
    }
  })
})

/**
 * Ticket cmvnuxvax (QA 2026-10-25) — 40 tiges de dahlia vendues 1,20 € TTC la
 * tige avec facture automatique (TVA 5,5 %) : le PDF F-2026-0012 affichait
 * « PU HT 1,14 » pour un total HT de 45,50 € (40 × 1,14 = 45,60). Le PU HT
 * stocké est exact (1,20 / 1,055) ; seul son affichage l'arrondissait. À
 * 4 décimales il reste un arrondi (29 × 1,1374 = 32,98 pour 32,99 exacts) :
 * la mention « soit 1,20 € TTC » donne la référence exacte.
 */
const PU_HT_EXACT = 1.2 / 1.055
const TOTAL_HT = 48 / 1.055

describe("prix unitaire de facture : une seule règle d'affichage", () => {
  it("2 décimales quand elles suffisent, sinon jusqu'à 4", () => {
    expect(formatPrixUnitaire(10)).toBe("10,00")
    expect(formatPrixUnitaire(1.5)).toBe("1,50")
    expect(formatPrixUnitaire(1.125)).toBe("1,125")
    expect(formatPrixUnitaire(PU_HT_EXACT)).toBe("1,1374")
    expect(decimalesPrixUnitaire(PU_HT_EXACT)).toBe(4)
    // Franc Pacifique : pas de centimes, sauf si le prix en a besoin.
    expect(formatPrixUnitaire(150, "XPF")).toBe("150")
    expect(formatPrixUnitaire(142.5, "XPF")).toBe("142,5")
  })

  it("rappelle le PU TTC d'une vente saisie TTC, et seulement d'elle", () => {
    expect(prixUnitaireTTCSaisi({ prixUnitaire: PU_HT_EXACT, tauxTVA: 5.5 })).toBe(1.2)
    expect(mentionPrixUnitaireTTC({ prixUnitaire: PU_HT_EXACT, tauxTVA: 5.5 })).toBe("soit 1,20 € TTC")
    // PU saisi HT (exact en centimes, ou à 4 décimales qui ne retombent pas sur un TTC rond).
    expect(mentionPrixUnitaireTTC({ prixUnitaire: 10, tauxTVA: 5.5 })).toBeNull()
    expect(mentionPrixUnitaireTTC({ prixUnitaire: 1.1374, tauxTVA: 5.5 })).toBeNull()
    // Sans taxe, le PU est déjà le prix payé.
    expect(mentionPrixUnitaireTTC({ prixUnitaire: PU_HT_EXACT, tauxTVA: 0 })).toBeNull()
  })

  it("imprime la quantité à quatre décimales : 0,3617 stère à 100 € font bien 36,17 € (D413)", async () => {
    const ev = await dessiner(
      facture({
        totalHT: 36.17, totalTVA: 0, totalTTC: 36.17,
        totauxParTauxTva: { "0": { ht: 36.17, tva: 0, ttc: 36.17 } },
        lignes: [
          {
            id: 1, factureId: 1, ordre: 0, description: "Branchage", quantite: 0.3617, unite: "stère",
            prixUnitaire: 100, tauxTVA: 0, montantHT: 36.17, montantTVA: 0, montantTTC: 36.17, statutBio: null,
          },
        ],
      }),
    )
    const t = textes(ev)
    expect(t).toContain("0,3617 stère")
    expect(t).not.toContain("0,362 stère")
  })

  it("le PDF de la vente de 40 tiges imprime 1,1374, le PU TTC saisi, et des totaux inchangés", async () => {
    const ev = await dessiner(
      facture({
        numero: "F-2026-0012",
        totalHT: TOTAL_HT,
        totalTVA: 48 - TOTAL_HT,
        totalTTC: 48,
        totauxParTauxTva: { "5.5": { ht: 45.5, tva: 2.5, ttc: 48 } },
        lignes: [
          {
            id: 1, factureId: 1, ordre: 0, description: "Dahlia", quantite: 40, unite: "tige",
            prixUnitaire: PU_HT_EXACT, tauxTVA: 5.5,
            montantHT: TOTAL_HT, montantTVA: 48 - TOTAL_HT, montantTTC: 48, statutBio: null,
          },
        ],
      }),
    )
    const t = textes(ev)
    expect(t).toContain("40 tiges")
    expect(t).toContain("1,1374")
    expect(t).not.toContain("1,14")
    expect(t).toContain("soit 1,20 € TTC")
    // Total de ligne et totaux légaux : calculés sur la valeur exacte, pas sur le PU affiché.
    expect(t).toContain("45,50")
    expect(t).toContain("45,50 €")
    expect(t).toContain("2,50 €")
    expect(t).toContain("48,00 €")
    // Le PU HT affiché reste un arrondi : la référence exacte est le côté TTC,
    // quantité × PU TTC = total TTC (40 × 1,20 = 48,00).
    expect(Math.round(40 * 1.2 * 100) / 100).toBe(48)
    expect(pagesAjoutees(ev)).toBe(0)
  })

  it("une ligne à prix rond reste à 2 décimales, sans mention TTC", async () => {
    const t = textes(await dessiner(facture()))
    expect(t).toContain("10,00")
    expect(t).toContain("50,00")
    expect(t.some((x) => x.startsWith("soit "))).toBe(false)
  })
})

describe("PDF de facture : caractères imprimables en police standard (revue du 2026-11-04)", () => {
  it("un montant de 1 234,56 € s'imprime sans espace fine (U+202F, rendue « / » par pdfkit)", async () => {
    const ev = await dessiner(
      facture({
        totalHT: 1170.2, totalTVA: 64.36, totalTTC: 1234.56,
        totauxParTauxTva: { "5.5": { ht: 1170.2, tva: 64.36, ttc: 1234.56 } },
        lignes: [{ id: 1, factureId: 1, ordre: 0, description: "Légumes", quantite: 117.02, unite: "kg", prixUnitaire: 10, tauxTVA: 5.5, montantHT: 1170.2, montantTVA: 64.36, montantTTC: 1234.56, statutBio: null }],
      }),
    )
    const tout = textes(ev).join("\n")
    expect(tout).toContain("1 234,56")
    expect(tout).not.toMatch(/[  ]/)
  })

  it("un prix unitaire et son rappel TTC de plus de mille s'impriment sans espace fine", async () => {
    const tout = textes(await dessiner(facture({
      lignes: [{ id: 1, factureId: 1, ordre: 0, description: "Broyeur", quantite: 1, unite: "forfait", prixUnitaire: 1300 / 1.055, tauxTVA: 5.5, montantHT: 1232.23, montantTVA: 67.77, montantTTC: 1300, statutBio: null }],
    }))).join("\n")
    expect(tout).toContain("1\u00a0232,2275")
    expect(tout).toContain("soit 1\u00a0300,00 € TTC")
    expect(tout).not.toMatch(/[\u202f\u2009]/)
  })

  it("« Payée » et « annulée » s'impriment sans coche ni croix hors police", async () => {
    const payee = textes(await dessiner(facture({ statut: "payee", datePaiement: new Date("2026-10-20T10:00:00Z") }))).join("\n")
    const annulee = textes(await dessiner(facture({ statut: "annulee" }))).join("\n")
    expect(payee).toContain("Payée le")
    expect(annulee).toContain("FACTURE ANNULÉE")
    expect(payee + annulee).not.toMatch(/[✓✗]/)
  })

  // Fiche du 2027-01-01 : 7,25 € de virement puis 16,75 € d'espèces s'imprimaient « Espèces » pour les 24 €.
  it("plusieurs moyens de paiement : chacun avec son montant, un seul : comme avant", async () => {
    const payee = facture({ statut: "payee", datePaiement: new Date("2027-01-01T10:00:00Z"), modePaiement: "especes" })
    const le = new Date("2027-01-01T00:00:00Z")
    const verse = (montant: number, modeReglement: string) => ({ date: le, montantCentimes: BigInt(Math.round(montant * 100)), modeReglement })
    const mention = async (...versements: ReturnType<typeof verse>[]) => textes(await dessiner(payee, paiementParMode(le, versements))).filter((t) => t.startsWith("Payée"))
    expect(await mention(verse(7.25, "Virement"), verse(16.75, "Espèces"))).toEqual(["Payée le 01/01/2027 — Paiement mixte : Virement 7,25 €, Espèces 16,75 €"])
    expect(await mention(verse(10, "CB"), verse(14, "CB"))).toEqual(["Payée le 01/01/2027 — Carte bancaire"])
    expect(await mention(verse(10, "Chèque"), verse(16, "Espèces"), verse(-2, "Espèces"))).toEqual(["Payée le 01/01/2027 — Paiement mixte : Chèque 10,00 €, Espèces 16,00 € (dont 2,00 € remboursés)"])
    // Le reste soldé par un avoir : les sommes dites font bien le total de la facture.
    expect(textes(await dessiner(payee, paiementParMode(le, [verse(7.25, "Virement"), verse(10, "Espèces")], 675))).filter((t) => t.startsWith("Payée")))
      .toEqual(["Payée le 01/01/2027 — Paiement mixte : Virement 7,25 €, Espèces 10,00 €, avoir déduit 6,75 €"])
    // Sans journal, le mode que porte la facture ; rien à dire quand l'appelant le dit.
    expect(await mention()).toEqual(["Payée le 01/01/2027 — Espèces"])
    expect(textes(await dessiner(payee)).filter((t) => t.startsWith("Payée"))).toEqual(["Payée le 01/01/2027 — Espèces"])
    expect(textes(await dessiner(payee, null)).join("\n")).not.toContain("Payée")
  })

  it("la mention des cinq moyens de paiement tient sur la page et ne recouvre pas la suite", async () => {
    const le = new Date("2027-01-01T00:00:00Z")
    const ev = await dessiner(facture({ statut: "payee", datePaiement: le }), paiementParMode(le, ["Virement", "Espèces", "Chèque", "CB", "Prélèvement"].map((modeReglement) => ({ date: le, montantCentimes: 123456, modeReglement }))))
    const i = ev.findIndex((e) => "texte" in e && e.texte.startsWith("Payée"))
    const [mention, suite] = ev.slice(i, i + 2) as { y: number }[]
    expect(pagesAjoutees(ev)).toBe(0)
    expect(suite.y - mention.y).toBeGreaterThan(24)
  })
})

/**
 * BX03 — revues QA59/ADV60 du 16/11 : le PDF d'une facture antérieure (acheteur
 * non figé) n'imprime que l'adresse portée par la facture, comme avant le lot ;
 * une adresse ajoutée ensuite sur la fiche n'apparaît pas à la réédition.
 */
describe("PDF de facture : bloc « Facturé à »", () => {
  const fiche = { nom: "Camille Fictive", type: "particulier", email: "camille@example.invalid", adresse: "99 rue fictive ajoutée après émission",
    codePostal: "64000", ville: "Pau", pays: "France", siret: null, siren: null, tvaIntra: null }

  it("facture non figée sans adresse : l'adresse de la fiche complétée ensuite n'est pas imprimée", async () => {
    const tout = textes(await dessiner(facture({ clientAdresse: null, acheteurFigeLe: null, clientId: 7, client: fiche }))).join("\n")
    expect(tout).not.toContain("99 rue fictive")
    // Une fiche courante ne complète pas une identité historique.
    expect(tout).not.toContain("camille@example.invalid")
  })

  it("facture non figée avec adresse : celle de la facture, pas celle de la fiche", async () => {
    const tout = textes(await dessiner(facture({ clientAdresse: "3 chemin fictif, 64000, Pau", acheteurFigeLe: null, clientId: 7, client: fiche }))).join("\n")
    expect(tout).toContain("3 chemin fictif, 64000, Pau")
    expect(tout).not.toContain("99 rue fictive")
  })

  it("facture figée : seules ses colonnes, la fiche n'est pas relue", async () => {
    const tout = textes(await dessiner(facture({ clientAdresse: null, clientEmail: null, acheteurFigeLe: new Date("2026-11-16T10:00:00Z"), clientId: 7, client: fiche }))).join("\n")
    expect(tout).not.toContain("99 rue fictive")
    expect(tout).not.toContain("camille@example.invalid")
  })
})

describe("PDF de facture : quantités et taux écrits en français", () => {
  const ligne = (id: number, quantite: number, unite: string | null, tauxTVA = 5.5) => ({
    id, factureId: 1, ordre: id, description: `Produit ${id}`, quantite, unite, prixUnitaire: 1, tauxTVA,
    montantHT: quantite, montantTVA: 0, montantTTC: quantite, statutBio: null,
  })

  it("accorde l'unité à la quantité et écrit les taux avec une virgule", async () => {
    const t = textes(await dessiner(facture({ lignes: [
      ligne(1, 40, "tige"), ligne(2, 1, "botte"), ligne(3, 12.5, "kg"), ligne(4, 3, "bocal"),
      ligne(5, 2, "pièces"), ligne(6, 5, "L"), ligne(7, 4, "caissette"), ligne(8, 6, null, 20),
    ] })))
    expect(t).toEqual(expect.arrayContaining([
      "40 tiges", "1 botte", "12,5 kg", "3 bocaux", "2 pièces", "5 L", "4 caissette", "6", "5,5 %", "20 %",
    ]))
    expect(t.filter((x) => /5\.5/.test(x))).toEqual([])
  })

  it("laisse la place d'une quantité écrite sur deux lignes", async () => {
    const ev = await dessiner(facture({ lignes: [ligne(1, 120, "barquette"), ligne(2, 3, "kg")] }))
    const y = (texte: string) => ev.flatMap((e) => ("texte" in e && e.texte === texte ? [e.y] : []))[0]
    expect(y("Produit 2") - y("Produit 1")).toBeGreaterThan(22)
  })
})
