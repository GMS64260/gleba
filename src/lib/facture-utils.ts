/**
 * Utilitaire centralisé pour la création de factures.
 *
 * PROMPT 14B — Numérotation continue garantie par `SequenceFacture` :
 *   - une ligne par (user, exercice, type) verrouillée FOR UPDATE
 *   - incrément atomique dans la transaction d'écriture
 *   - aucun saut, aucun doublon, même sous concurrence
 *
 * Utilisé par : comptabilite/factures, elevage/ventes, elevage/abattages,
 * production-bois, recoltes-arbres.
 */

import type { Exploitation, Prisma, PrismaClient } from '@prisma/client'
import { serviceAutorise } from '@/lib/abonnement/serveur'
import { quantiteDePiece } from '@/lib/commercial/precision-quantite'
import { ErreurCommerciale } from '@/lib/commercial/regles'
import { acheteurPiece } from '@/lib/comptabilite/acheteur-piece'
import { prixUnitaireDuMontant } from '@/lib/comptabilite/arrondi'
import { factureSansTaxe, REGIMES_TVA_TOUS } from '@/lib/territoires'
import { mentionDeRegime } from '@/lib/comptabilite/fiscalite-emission'
import { classementsAGarder } from '@/lib/comptabilite/categorie-fec-lecture'
import { detacherVersementsAnnules, suiviReglementActif } from '@/lib/comptabilite/suivi-reglement-source'
import { chargerHistoriqueRegimeTva, regimeTvaAu } from '@/lib/comptabilite/regime-tva-historique'
import { cleFacture } from '@/lib/comptabilite/cle-reglement'
import { monnaieFacture } from '@/lib/comptabilite/devise-reglement'

type PrismaTx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]

export interface LigneFactureInput {
  articleStockType?: string | null
  articleStockId?: string | null
  description: string
  quantite: number
  unite: string
  prixUnitaire: number
  tauxTVA: number
  montantHT: number
  montantTVA: number
  montantTTC: number
  statutBio?: string | null
  /** Compte et atelier d'une vente facturée directement : gardés, ils survivent au retour en stock du lot (C08, revue du 2026-12-27). */
  categorieComptable?: string | null
  atelier?: string | null
}

export interface CreerFactureParams {
  /**
   * Jour de la vente ou de la livraison : la TVA suit le régime en vigueur ce
   * jour-là (CGI, art. 269 ; BOI-TVA-DECLA-40-10-20), pas celui du jour de la
   * facture. Pour les pièces dont Gleba calcule les montants depuis une vente
   * ou un bon ; une facture saisie à la main garde le régime du jour.
   */
  jourVente?: Date | null
  cleCreationStock?: string | null
  userId: string
  type: string // 'facture' | 'avoir' | 'acompte'
  clientId?: number | null
  clientNom?: string
  /**
   * Exonération du client figée par la vente d'origine (`clientExonereDeLaVente`).
   * Fournie, elle l'emporte sur la fiche du jour : facturer après coup une vente
   * ne change pas sa TVA. `null` ou absente : la fiche du client décide.
   */
  clientExonere?: boolean | null
  clientAdresse?: string | null
  date?: Date
  dateEcheance?: Date | null
  objet: string
  totalHT: number
  totalTVA: number
  totalTTC: number
  statut?: string
  modePaiement?: string | null
  datePaiement?: Date | null
  mentionsLegales?: string | null
  notes?: string | null
  factureOrigineId?: number | null
  /** Émise depuis une vente enregistrée : trace gardée si la vente disparaît (FEC). */
  neeDUneVente?: boolean
  conditionsPaiement?: string | null
  mentionsSpecifiques?: string[]
  // Facturation électronique, lot 1 (2026-10-13) : catégorie de l'opération
  // (défaut biens) et livraison si elle diffère de la facture.
  categorieOperation?: string | null
  dateLivraison?: Date | null
  adresseLivraison?: string | null
  codePostalLivraison?: string | null
  villeLivraison?: string | null
  paysLivraison?: string | null
  lignes: LigneFactureInput[]
}

/**
 * Calcule les totaux HT/TVA par taux à partir des lignes.
 * Retour : `{ "5.5": { ht, tva, ttc }, "20": { ht, tva, ttc }, ... }`
 */
export function totauxParTaux(lignes: LigneFactureInput[]): Record<string, { ht: number; tva: number; ttc: number }> {
  const out: Record<string, { ht: number; tva: number; ttc: number }> = {}
  for (const l of lignes) {
    const k = String(l.tauxTVA)
    if (!out[k]) out[k] = { ht: 0, tva: 0, ttc: 0 }
    out[k].ht += l.montantHT
    out[k].tva += l.montantTVA
    out[k].ttc += l.montantTTC
  }
  // Arrondi à 2 décimales
  for (const k of Object.keys(out)) {
    out[k].ht = Math.round(out[k].ht * 100) / 100
    out[k].tva = Math.round(out[k].tva * 100) / 100
    out[k].ttc = Math.round(out[k].ttc * 100) / 100
  }
  return out
}

/**
 * Snapshot d'identité émetteur figé à l'émission de la facture.
 * Toute modification ultérieure sur Exploitation ne touche pas les factures déjà émises.
 */
export interface EmetteurSnapshot {
  raisonSociale: string
  formeJuridique: string
  // Territoire fiscal — pilote identifiant légal, devise et libellé de taxe.
  territoire: string
  siret: string | null
  siren: string | null
  // Identifiant légal local hors SIRENE (RIDET, N° Tahiti…).
  identifiantLegal: string | null
  // Devise de la facture (EUR / XPF).
  devise: string
  numeroTvaIntracom: string | null
  regimeFiscal: string
  regimeTva: string
  // Option TVA d'après les débits (BT-8). Absent des snapshots antérieurs au 2026-10-13.
  optionTvaDebits?: boolean
  adresseSiege: string
  codePostal: string
  ville: string
  pays: string
  emailContact: string
  telContact: string | null
  capitalSocial: number | null
  rib: string | null
  bic: string | null
  banqueNom: string | null
  logoUrl: string | null
  certifBioOrganisme: string | null
  tauxPenalitesRetard: string | null
  indemniteRecouvrement: number
  tauxEscompte: string | null
}

async function snapshotEmetteur(tx: PrismaTx, userId: string): Promise<EmetteurSnapshot | null> {
  const e = await tx.exploitation.findUnique({ where: { userId } })
  if (!e) return null
  return snapshotDepuisExploitation(e)
}

/** Garde commune aux nouvelles émissions et à la préparation des devis/BL.
 * Ne pas l'appliquer aux exports historiques ni à l'identité d'origine d'un avoir.
 */
export async function snapshotEmetteurForEmission(tx: PrismaTx, userId: string): Promise<EmetteurSnapshot> {
  const emetteur = await snapshotEmetteur(tx, userId)
  if (!emetteur || !emetteur.raisonSociale?.trim() || !emetteur.adresseSiege?.trim() || !emetteur.ville?.trim()) {
    throw new ErreurCommerciale('Renseignez d’abord l’identité de votre exploitation dans Paramètres > Exploitation', 400)
  }
  // Vérifier la devise enregistrée, sans la déduire du territoire (dont le
  // helper historique possède un repli EUR réservé à d'autres usages).
  if (emetteur.devise !== 'EUR' && emetteur.devise !== 'XPF') {
    throw new ErreurCommerciale('Vérifiez la devise de votre exploitation dans Paramètres > Exploitation : choisissez EUR ou XPF avant d’émettre une facture.', 400)
  }
  return emetteur
}

/**
 * Instantané émetteur d'une pièce à créer ou à émettre, et sa fiscalité.
 *
 * Une facture fige l'identité courante de l'exploitation. Un avoir corrige une
 * facture déjà émise : il reprend l'instantané de sa facture d'origine (devise,
 * territoire, régime de TVA, identité), même si l'exploitation a changé de
 * devise depuis. Sinon un avoir de 100 XPF viendrait en déduction d'une
 * facture de 100 € (revues QA84 / ADV85 du 2026-11-13).
 *
 * `sansTaxe` dit si la pièce s'émet sans TVA (hors exonération du client).
 * Un avoir suit la fiscalité de la facture qu'il corrige : son régime figé, ou,
 * si l'instantané d'origine n'en porte pas de reconnu, la TVA effectivement
 * facturée (totaux et lignes). Un régime absent n'est jamais une exonération :
 * sinon l'avoir d'une facture à 5,5 % était réécrit à TVA 0 (revue ADV du
 * 2026-11-15), et jamais le régime courant de la ferme non plus.
 *
 * L'origine est lue dans le tenant, sous verrou de ligne : la transaction
 * appelante reste seule à la corriger jusqu'à son terme.
 */
export async function emetteurEtFiscalitePiece(
  tx: PrismaTx,
  userId: string,
  piece: { type: string; factureOrigineId?: number | null; jourVente?: Date | null },
  etape: 'brouillon' | 'emission' = 'emission',
): Promise<{ emetteur: EmetteurSnapshot | null; sansTaxe: boolean }> {
  if (piece.type !== 'avoir') {
    const emetteur = etape === 'brouillon'
      ? await snapshotEmetteur(tx, userId)
      : await emetteurAu(tx, userId, piece.jourVente)
    return { emetteur, sansTaxe: factureSansTaxe(emetteur?.regimeTva) }
  }
  if (!piece.factureOrigineId) throw new ErreurCommerciale('Un avoir doit référencer sa facture d’origine.', 400)
  const origines = await tx.$queryRaw<Array<{ numero: string; emetteur_snapshot: unknown; date: Date; taxee: boolean }>>`
    SELECT f.numero, f.emetteur_snapshot, f.date,
      (COALESCE(f.total_tva, 0) <> 0 OR EXISTS (
        SELECT 1 FROM lignes_factures l WHERE l.facture_id = f.id AND (l.taux_tva <> 0 OR l.montant_tva <> 0)
      )) AS taxee
    FROM factures f WHERE f.id = ${piece.factureOrigineId} AND f.user_id = ${userId} FOR UPDATE OF f`
  const origine = origines[0]
  if (!origine) throw new ErreurCommerciale('Facture d’origine introuvable : aucun avoir n’a été créé.', 404)
  const devise = monnaieFacture(origine.emetteur_snapshot, origine.date)
  if (devise !== 'EUR' && devise !== 'XPF') {
    throw new ErreurCommerciale(`Devise de la facture d’origine inconnue : la facture ${origine.numero} n’a pas de devise figée à son émission, aucun avoir n’a été créé. Faites vérifier cette facture avant de la corriger.`)
  }
  const emetteur = { ...(origine.emetteur_snapshot as EmetteurSnapshot), devise }
  const regime = (REGIMES_TVA_TOUS as readonly unknown[]).includes(emetteur.regimeTva) ? emetteur.regimeTva : null
  return { emetteur, sansTaxe: regime ? factureSansTaxe(regime) : !origine.taxee }
}

/** Émetteur d'une pièce émise aujourd'hui, au régime de TVA du jour de la vente. */
export async function emetteurAu(tx: PrismaTx, userId: string, jourVente: Date | null | undefined): Promise<EmetteurSnapshot> {
  const emetteur = await snapshotEmetteurForEmission(tx, userId)
  if (!jourVente) return emetteur
  const regimeTva = regimeTvaAu(await chargerHistoriqueRegimeTva(tx, userId), jourVente, emetteur.regimeTva)
  return regimeTva && regimeTva !== emetteur.regimeTva ? { ...emetteur, regimeTva: regimeTva as EmetteurSnapshot['regimeTva'] } : emetteur
}

/** Instantané émetteur seul (émission d'un brouillon) : voir `emetteurEtFiscalitePiece`. */
export async function snapshotEmetteurPiece(
  tx: PrismaTx,
  userId: string,
  piece: { type: string; factureOrigineId?: number | null },
): Promise<EmetteurSnapshot | null> {
  return (await emetteurEtFiscalitePiece(tx, userId, piece, 'emission')).emetteur
}

/** Une seule lecture de l'identité légale pour le snapshot à l'émission et pour les factures sans snapshot (exports). */
export function snapshotDepuisExploitation(e: Exploitation): EmetteurSnapshot {
  return {
    raisonSociale: e.raisonSociale,
    formeJuridique: e.formeJuridique,
    territoire: e.territoire,
    siret: e.siret,
    siren: e.siren,
    identifiantLegal: e.identifiantLegal,
    devise: e.devise,
    numeroTvaIntracom: e.numeroTvaIntracom,
    regimeFiscal: e.regimeFiscal,
    regimeTva: e.regimeTva,
    optionTvaDebits: e.optionTvaDebits,
    adresseSiege: e.adresseSiege,
    codePostal: e.codePostal,
    ville: e.ville,
    pays: e.pays,
    emailContact: e.emailContact,
    telContact: e.telContact,
    capitalSocial: e.capitalSocial ? Number(e.capitalSocial) : null,
    rib: e.rib,
    bic: e.bic,
    banqueNom: e.banqueNom,
    logoUrl: e.logoUrl,
    certifBioOrganisme: e.certifBioOrganisme,
    tauxPenalitesRetard: e.tauxPenalitesRetard,
    indemniteRecouvrement: Number(e.indemniteRecouvrement),
    tauxEscompte: e.tauxEscompte,
  }
}

/**
 * Construit la liste des mentions par défaut à partir du régime de l'exploitation
 * et du contenu des lignes (présence de lignes AB par exemple).
 */
function mentionsParDefaut(snapshot: EmetteurSnapshot | null, lignes: LigneFactureInput[]): string[] {
  const out: string[] = []
  // Mention 293 B si franchise ; mention d'exonération générique si non-assujetti
  // (territoires hors champ TVA : Guyane, Mayotte, COM…).
  // Table partagée avec le contrôle d'émission d'un brouillon (COM-01).
  const mentionRegime = mentionDeRegime(snapshot?.regimeTva)
  if (mentionRegime) out.push(mentionRegime)
  // Mentions générales obligatoires (pro)
  out.push('escompte', 'penalites', 'indemnite-40')
  // Mention AB si au moins une ligne en AB
  if (lignes.some((l) => l.statutBio === 'AB')) out.push('ab')
  return out
}

/**
 * Réserve atomiquement le prochain numéro pour (user, exercice, type)
 * en lockant la ligne `sequences_facture` correspondante (FOR UPDATE).
 *
 * Si la séquence n'existe pas encore (cas d'un nouvel exercice), elle est
 * initialisée juste après le plus grand numéro déjà utilisé — 1 s'il n'y en a
 * aucun. Le `INSERT ... ON CONFLICT` garantit qu'une transaction concurrente ne
 * créera pas de doublon : le second arrivant trouvera la ligne et la
 * verrouillera après la première transaction.
 */
async function reserverProchainNumero(
  tx: PrismaTx,
  userId: string,
  exercice: number,
  typeSeq: 'FACTURE' | 'AVOIR' | 'DEVIS'
): Promise<{ numero: string; prefixe: string }> {
  const prefixeDefaut =
    typeSeq === 'AVOIR' ? `AV-${exercice}-` : typeSeq === 'DEVIS' ? `D-${exercice}-` : `F-${exercice}-`

  // Insert idempotent si la séquence n'existe pas encore pour cet exercice.
  //
  // QA cmsqln4om — l'amorçage était codé en dur à 1, sans jamais regarder les
  // factures déjà présentes. Or les jeux de données semés (prisma/seed-demo.ts)
  // créent F-AAAA-0001 et suivantes sans écrire de ligne de séquence : la
  // première facture émise depuis l'écran réservait donc F-AAAA-0001, violait
  // l'index unique (user_id, numero), et le rollback de la transaction annulait
  // aussi cet INSERT — le compte restait bloqué à l'infini, chaque tentative
  // rejouant la même collision. On amorce sur le plus grand numéro déjà utilisé
  // pour ce couple (utilisateur, préfixe). Le filtre `~ '[0-9]+$'` écarte les
  // numéros temporaires de brouillon (BR-<timestamp>-<n>), et le LIKE sur le
  // préfixe garde les trois séquences (facture / avoir / devis) étanches.
  await tx.$executeRawUnsafe(
    `
    INSERT INTO sequences_facture (id, user_id, exercice, type, prochain_num, prefixe, format, created_at, updated_at)
    SELECT gen_random_uuid()::text, $1, $2, $3,
           COALESCE((SELECT MAX(SUBSTRING(f.numero FROM '([0-9]+)$')::int)
                     FROM factures f
                     WHERE f.user_id = $1
                       AND f.numero LIKE $4 || '%'
                       AND f.numero ~ '[0-9]+$'), 0) + 1,
           $4, '%04d', NOW(), NOW()
    ON CONFLICT (user_id, exercice, type) DO NOTHING
    `,
    userId,
    exercice,
    typeSeq,
    prefixeDefaut
  )

  // Lock + lecture du numéro courant
  const rows = await tx.$queryRawUnsafe<Array<{ prochain_num: number; prefixe: string; format: string }>>(
    `
    SELECT prochain_num, prefixe, format
    FROM sequences_facture
    WHERE user_id = $1 AND exercice = $2 AND type = $3
    FOR UPDATE
    `,
    userId,
    exercice,
    typeSeq
  )

  if (rows.length === 0) {
    throw new Error('Séquence de facturation introuvable après upsert')
  }

  const { prochain_num, prefixe, format } = rows[0]

  // 2026-09-02 — la séquence peut être EN RETARD sur les factures existantes,
  // pas seulement absente. L'amorçage ci-dessus ne regarde les numéros déjà
  // pris qu'à la CRÉATION de la ligne ; une ligne existante était lue telle
  // quelle. Or `prisma/reset-demo.ts` supprimait les factures sans purger la
  // séquence, et le seed recréait des numéros en dur : après chaque reset du
  // compte démo, la première émission violait l'index unique (user_id, numero),
  // le rollback annulait l'incrément, et chaque essai rejouait la même
  // collision — trois 500 d'affilée chez un prospect le 2026-08-12. Le même
  // scénario attend tout compte dont des factures arrivent par import. On lit
  // donc le plus grand numéro déjà utilisé SOUS le verrou, et on repart du
  // maximum des deux : la séquence se recale d'elle-même.
  const dejaPris = await tx.$queryRawUnsafe<Array<{ max_num: number | null }>>(
    `
    SELECT MAX(SUBSTRING(f.numero FROM '([0-9]+)$')::int) AS max_num
    FROM factures f
    WHERE f.user_id = $1
      AND f.numero LIKE $2 || '%'
      AND f.numero ~ '[0-9]+$'
    `,
    userId,
    prefixe
  )
  const num = Math.max(Number(prochain_num), Number(dejaPris[0]?.max_num ?? 0) + 1)

  // Padding selon format ('%04d' → '0042')
  const widthMatch = /^%0?(\d+)d$/.exec(format)
  const width = widthMatch ? parseInt(widthMatch[1], 10) : 4
  const numero = `${prefixe}${String(num).padStart(width, '0')}`

  // Le prochain numéro suit celui qu'on vient d'attribuer (et non l'ancien
  // compteur + 1, qui perpétuerait le retard).
  await tx.$executeRawUnsafe(
    `UPDATE sequences_facture SET prochain_num = $4, updated_at = NOW()
     WHERE user_id = $1 AND exercice = $2 AND type = $3`,
    userId,
    exercice,
    typeSeq,
    num + 1
  )

  return { numero, prefixe }
}

/** Map type métier ('facture'|'avoir'|'acompte') → type séquence. */
function typeSequence(typeFacture: string): 'FACTURE' | 'AVOIR' | 'DEVIS' {
  if (typeFacture === 'avoir') return 'AVOIR'
  if (typeFacture === 'devis') return 'DEVIS'
  return 'FACTURE' // facture, acompte
}

// POSTREVIEW — Re-exports nominaux utilisés par PATCH /api/comptabilite/factures
// pour la transition brouillon → émise. Les fonctions internes restent privées
// dans creerFacture ; ces alias publient l'API minimale nécessaire.
export const reserverProchainNumeroForEmission = reserverProchainNumero

/**
 * Audit compta 2026-06 — annulation symétrique source métier ↔ facture.
 * Appelé quand une source facturée (vente élevage, abattage, récolte, bois)
 * est annulée, dé-vendue ou supprimée. Règles :
 *   - facture déjà annulée → ok
 *   - facture non payée sans avoir émis → annulée ici même
 *   - facture payée ou déjà créditée → avoirs émis couvrant le total requis ;
 *     facture et avoirs conservés pour que leur revenu net reste nul.
 * Sans cette symétrie, la facture restait comptée dans KPI/TVA/FEC alors que
 * la vente n'existait plus (CA fantôme), ou la vente disparaissait du FEC.
 */
export async function montantAvoirsEmis(db: Pick<PrismaTx, 'facture'>, userId: string, factureId: number) {
  const avoirs = await db.facture.aggregate({
    where: { userId, type: 'avoir', factureOrigineId: factureId, statut: { in: ['emise', 'payee'] } },
    _sum: { totalTTC: true },
  })
  return avoirs._sum.totalTTC ?? 0
}

/** Parmi ces factures, celles dont la vente s'annule sans rien émettre de plus : annulées, ou couvertes en entier par leurs avoirs (même règle qu'`annulerFactureLiee`). */
export async function facturesCouvertes(db: Pick<PrismaTx, 'facture'>, userId: string, factureIds: ReadonlyArray<number | null | undefined>): Promise<Set<number>> {
  const ids = [...new Set(factureIds.filter((id) => id != null))]
  if (ids.length === 0) return new Set()
  const factures = await db.facture.findMany({
    where: { userId, id: { in: ids } },
    select: { id: true, statut: true, totalTTC: true, avoirsLies: { where: { userId, type: 'avoir', statut: { in: ['emise', 'payee'] } }, select: { totalTTC: true } } },
  })
  return new Set(factures.filter((f) => f.statut === 'annulee' || f.avoirsLies.reduce((somme, a) => somme + a.totalTTC, 0) >= f.totalTTC - 0.005).map((f) => f.id))
}

/** `prudent` : une application annule sa saisie sans voir l'écran. Une facture émise entre-temps n'est jamais annulée avec elle. */
export async function annulerFactureLiee(
  db: PrismaTx,
  userId: string,
  factureId: number,
  prudent = false,
): Promise<{ ok: true } | { ok: false; raison: string }> {
  await db.$queryRaw`SELECT id FROM factures WHERE id = ${factureId} AND user_id = ${userId} FOR UPDATE`
  const facture = await db.facture.findFirst({
    where: { id: factureId, userId },
    select: { id: true, numero: true, statut: true, totalTTC: true },
  })
  if (!facture || facture.statut === 'annulee') return { ok: true }

  const credite = await montantAvoirsEmis(db, userId, factureId)
  // Un dossier dont tous les versements sont annulés ne suit plus aucun paiement
  // (revue du 2026-10-29) : il n'impose pas d'avoir pour annuler la vente.
  const suivi = await suiviReglementActif(db, userId, cleFacture(facture.id))
  if (facture.statut === 'payee' || credite > 0 || Boolean(suivi)) {
    if (credite < facture.totalTTC - 0.005) {
      return {
        ok: false,
        raison: `La facture ${facture.numero} liée à cette vente est payée ou déjà corrigée par un avoir : émettez d'abord un ou plusieurs avoirs couvrant son montant total depuis Comptabilité > Factures. Un brouillon ou un avoir partiel ne permet pas d'annuler toute la vente.`,
      }
    }
    return { ok: true }
  }

  if (prudent) return { ok: false, raison: `Cette vente a été facturée depuis (${facture.numero}). Faites un avoir du montant total, dans Comptabilité > Factures, puis redemandez l’annulation.` }
  await db.facture.update({
    where: { id: facture.id },
    data: { statut: 'annulee' },
  })
  // Annulée, elle sort du journal : ses versements annulés une autre année n'y restent pas seuls. Notés sur la
  // vente, ils suivent son écriture, retirée ensuite par l'atelier.
  await detacherVersementsAnnules(db, userId, cleFacture(facture.id))
  return { ok: true }
}

/**
 * Vente qui quitte sa facture (remise en stock, suppression) : la ligne garde le
 * compte, l'atelier et le lot que cette vente lui donnait. Une facture émise
 * avant le 2026-12-27 ne les portait pas : son exercice, même clos, passait des
 * légumes aux « autres produits », et sa culture perdait son revenu (revue du
 * 2026-12-28).
 */
export async function garderClassementFacture(
  db: PrismaTx, userId: string, factureId: number,
  garde: { articleStockType: string; articleStockId: string; categorieComptable: string; atelier: string },
): Promise<void> {
  const lignes = await db.ligneFacture.findMany({
    where: { factureId, facture: { userId } },
    select: { id: true, articleStockType: true, categorieComptable: true, atelier: true }, take: 2,
  })
  // Une vente facturée directement n'a qu'une ligne. Ailleurs, rien ne dit laquelle est la sienne.
  if (lignes.length !== 1 || lignes[0].articleStockType) return
  const { id, categorieComptable, atelier } = lignes[0]
  await db.ligneFacture.update({ where: { id }, data: {
    articleStockType: garde.articleStockType, articleStockId: garde.articleStockId,
    categorieComptable: categorieComptable ?? garde.categorieComptable, atelier: atelier ?? garde.atelier,
  } })
}

/**
 * Crée une facture dans une transaction Prisma.
 * Gère la numérotation séquentielle avec lock FOR UPDATE (PROMPT 14B).
 */
export async function creerFacture(tx: PrismaTx, params: CreerFactureParams) {
  if (!await serviceAutorise(params.userId, 'facturation')) throw new ErreurCommerciale('La facturation n’est pas disponible pour ce compte. Aucune vente ni sortie de stock n’a été enregistrée.', 403)
  const date = params.date || new Date()
  // Audit compta 2026-06 : la numérotation est chronologique à l'ÉMISSION
  // (art. 242 nonies A) — l'exercice du numéro est celui du jour d'émission,
  // pas celui de la date métier (sinon facturer en juin 2026 une vente de
  // décembre 2025 rouvrait la séquence F-2025 après coup).
  const exercice = new Date().getFullYear()
  const typeSeq = typeSequence(params.type)
  const statut = params.statut || 'emise'

  // Refuser une nouvelle émission sans identité/devise avant tout numéro.
  // Un brouillon reste enregistrable ; un avoir reprend toujours son origine.
  const { emetteur, sansTaxe: emetteurSansTaxe } = await emetteurEtFiscalitePiece(
    tx, params.userId, params, statut === 'brouillon' ? 'brouillon' : 'emission',
  )

  // POSTREVIEW — Un brouillon ne doit PAS consommer un numéro de séquence,
  // sinon le supprimer crée un trou (viole art. 242 nonies A : numérotation
  // chronologique sans rupture). On lui assigne un numéro temporaire BR-<cuid>
  // remplacé lors de la transition brouillon → émise dans PATCH /factures.
  let numero: string
  if (statut === 'brouillon') {
    numero = `BR-${Date.now()}-${Math.floor(Math.random() * 10_000)}`
  } else {
    const reserved = await reserverProchainNumero(tx, params.userId, exercice, typeSeq)
    numero = reserved.numero
  }

  // Identité complète de l'acheteur figée sur la pièce (BX03), comme l'émetteur.
  const { clientId, exonere: clientExonere, fige: acheteurComplet, instantane: acheteur } = await acheteurPiece(tx, params.userId, {
    type: params.type, factureOrigineId: params.factureOrigineId, clientId: params.clientId,
    clientNom: params.clientNom, clientAdresse: params.clientAdresse, brouillon: statut === 'brouillon',
  })

  // Audit compta 2026-06 : un émetteur en franchise en base (art. 293 B) ne
  // facture PAS de TVA (TVA facturée à tort = TVA due, art. 283-3 CGI) ;
  // idem pour un client exonéré. Les lignes sont réécrites à TVA 0 (le TTC
  // saisi devient le HT), quelle que soit la route appelante.
  const sansTva = emetteurSansTaxe || (params.clientExonere ?? clientExonere)
  let lignes = params.lignes
  let totalHT = params.totalHT
  let totalTVA = params.totalTVA
  const totalTTC = params.totalTTC
  if (sansTva) {
    lignes = params.lignes.map((l) => ({
      ...l,
      // Le prix convenu reste sur la pièce quand il redonne le montant : 1,875 kg à 5,24 € font 9,83 €, et
      // le quotient du total arrondi imprimait 5,2427 €/kg (fiche du 2026-12-31). Le prix connu est le
      // toutes taxes de la ligne reçue (hors taxes × taux) ; s'il ne redonne pas le montant, le quotient.
      prixUnitaire: l.quantite > 0
        ? prixUnitaireDuMontant(l.quantite, l.montantTTC, Math.round(l.prixUnitaire * (1 + l.tauxTVA / 100) * 1e10) / 1e10, emetteur?.devise ?? null)
        : l.montantTTC,
      tauxTVA: 0,
      montantHT: l.montantTTC,
      montantTVA: 0,
    }))
    totalHT = params.totalTTC
    totalTVA = 0
  }

  const totaux = totauxParTaux(lignes)
  const mentions = params.mentionsSpecifiques ?? mentionsParDefaut(emetteur, lignes)
  // Compte et atelier gardés à l'émission ; un brouillon prend les siens au PATCH /factures.
  const classements = statut === 'brouillon' ? [] : await classementsAGarder(tx, params.userId, lignes)

  return tx.facture.create({
    data: {
      userId: params.userId,
      numero,
      type: params.type,
      clientId,
      ...acheteur,
      // Un brouillon reprend l'acheteur à son émission (PATCH /factures).
      acheteurFigeLe: statut === 'brouillon' || !acheteurComplet ? null : new Date(),
      date,
      dateEcheance: params.dateEcheance || null,
      objet: params.objet,
      totalHT,
      totalTVA,
      totalTTC,
      totauxParTauxTva: totaux,
      statut,
      modePaiement: params.modePaiement || null,
      datePaiement: params.datePaiement || null,
      factureOrigineId: params.factureOrigineId || null,
      neeDUneVente: params.neeDUneVente === true,
      mentionsLegales: params.mentionsLegales || null,
      conditionsPaiement: params.conditionsPaiement ?? null,
      mentionsSpecifiques: mentions,
      // Seul un brouillon peut rester sans instantané émetteur.
      emetteurSnapshot: emetteur as unknown as Prisma.InputJsonValue,
      categorieOperation: params.categorieOperation || 'biens',
      dateLivraison: params.dateLivraison || null,
      adresseLivraison: params.adresseLivraison || null,
      codePostalLivraison: params.codePostalLivraison || null,
      villeLivraison: params.villeLivraison || null,
      paysLivraison: params.paysLivraison || null,
      notes: params.notes || null,
      cleCreationStock: params.cleCreationStock || null,
      lignes: {
        create: lignes.map((l, index) => ({
          ordre: index,
          description: l.description,
          // Une vente peut en porter davantage (0,36166 stère) : l'export de sa facture était refusé.
          quantite: quantiteDePiece(l.quantite),
          unite: l.unite,
          prixUnitaire: l.prixUnitaire,
          tauxTVA: l.tauxTVA,
          montantHT: l.montantHT,
          montantTVA: l.montantTVA,
          montantTTC: l.montantTTC,
          statutBio: l.statutBio ?? null,
          articleStockType: l.articleStockType ?? null,
          articleStockId: l.articleStockId ?? null,
          categorieComptable: l.categorieComptable ?? classements[index]?.categorieComptable ?? null,
          atelier: l.atelier ?? classements[index]?.atelier ?? null,
        })),
      },
    },
    include: {
      lignes: true,
      client: true,
    },
  })
}
