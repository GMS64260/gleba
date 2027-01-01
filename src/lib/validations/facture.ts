/**
 * POSTREVIEW — Validation Zod facture (Sprint 3 review : bloquant validation manquante).
 */
import { z } from "zod"
import { quantitePrecise, REFUS_PRECISION_QUANTITE } from "@/lib/commercial/precision-quantite"
import { champsArticleStock } from "@/lib/commercial/stock-types"
import { caseInsensitiveEnum } from "./case-insensitive-enum"
import { dateReelle } from "./jour-reel"

const TAUX_TVA = [0, 2.1, 5.5, 10, 20] as const

/** Catégorie de l'opération (facturation électronique, cadre BT-23) : biens, services ou les deux. */
export const CATEGORIES_OPERATION = ["biens", "services", "mixte"] as const
export type CategorieOperation = (typeof CATEGORIES_OPERATION)[number]

const texteCourt = (max: number) => z.string().trim().max(max).nullable().optional()

/** Notes / conditions d'une facture : imprimées sur le PDF et portées en BT-22. Même règle à la création et au PATCH d'un brouillon. */
export const notesFactureSchema = z.string().max(5000, "Notes : 5 000 caractères au plus").nullable()

/** Mentions de la réforme modifiables après émission : elles ne touchent ni montants ni numéro. */
export const mentionsFactureSchema = z.object({
  categorieOperation: caseInsensitiveEnum(CATEGORIES_OPERATION).optional(),
  dateLivraison: dateReelle().nullable().optional(),
  adresseLivraison: texteCourt(500),
  codePostalLivraison: texteCourt(10),
  villeLivraison: texteCourt(100),
  paysLivraison: texteCourt(100),
})

const proche = (a: number, b: number) => Math.abs(a - b) <= 0.02
/** Une pièce en francs CFP s'arrondit au franc : 1,5 kg à 333 F font 500 F. */
const procheAuFranc = (a: number, b: number) => Number.isInteger(b) && Math.abs(a - b) <= 0.5

/** TVA d'une ligne au taux qu'elle porte, à deux centimes près (arrondis) ; aucune à taux nul. */
export const tvaAuTaux = (l: { montantHT: number; montantTVA: number; tauxTVA: number }) =>
  l.tauxTVA === 0 ? l.montantTVA === 0 : proche(l.montantHT * l.tauxTVA / 100, l.montantTVA)

const ligneSchema = (enFrancs: boolean) => z
  .object({
    ...champsArticleStock,
    description: z.string().min(1, "Description requise").max(500),
    quantite: z.coerce.number().positive("La quantité doit être strictement positive").refine(quantitePrecise, REFUS_PRECISION_QUANTITE).default(1),
    unite: z.string().max(20).optional().default("unité"),
    prixUnitaire: z.coerce.number().min(0),
    tauxTVA: z.coerce
      .number()
      .refine((v) => (TAUX_TVA as readonly number[]).includes(v), {
        message: "Taux TVA doit être 0, 2.1, 5.5, 10 ou 20 %",
      }),
    montantHT: z.coerce.number().min(0),
    montantTVA: z.coerce.number().min(0),
    montantTTC: z.coerce.number().min(0),
    statutBio: z.string().optional().nullable(),
  })
  .superRefine((l, ctx) => {
    if (!proche(l.quantite * l.prixUnitaire, l.montantHT) && !(enFrancs && procheAuFranc(l.quantite * l.prixUnitaire, l.montantHT))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Quantité × prix unitaire doit être égal au montant HT", path: ["montantHT"] })
    }
  })

/** `devise` : celle de l'exploitation, qui dit à quoi s'arrondissent les montants. */
export const schemaCreationFacture = (devise: string = "EUR") => z
  .object({
    // DEV1 T1 — Résilient à la casse.
    type: caseInsensitiveEnum(["facture", "avoir", "acompte"] as const).optional().default("facture"),
    cleCreationStock: z.string().uuid().optional(),
    clientId: z.coerce.number().int().positive().nullable().optional(),
    clientNom: z.string().max(200).optional(),
    clientAdresse: z.string().max(500).nullable().optional(),
    date: dateReelle().optional(),
    dateEcheance: dateReelle().nullable().optional(),
    objet: z.string().max(500).optional().default(""),
    totalHT: z.coerce.number().min(0),
    totalTVA: z.coerce.number().min(0),
    totalTTC: z.coerce.number().min(0),
    statut: caseInsensitiveEnum(["brouillon", "emise", "payee", "annulee"] as const).optional().default("emise"),
    modePaiement: z.string().max(50).nullable().optional(),
    factureOrigineId: z.coerce.number().int().positive().nullable().optional(),
    notes: notesFactureSchema.optional(),
    mentionsLegales: z.string().max(5000).nullable().optional(),
    // Facturation électronique, lot 1 : catégorie d'opération (défaut biens,
    // le cas général d'une ferme) et livraison (BT-72, BG-15).
    categorieOperation: caseInsensitiveEnum(CATEGORIES_OPERATION).optional().default("biens"),
    dateLivraison: dateReelle().nullable().optional(),
    adresseLivraison: texteCourt(500),
    codePostalLivraison: texteCourt(10),
    villeLivraison: texteCourt(100),
    paysLivraison: texteCourt(100),
    lignes: z.array(ligneSchema(devise === "XPF")).min(1, "Au moins une ligne requise"),
    // Facture émise d'un fromage au lait écarté, confirmée (422
    // FROMAGE_LAIT_ECARTE, revue du 2026-12-19).
    confirmerLaitEcarte: z.boolean().optional(),
    // Stock promis à des commandes de la boutique, sorti quand même (422
    // STOCK_PROMIS_BOUTIQUE, FB-YZENNB).
    confirmerStockPromis: z.boolean().optional(),
    // Lot mis de côté pour la commande d'un client, sorti quand même (422 STOCK_MIS_DE_COTE).
    confirmerMisDeCote: z.boolean().optional(),
  })
  .refine(
    (f) => {
      // Cohérence : somme des lignes ≈ totaux globaux (tolérance 0.05 €)
      const sumHT = f.lignes.reduce((s, l) => s + l.montantHT, 0)
      const sumTVA = f.lignes.reduce((s, l) => s + l.montantTVA, 0)
      const sumTTC = f.lignes.reduce((s, l) => s + l.montantTTC, 0)
      return Math.abs(sumHT - f.totalHT) <= 0.05 && Math.abs(sumTVA - f.totalTVA) <= 0.05 && Math.abs(sumTTC - f.totalTTC) <= 0.05
    },
    { message: "Totaux facture incohérents avec la somme des lignes", path: ["totalTTC"] }
  )
  .superRefine((f, ctx) => {
    // Les lignes d'un avoir se jugent face à sa facture (`controlerLignesAvoir`) :
    // celui qui la solde porte la TVA qui reste, au centime.
    if (f.type === "avoir") return
    f.lignes.forEach((l, i) => {
      if (!tvaAuTaux(l) && !(devise === "XPF" && procheAuFranc(l.montantHT * l.tauxTVA / 100, l.montantTVA))) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Le montant de TVA ne correspond pas au taux appliqué", path: ["lignes", i, "montantTVA"] })
      }
      if (!proche(l.montantHT + l.montantTVA, l.montantTTC)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Cohérence HT + TVA = TTC violée", path: ["lignes", i, "montantTTC"] })
      }
    })
  })

export const createFactureSchema = schemaCreationFacture()
