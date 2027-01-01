import PDFDocument from "pdfkit"

import type { EmetteurSnapshot } from "@/lib/facture-utils"
import { deviseEditionFacture, noteLibreDeFacture, type FacturePourExport } from "@/lib/facture-structuree"
import { attacherFacturX, creerDocumentPdfA3, terminerPdf, type ProfilFacturX } from "@/lib/facturx/pdfa"
import { LABELS_CATEGORIE_OPERATION, MENTION_OPTION_DEBITS, mentionsCodifiees, type CategorieOperation } from "@/lib/facture-regles"
import { formatPrixUnitaire, mentionPrixUnitaireTTC } from "@/lib/comptabilite/prix-unitaire"
import { uniteAccordee } from "@/lib/comptabilite/unites-facture"
import type { EncaissementFacture, PaiementFacture } from "@/lib/comptabilite/encaissement-facture"
import { sansEspaceFine, symboleDevise } from "@/lib/format-utils"
import { modePaiementDepuisReglement } from "@/lib/validations/reglement"
import { formatSiren, formatSiret } from "@/lib/siret"
import { acheteurDeFacture } from "@/lib/comptabilite/rattachement-client"
import { labelMentionAB, ligneJugeeBio, mentionABFacture } from "@/lib/statut-bio"
import { getTerritoire, identifiantLegalAffichage } from "@/lib/territoires"

/**
 * Dessin PDF d'une facture / avoir / acompte (PROMPT 14C), sorti de la route
 * `GET /api/comptabilite/factures/[id]/pdf` le 2026-10-12 pour servir aussi le
 * Factur-X (même dessin dans un PDF/A-3, polices incorporées).
 *
 * Mentions légales émises (art. 242 nonies A CGI, art. L441-10 C. com.) :
 *  - SIRET & raison sociale émetteur
 *  - Adresse et coordonnées contact
 *  - N° TVA intracom le cas échéant
 *  - Régime de TVA (293 B si franchise)
 *  - Numéro de facture, date d'émission, date d'échéance
 *  - Total HT, ventilation TVA par taux, total TTC
 *  - Pénalités de retard, indemnité forfaitaire 40 €, escompte
 *  - IBAN/BIC si disponibles
 *  - Mention AB si lignes certifiées
 */
export const TYPE_LABELS: Record<string, string> = {
  facture: "FACTURE",
  avoir: "AVOIR",
  acompte: "ACOMPTE",
}

/**
 * Bloc « Conditions et notes » du pied (ticket cmvflhyyu, 2026-10-19) : le
 * texte saisi dans « Notes / Conditions » du formulaire (champ `notes`) n'était
 * imprimé nulle part ; seul `conditionsPaiement`, qu'aucun formulaire ne
 * remplit, l'était. Un avoir y porte son motif. Retours à la ligne conservés.
 */
export function blocNotesFacture(facture: Pick<FacturePourExport, "type" | "notes" | "objet">): { titre: string; texte: string } | null {
  // Même texte que la note libre du Factur-X et de l'UBL (BT-22).
  const texte = noteLibreDeFacture(facture)
  if (!texte) return null
  return { titre: facture.type === "avoir" ? "Motif de l'avoir" : "Conditions et notes", texte }
}

/**
 * Lignes du bloc « FACTURÉ À » sous le nom : adresse, courriel, SIRET (ou
 * SIREN), TVA intracommunautaire. Acheteur figé à l'émission (BX03) : une
 * fiche client modifiée ensuite ne change plus le PDF d'une facture émise.
 * Sans instantané complet, seuls les champs historiques présents sont imprimés.
 */
export function blocAcheteurPdf(facture: FacturePourExport): { nom: string; lignes: string[] } {
  const acheteur = acheteurDeFacture(facture)
  const lignes: string[] = []
  if (acheteur.adresse) lignes.push(acheteur.adresse)
  if (acheteur.email) lignes.push(acheteur.email)
  if (acheteur.siret) lignes.push(`SIRET : ${formatSiret(acheteur.siret)}`)
  else if (acheteur.siren) lignes.push(`SIREN : ${formatSiren(acheteur.siren)}`)
  if (acheteur.tvaIntra) lignes.push(`TVA intra : ${acheteur.tvaIntra}`)
  return { nom: acheteur.nom || "—", lignes }
}

export function dessinerFacture(doc: PDFKit.PDFDocument, facture: FacturePourExport, emetteur: EmetteurSnapshot | null, encaissement: EncaissementFacture | null = null, paiement?: PaiementFacture | null): void {
  const typeLabel = TYPE_LABELS[facture.type] || facture.type.toUpperCase()
  const avoir = facture.type === "avoir"
  // Bas utile de la page : un texte posé plus bas ferait ouvrir une page à
  // pdfkit (cf. le pied « Document généré le… » plus bas).
  const basUtile = () => doc.page.height - doc.page.margins.bottom

  // La monnaie de la pièce émise reste indépendante du complément d'identité légale.
  const devise = deviseEditionFacture(facture, emetteur)
  const sym = symboleDevise(devise as "EUR" | "XPF")
  const identEmetteur = emetteur ? identifiantLegalAffichage(emetteur) : null
  const libelleTaxe = getTerritoire(emetteur?.territoire).libelleTaxe || "TVA"

  // ============================================================
  // EN-TÊTE : émetteur (gauche) + bloc facture (droite)
  // ============================================================
  doc.fillColor("#1e293b").font("Helvetica-Bold").fontSize(16)
  doc.text(emetteur?.raisonSociale || "—", 50, 50, { width: 280 })

  // Une raison sociale longue passe sur deux lignes : la suite de l'en-tête
  // part de la fin réelle du texte, pas d'une ordonnée fixe (la forme
  // juridique s'imprimait sur la seconde ligne).
  const basRaisonSociale = doc.y
  doc.font("Helvetica").fontSize(9).fillColor("#475569")
  let y = Math.max(72, basRaisonSociale + 2)
  if (emetteur) {
    const formeLabel = emetteur.formeJuridique === "EI" ? "EI" : emetteur.formeJuridique
    doc.text(`${formeLabel}${emetteur.capitalSocial ? ` au capital de ${formatMontant(emetteur.capitalSocial, devise)} ${sym}` : ""}`, 50, y, { width: 280 })
    y += 12
    doc.text(emetteur.adresseSiege, 50, y, { width: 280 })
    y += 12
    doc.text(`${emetteur.codePostal} ${emetteur.ville}, ${emetteur.pays}`, 50, y, { width: 280 })
    y += 12
    if (identEmetteur) {
      doc.text(`${identEmetteur.label} : ${identEmetteur.valeur}`, 50, y, { width: 280 })
      y += 12
    }
    if (emetteur.numeroTvaIntracom) {
      doc.text(`TVA intra : ${emetteur.numeroTvaIntracom}`, 50, y, { width: 280 })
      y += 12
    }
    if (emetteur.emailContact) {
      doc.text(emetteur.emailContact, 50, y, { width: 280 })
      y += 12
    }
    if (emetteur.telContact) {
      doc.text(emetteur.telContact, 50, y, { width: 280 })
      y += 12
    }
  } else {
    doc.fillColor("#dc2626").text("Identité légale non configurée — /parametres/exploitation", 50, y, { width: 280 })
    y += 24
  }

  // Bloc facture (droite)
  doc
    .fontSize(24)
    .fillColor("#0d9488")
    .font("Helvetica-Bold")
    .text(typeLabel, 350, 50, { width: 200, align: "right" })
  doc.fontSize(10).fillColor("#1e293b").font("Helvetica-Bold")
  doc.text(`N° ${facture.numero}`, 350, 82, { width: 200, align: "right" })
  doc.font("Helvetica").fillColor("#475569").fontSize(9)
  doc.text(`${avoir ? "Émis" : "Émise"} le ${formatDate(facture.date)}`, 350, 100, { width: 200, align: "right" })
  if (facture.dateEcheance) {
    doc.text(`Échéance ${formatDate(facture.dateEcheance)}`, 350, 113, { width: 200, align: "right" })
  }

  // Trait de séparation
  const headerEndY = Math.max(y, 145)
  doc
    .moveTo(50, headerEndY + 8)
    .lineTo(545, headerEndY + 8)
    .strokeColor("#e2e8f0")
    .lineWidth(1)
    .stroke()

  // ============================================================
  // DESTINATAIRE
  // ============================================================
  y = headerEndY + 22
  doc.font("Helvetica-Bold").fontSize(10).fillColor("#64748b").text(avoir ? "BÉNÉFICIAIRE" : "FACTURÉ À", 50, y)
  y += 14
  const acheteur = blocAcheteurPdf(facture)
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#1e293b")
  doc.text(acheteur.nom, 50, y, { width: 250 })
  y += 14
  doc.font("Helvetica").fontSize(9).fillColor("#475569")
  for (const ligne of acheteur.lignes) {
    doc.text(ligne, 50, y, { width: 250 })
    y += 12
  }
  // Adresse de livraison si différente de celle du client (mention obligatoire, BG-15).
  if (facture.adresseLivraison) {
    y += 4
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#64748b").text("LIVRÉ À", 50, y)
    y += 12
    doc.font("Helvetica").fontSize(9).fillColor("#475569")
    doc.text(facture.adresseLivraison, 50, y, { width: 250 })
    y += 12
    const localite = [facture.codePostalLivraison, facture.villeLivraison, facture.paysLivraison].filter(Boolean).join(" ")
    if (localite) {
      doc.text(localite, 50, y, { width: 250 })
      y += 12
    }
  }

  if (facture.objet) {
    doc.font("Helvetica-Bold").fontSize(10).fillColor("#64748b").text("OBJET", 320, headerEndY + 22)
    doc.font("Helvetica").fontSize(10).fillColor("#1e293b").text(facture.objet, 320, headerEndY + 36, { width: 225 })
  }

  // ============================================================
  // TABLEAU LIGNES
  // ============================================================
  const tableTop = Math.max(y + 12, 270)
  // La dernière colonne finit à 540, dans le cadre (545) : à 550, « Total TTC » perdait sa dernière lettre.
  const cols = {
    desc: 50,
    qte: 284,
    pu: 332,
    tva: 390,
    ht: 432,
    ttc: 490,
  }

  doc.rect(50, tableTop, 495, 22).fillColor("#0d9488").fill()
  doc.fillColor("#ffffff").fontSize(9).font("Helvetica-Bold")
  doc.text("Désignation", cols.desc + 6, tableTop + 7)
  doc.text("Qté", cols.qte, tableTop + 7, { width: 45, align: "right" })
  doc.text("PU HT", cols.pu, tableTop + 7, { width: 55, align: "right" })
  doc.text("TVA", cols.tva, tableTop + 7, { width: 40, align: "right" })
  doc.text("Total HT", cols.ht, tableTop + 7, { width: 55, align: "right" })
  doc.text("Total TTC", cols.ttc, tableTop + 7, { width: 50, align: "right" })

  let ly = tableTop + 26
  doc.font("Helvetica").fontSize(9)

  for (const ligne of facture.lignes) {
    const desc = ligne.description + (ligne.statutBio ? `\n  ${ligne.statutBio}` : "")
    const descHeight = doc.heightOfString(desc, { width: 230 })
    // Ticket cmvnuxvax — vente saisie TTC : le PU HT exact (1,20 / 1,055)
    // est suivi du PU TTC saisi, sur une seconde ligne de la colonne.
    const mentionTtc = sansEspaceFine(mentionPrixUnitaireTTC(ligne, devise) ?? "")
    const quantite = `${formatNumber(ligne.quantite)} ${uniteAccordee(ligne.unite, ligne.quantite)}`.trim()
    // « 120 barquettes » passe sur deux lignes dans sa colonne.
    const rowH = Math.max(mentionTtc ? 22 : 18, descHeight + 4, doc.heightOfString(quantite, { width: 45 }) + 4)

    if (ly + rowH > 720) {
      doc.addPage()
      ly = 50
    }

    doc.fillColor("#1e293b").text(desc, cols.desc + 6, ly, { width: 230 })
    doc.fillColor("#475569")
    doc.text(
      quantite,
      cols.qte,
      ly,
      { width: 45, align: "right" }
    )
    // Ticket cmvnuxvax — PU HT jusqu'à 4 décimales (« 1,1374 » et non
    // « 1,14 ») : toujours un arrondi, la référence exacte d'une vente saisie
    // TTC est la mention TTC (quantité × PU TTC = total TTC). Les totaux
    // restent ceux stockés, calculés sur la valeur exacte.
    doc.text(sansEspaceFine(formatPrixUnitaire(ligne.prixUnitaire, devise)), cols.pu, ly, { width: 55, align: "right" })
    doc.text(`${formatNumber(ligne.tauxTVA)} %`, cols.tva, ly, { width: 40, align: "right" })
    doc.fillColor("#1e293b")
    doc.text(formatMontant(ligne.montantHT, devise), cols.ht, ly, { width: 55, align: "right" })
    doc.text(formatMontant(ligne.montantTTC, devise), cols.ttc, ly, { width: 50, align: "right" })
    if (mentionTtc) {
      doc.fillColor("#64748b").fontSize(7)
      doc.text(mentionTtc, cols.pu - 15, ly + 11, { width: 70, align: "right" })
      doc.fontSize(9)
    }

    ly += rowH + 4
    doc.moveTo(50, ly - 2).lineTo(545, ly - 2).strokeColor("#f1f5f9").lineWidth(0.5).stroke()
  }

  // ============================================================
  // VENTILATION TVA PAR TAUX
  // ============================================================
  // Facture réglée en partie : ces lignes s'ajoutent sous le total.
  const reglements = encaissement ? lignesEncaissement(encaissement) : []
  if (ly > 600 - reglements.length * 16) {
    doc.addPage()
    ly = 50
  }
  ly += 12
  const totaux = (facture.totauxParTauxTva || {}) as Record<string, { ht: number; tva: number; ttc: number }>

  // Bloc gauche : récap TVA par taux
  if (Object.keys(totaux).length > 0) {
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#475569").text(`Récapitulatif ${libelleTaxe}`, 50, ly)
    doc.font("Helvetica").fontSize(9).fillColor("#475569")
    doc.text("Taux", 50, ly + 14, { width: 50, align: "left" })
    doc.text("Base HT", 100, ly + 14, { width: 70, align: "right" })
    doc.text(libelleTaxe, 170, ly + 14, { width: 70, align: "right" })
    let yt = ly + 26
    const sortedTaux = Object.keys(totaux).sort((a, b) => Number(a) - Number(b))
    for (const k of sortedTaux) {
      const t = totaux[k]
      doc.text(`${formatNumber(Number(k))} %`, 50, yt, { width: 50, align: "left" })
      doc.text(formatMontant(t.ht, devise), 100, yt, { width: 70, align: "right" })
      doc.text(formatMontant(t.tva, devise), 170, yt, { width: 70, align: "right" })
      yt += 12
    }
  }

  // Bloc droite : totaux
  doc.font("Helvetica").fontSize(10).fillColor("#475569")
  doc.text("Total HT", 350, ly, { width: 100, align: "right" })
  doc.fillColor("#1e293b").text(`${formatMontant(facture.totalHT, devise)} ${sym}`, 460, ly, { width: 85, align: "right" })

  ly += 16
  doc.fillColor("#475569").text(libelleTaxe, 350, ly, { width: 100, align: "right" })
  doc.fillColor("#1e293b").text(`${formatMontant(facture.totalTVA, devise)} ${sym}`, 460, ly, { width: 85, align: "right" })

  if (encaissement) {
    ly += 16
    doc.fillColor("#475569").text("Total TTC", 350, ly, { width: 100, align: "right" })
    doc.fillColor("#1e293b").text(`${formatMontant(facture.totalTTC, devise)} ${sym}`, 460, ly, { width: 85, align: "right" })
    for (const { libelle, centimes } of reglements) {
      ly += 16
      doc.fillColor("#475569").text(libelle, 250, ly, { width: 200, align: "right" })
      doc.fillColor("#1e293b").text(`- ${formatMontant(centimes / 100, devise)} ${sym}`, 460, ly, { width: 85, align: "right" })
    }
  }

  // Un avoir est imprimé en montants positifs, comme la facture d’origine.
  // Son total ne doit jamais être présenté comme une demande de paiement.
  const libelleTotal = avoir ? "Total avoir TTC" : encaissement ? "Reste à payer" : "Net à payer TTC"
  ly += 18
  doc.rect(350, ly - 4, 195, 26).fillColor("#0d9488").fill()
  doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(11)
  doc.text(libelleTotal, 350, ly + 4, { width: 100, align: "right" })
  doc.text(`${formatMontant(encaissement ? encaissement.reste / 100 : facture.totalTTC, devise)} ${sym}`, 460, ly + 4, { width: 85, align: "right" })

  ly += 38
  doc.font("Helvetica").fontSize(9).fillColor("#475569")

  // Catégorie de l'opération et livraison (décret 2022-1299), échéance, conditions
  doc.text(`Catégorie de l'opération : ${LABELS_CATEGORIE_OPERATION[facture.categorieOperation as CategorieOperation] || LABELS_CATEGORIE_OPERATION.biens}`, 50, ly, { width: 495 })
  ly += 12
  if (facture.dateLivraison) {
    doc.text(`Livraison ou fin d'exécution le ${formatDate(facture.dateLivraison)}`, 50, ly, { width: 495 })
    ly += 12
  }
  if (facture.dateEcheance) {
    doc.text(`Date d'échéance : ${formatDate(facture.dateEcheance)}`, 50, ly, { width: 495 })
    ly += 12
  }
  if (facture.conditionsPaiement) {
    doc.text(`Conditions de paiement : ${facture.conditionsPaiement}`, 50, ly, { width: 495 })
    ly += 12
  }

  // Un bloc qui ne tient plus sur la page part en tête de la suivante : posé
  // sous la marge basse, pdfkit ouvrirait une page à chaque appel suivant.
  const reserver = (hauteur: number) => {
    if (ly + hauteur > basUtile()) {
      doc.addPage()
      ly = 50
    }
  }

  // Conditions et notes saisies (ticket cmvflhyyu), hauteur mesurée.
  const notes = blocNotesFacture(facture)
  if (notes) {
    doc.font("Helvetica").fontSize(9)
    ly += 4
    reserver(12 + doc.heightOfString(notes.texte, { width: 495 }))
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#475569").text(notes.titre, 50, ly, { width: 495 })
    ly += 12
    doc.font("Helvetica").fontSize(9).fillColor("#1e293b").text(notes.texte, 50, ly, { width: 495 })
    ly += doc.heightOfString(notes.texte, { width: 495 }) + 6
    doc.fillColor("#475569")
  }

  // Statut payée / annulée
  const acquittee = paiement !== undefined ? paiement
    : facture.statut === "payee" ? { date: facture.datePaiement, recus: [], rembourse: 0, avoirs: 0 } : null
  if (acquittee) {
    const mention = mentionPaiement(acquittee, facture.modePaiement, (centimes) => `${formatMontant(centimes / 100, devise)} ${sym}`)
    doc.fontSize(10).font("Helvetica-Bold")
    const hauteur = doc.heightOfString(mention, { width: 495 }) + 4
    reserver(hauteur)
    doc.fontSize(10).fillColor("#059669").font("Helvetica-Bold").text(mention, 50, ly, { width: 495 })
    ly += hauteur
  } else if (facture.statut === "annulee") {
    reserver(16)
    doc.fontSize(11).fillColor("#dc2626").font("Helvetica-Bold").text(avoir ? "AVOIR ANNULÉ" : "FACTURE ANNULÉE", 50, ly)
    ly += 16
  }

  // ============================================================
  // MENTION AB (PROMPT 12)
  // ============================================================
  // Lignes de marchandise seulement : des frais de port sans statut ne rendent pas mixte une facture AB.
  const mention = mentionABFacture(facture.lignes.filter(ligneJugeeBio).map((l) => l.statutBio))
  const mentionLabel = labelMentionAB(mention)
  if (mentionLabel) {
    reserver(30)
    const isBio = mention.mode === "ab"
    const couleur = isBio ? "#16a34a" : mention.mode === "conversion" ? "#65a30d" : "#475569"
    doc.fontSize(9).fillColor(couleur).font(isBio ? "Helvetica-Bold" : "Helvetica")
    doc.text(mentionLabel, 50, ly, { width: 495 })
    if (isBio && emetteur?.certifBioOrganisme) {
      ly += 12
      doc.font("Helvetica").fontSize(9).fillColor("#475569")
      doc.text(`Certifié par ${emetteur.certifBioOrganisme}`, 50, ly, { width: 495 })
    }
    ly += 18
  }

  // ============================================================
  // MENTIONS LÉGALES OBLIGATOIRES — pied de page
  // ============================================================
  const mentions = facture.mentionsSpecifiques || []
  const lignesMentions: string[] = []
  if (mentions.includes("293b")) lignesMentions.push("• TVA non applicable, art. 293 B du CGI.")
  if (mentions.includes("rfa")) lignesMentions.push("• TVA non applicable : exploitant agricole placé sous le régime du remboursement forfaitaire (art. 298 quater du CGI).")
  if (mentions.includes("exoneration")) lignesMentions.push("• TVA non applicable.")
  if (emetteur?.optionTvaDebits) lignesMentions.push(`• ${MENTION_OPTION_DEBITS}`)
  // Mentions codifiées (AAB escompte, PMD pénalités, PMT indemnité) : mêmes
  // textes que dans le XML Factur-X / UBL (src/lib/facture-regles.ts).
  const codifiees = mentionsCodifiees(emetteur, devise)
  const cles: Record<string, string> = { AAB: "escompte", PMD: "penalites", PMT: "indemnite-40" }
  for (const m of codifiees) {
    if (mentions.includes(cles[m.code])) lignesMentions.push(`• ${m.texte}`)
  }
  if (facture.mentionsLegales) lignesMentions.push(facture.mentionsLegales)
  const ibanLine = !avoir && emetteur?.rib
    ? [emetteur.banqueNom, `IBAN ${emetteur.rib}`, emetteur.bic ? `BIC ${emetteur.bic}` : null].filter(Boolean).join(" — ")
    : null

  // Hauteur du pied mesurée avant de le poser : une ligne qui passe à la ligne
  // ne chevauche plus la suivante, et un pied repoussé par un long bloc de
  // notes part sur une nouvelle page au lieu d'être coupé par pdfkit.
  doc.font("Helvetica").fontSize(8)
  const hauteurLigne = (t: string) => Math.max(10, doc.heightOfString(t, { width: 495 }))
  const hauteurPied =
    12 + lignesMentions.reduce((h, t) => h + hauteurLigne(t), 0) + (ibanLine ? 4 + 10 + hauteurLigne(ibanLine) + 2 : 0)
  // Un pied haut remonte au-dessus de 660 tant qu'il reste de la place sous le
  // contenu, plutôt que de partir seul sur une nouvelle page.
  let footerY = Math.max(ly, Math.min(660, basUtile() - hauteurPied))
  if (footerY + hauteurPied > basUtile()) {
    doc.addPage()
    footerY = 50
  }

  doc.font("Helvetica-Bold").fontSize(8).fillColor("#64748b").text("Mentions légales", 50, footerY, { width: 495 })
  let fy = footerY + 12
  doc.font("Helvetica").fontSize(8).fillColor("#64748b")
  for (const ligne of lignesMentions) {
    doc.text(ligne, 50, fy, { width: 495 })
    fy += hauteurLigne(ligne)
  }

  // Coordonnées bancaires
  if (ibanLine) {
    fy += 4
    doc.font("Helvetica-Bold").fontSize(8).fillColor("#475569").text("Règlement par virement", 50, fy, { width: 495 })
    fy += 10
    doc.font("Helvetica").fontSize(8).fillColor("#475569")
    doc.text(ibanLine, 50, fy, { width: 495 })
    fy += hauteurLigne(ibanLine) + 2
  }

  // Footer minimal. À 810 pt il est sous la marge basse (792 pt) : pdfkit
  // ouvrait une seconde page, vide, pour y poser cette seule ligne (toutes les
  // factures PDF avaient deux pages, constaté le 2026-10-12). La marge basse est
  // levée le temps d'écrire le pied, puis rétablie.
  const margeBasse = doc.page.margins.bottom
  doc.page.margins.bottom = 0
  doc
    .fontSize(7)
    .fillColor("#cbd5e1")
    .text(
      `Document généré le ${new Date().toLocaleDateString("fr-FR")} via Gleba — gleba.fr`,
      50,
      810,
      { width: 495, align: "center", lineBreak: false }
    )
  doc.page.margins.bottom = margeBasse
}

export interface OptionsPdfFacture {
  /** XML CII à incorporer : le PDF devient un PDF/A-3 Factur-X. */
  facturX?: { xml: string; profil: ProfilFacturX } | null
  /** Somme déjà reçue : à ce jour (`lireEncaissementFacture`), ou à l'émission pour un Factur-X, qui dit la même chose que son XML (`preparerExportFacture`). */
  encaissement?: EncaissementFacture | null
  /**
   * Paiement d'une facture soldée (`lirePaiementFacture`), ou à l'émission pour un Factur-X (`preparerExportFacture`).
   * `null` : rien à imprimer. Absent : celui que la facture porte.
   */
  paiement?: PaiementFacture | null
}

export function genererPdfFacture(facture: FacturePourExport, emetteur: EmetteurSnapshot | null, options: OptionsPdfFacture = {}): Promise<Buffer> {
  const titre = `${TYPE_LABELS[facture.type] || facture.type.toUpperCase()} ${facture.numero}`
  const doc = options.facturX
    ? creerDocumentPdfA3({ titre, auteur: emetteur?.raisonSociale, sujet: `${titre} — ${facture.clientNom}` })
    : new PDFDocument({ size: "A4", margin: 50 })
  return terminerPdf(doc, () => {
    dessinerFacture(doc, facture, emetteur, options.encaissement, options.paiement)
    if (options.facturX) attacherFacturX(doc, options.facturX.xml, options.facturX.profil)
  })
}

/** « Déjà réglé le 12/12/2026 (Virement) » si une somme a été reçue, puis les avoirs s'il y en a : le reste à payer se refait à la main. */
function lignesEncaissement({ regle, avoirs, versement, rembourse }: EncaissementFacture): { libelle: string; centimes: number }[] {
  const reglement = versement ? `Déjà réglé le ${formatDate(versement.date)} (${versement.modeReglement})`
    : rembourse ? "Déjà réglé, remboursement déduit" : "Déjà réglé en plusieurs fois"
  return [...(regle > 0 ? [{ libelle: reglement, centimes: regle }] : []), ...(avoirs > 0 ? [{ libelle: "Avoir déduit", centimes: avoirs }] : [])]
}

/**
 * « Payée le 01/01/2027 — Virement », ou le montant de chaque mode s'il y en a plusieurs : le dernier
 * passait pour le seul, et 7,25 € de virement se cherchaient en caisse (fiche du 2027-01-01).
 */
function mentionPaiement({ date, recus, rembourse, avoirs }: PaiementFacture, modeFacture: string | null, montant: (centimes: number) => string): string {
  const le = date ? `Payée le ${formatDate(date)}` : "Payée"
  const nom = (mode: string) => labelModePaiement(modePaiementDepuisReglement(mode) ?? mode)
  if (recus.length > 1) {
    const sommes = recus.map((r) => `${nom(r.mode)} ${montant(r.centimes)}`).join(", ")
    return `${le} — Paiement mixte : ${sommes}${rembourse > 0 ? ` (dont ${montant(rembourse)} remboursés)` : ""}${avoirs > 0 ? `, avoir déduit ${montant(avoirs)}` : ""}`
  }
  const mode = recus.length ? nom(recus[0].mode) : modeFacture && labelModePaiement(modeFacture)
  return mode ? `${le} — ${mode}` : le
}

function formatDate(d: Date | string): string {
  return new Date(d).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" })
}

function formatMontant(n: number, devise: string = "EUR"): string {
  const decimals = devise === "XPF" ? 0 : 2
  return sansEspaceFine(n.toLocaleString("fr-FR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }))
}

/**
 * Quantité d'une ligne : quatre décimales, comme la facture structurée
 * (`quantity()` de l'UBL). À trois, 0,3617 stère s'imprimait 0,362 et la ligne
 * ne se recalculait plus : 0,362 × 100 € ≠ 36,17 € (D413).
 */
function formatNumber(n: number): string {
  return sansEspaceFine(n.toLocaleString("fr-FR", { maximumFractionDigits: 4 }))
}

function labelModePaiement(m: string): string {
  const labels: Record<string, string> = {
    especes: "Espèces",
    cheque: "Chèque",
    cb: "Carte bancaire",
    virement: "Virement",
    prelevement: "Prélèvement",
  }
  return labels[m] || m
}
