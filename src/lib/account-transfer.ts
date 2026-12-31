import { MODELES_STOCK_COMMERCIAL } from '@/lib/commercial/stock-types'
/**
 * Moteur de transfert de compte — export/import complet des données d'un
 * utilisateur, piloté par le schéma Prisma (DMMF).
 *
 * Objectif : permettre à un utilisateur de l'instance en ligne d'exporter
 * TOUTES ses données (maraîchage, verger, élevage, compta, stocks, météo…)
 * dans un seul fichier JSON, puis de les réimporter à l'identique sur une
 * instance auto-hébergée (Raspberry Pi…). Zéro perte de données.
 *
 * Principe :
 *   - On découvre les modèles via `Prisma.dmmf` (pas de liste codée en dur à
 *     maintenir : un nouveau modèle avec un champ `userId` est pris en compte
 *     automatiquement).
 *   - Trois classes de modèles :
 *       • referential : catalogues partagés à PK string (Espèce, ITP, Variété,
 *         Famille…). Exportés tels quels, ré-importés en upsert par id (l'id est
 *         préservé — il est identique d'une instance à l'autre).
 *       • owned       : modèles possédant un champ `userId`. Exportés filtrés
 *         par utilisateur.
 *       • child       : modèles sans `userId` mais rattachés à un modèle owned
 *         par une clé étrangère (ex. LigneFacture → Facture). Exportés si leur
 *         parent appartient à l'utilisateur.
 *   - À l'import, les PK string (cuid) sont préservées (uniques entre instances,
 *     donc pas de collision), les PK entières (autoincrement) sont remappées
 *     (ancien id → nouvel id) et les FK sont réécrites en conséquence.
 *   - Toute FK pointant vers un modèle non exporté (boutique, référentiel à PK
 *     entière, etc.) est mise à null si la colonne l'autorise, sinon la ligne
 *     est ignorée. Les cycles / références en avant sont gérés par un second
 *     passage de patch.
 */

import { Prisma } from "@prisma/client"
import prisma from "@/lib/prisma"
import { visibiliteReferentiel } from "@/lib/referentiel-communaute"
import { whereAlimentAccessible } from "@/lib/elevage/aliment-accessible"
import {
  ajouterFichesCitees, champProprietaire, PLAFOND_REFERENTIELS_RECREES, nommerFertilisants, nommerFournisseurs, recreerReferentielPersonnel, referentielsUtilises, remapperCompositionRation,
  type ModeleRestaure,
} from "@/lib/portabilite/referentiels-personnels"
import { avertissementConservees, avertissementLiensPerdus, LignesRestantes, reecrireLigne, resteTelleQuelle, vientDuCompte } from "@/lib/portabilite/lignes-restantes"
import { ordreDeCreation } from "@/lib/portabilite/ordre-creation"
import { EcritureParLots, SEUIL_LOTS } from "@/lib/portabilite/ecriture-par-lots"
import { identifiantsAEcrire } from "@/lib/portabilite/identifiants-pris"
import { rattacherCatalogueCommun } from "@/lib/portabilite/catalogue-commun"
import { sansCoordonneesBancaires } from "@/lib/comptabilite/fournisseur-public"
import { whereFournisseurAccessible } from "@/lib/comptabilite/fournisseur-accessible"
import { DOUBLONS_DU_CATALOGUE } from "@/lib/fertilisation/catalogue"
import { whereFertilisantAccessible } from "@/lib/fertilisation/fertilisant-accessible"
import { FUSEAU_PAR_DEFAUT, FUSEAUX_PROPOSES, RETENTION_MESURES_JOURS, SEUIL_MESURES_BRUTES_EXPORT } from "@/lib/capteurs/connecteurs"
import { marquerAgregatsSansBrut } from "@/lib/capteurs/agregats"
import { marquerEcartementsManuels } from "@/lib/elevage/attente-lait"
import { numeroSansPiece, pieceDuDossier } from "@/lib/comptabilite/cle-reglement"
import { facturesNeesDUneVente } from "@/lib/comptabilite/facture-nee-d-une-vente"

// ─────────────────────────────────────────────────────────────────────────────
// Configuration
// ─────────────────────────────────────────────────────────────────────────────

/** Modèles jamais migrés : authentification, système, cache, communauté, chat
 *  privé, et boutique (fonctionnalité privée sans UI dans la version publique). */
const EXCLUDED = new Set<string>([
  // Réglages de l'instance (SMTP, VAPID, clés…) : jamais dans une sauvegarde de
  // compte, ni à l'export (secrets lisibles par n'importe quel inscrit), ni à
  // l'import (une restauration ne reconfigure pas l'instance). Revue 2026-11-04.
  "AbonnementGleba",
  "EvenementAbonnement",
  // eslint-disable-next-line no-restricted-syntax -- Identifiant technique exact du modèle Prisma.
  "Parametre",
  "User",
  "Session",
  "Account",
  "VerificationToken",
  "EtatConnexionStripe",
  "LoginLog",
  "CookieConsent",
  "BugReport",
  "BugStatusLog",
  "FeedbackToken",
  "FeedbackResponse",
  "Avis",
  "PhotoAvis",
  "TemoignageRecolte",
  "Evolution",
  "EvolutionVote",
  // Ancien salon de la communauté : modèle et table retirés par la migration
  // 20261112160000. L'entrée reste le temps d'une version : un client Prisma
  // généré d'un schéma qui déclarerait encore ce modèle ne doit pas tenter
  // d'exporter une table disparue.
  "MessageSalon",
  // Contributions et conversations attachées à la communauté de cette instance.
  "ContributionEncyclopedie",
  "RevisionEncyclopedie",
  "DiscussionEncyclopedie",
  "ReponseEncyclopedie",
  "ChatMessage",
  "Conversation",
  "GenericCache",
  "MeteoCache",
  // Boutique en ligne (privée)
  "Boutique",
  "ProduitBoutique",
  "CommandeBoutique",
  "LigneCommandeBoutique",
  // Signalement d'une entrée partagée : modération de la communauté de CETTE
  // instance, comme les avis. Restauré, il doublerait la file de modération
  // ou viserait une entrée qui n'existe pas ailleurs (équipe debug, D93).
  "Signalement",
  // Photo du référentiel commun : sans propriétaire, publiée après modération.
  // Elle n'appartient à aucun compte, et un fichier forgé qui en porterait une
  // au statut « validée » la publierait sans modération (contre-relecture du
  // 2026-11-26 : depuis que les champs énumérés sont copiés, la ligne
  // s'écrivait).
  "MediaReferentiel",
  // Adhésion à l'exploitation d'un AUTRE compte : un droit d'accès, pas une
  // donnée de ferme. Une sauvegarde ne doit ni le transporter ni le recréer.
  "MembreExploitation",
  // Abonnement aux notifications d'un navigateur : propre à l'appareil
  // (`endpoint` unique sur l'instance). Restauré dans un autre compte, il
  // enverrait à ce navigateur les notifications du compte cible (B12).
  "PushSubscription",
  // Accès donnés à des applications extérieures et trace de leurs saisies : une
  // sauvegarde ne doit ni transporter un accès ni le recréer ailleurs.
  "ConnexionApplication",
  "ActionApplication",
  // Protection de la connexion d'une personne (clé chiffrée, empreintes) : ni à
  // l'export, ni recréée sur un autre compte, qui se retrouverait enfermé.
  "DoubleAuthentification",
])

/** Référentiels partagés à PK string : ré-importés en upsert par id (préservé).
 *  Les référentiels à PK entière/composite (RotationDetail, AssociationDetail,
 *  PorteGreffeEspece, BioagresseurEspece) ne sont pas migrés : ils sont
 *  identiques au seed sur l'instance cible et aucune donnée utilisateur n'y
 *  fait directement référence. */
const REFERENTIAL = new Set<string>([
  "Famille",
  "Fournisseur",
  "Destination",
  "Fertilisant",
  // eslint-disable-next-line no-restricted-syntax -- Identifiant technique exact du modèle Prisma.
  "Espece",
  "PorteGreffe",
  "Bioagresseur",
  "EssenceBocagere",
  // eslint-disable-next-line no-restricted-syntax -- Identifiant technique exact du modèle Prisma.
  "Variete",
  "ITP",
  "Rotation",
  "Association",
  "EspeceAnimale",
  "RaceAnimale",
  "Aliment",
  "ProduitVeterinaire",
  "ProduitPhyto",
])

export const EXPORT_FORMAT_VERSION = "2.0"

/** Brut des capteurs réimporté par lots plutôt que ligne par ligne. */
const LOT_IMPORT_MESURES = 1000

type Row = Record<string, unknown>

/**
 * Délégué Prisma atteint par son nom (`prisma.culture`, `tx.recolte`…) : le
 * moteur est piloté par le DMMF, pas par une liste de modèles typée, d'où ce
 * contrat minimal commun à tous les délégués.
 */
interface DelegueDynamique {
  findMany: (args?: { where?: Row; select?: Row }) => Promise<Row[]>
  count: (args?: { where?: Row }) => Promise<number>
  create: (args: { data: Row }) => Promise<Row>
  createMany: (args: { data: Row[]; skipDuplicates?: boolean }) => Promise<{ count: number }>
  upsert: (args: { where: Row; create: Row; update: Row }) => Promise<Row>
  update: (args: { where: Row; data: Row }) => Promise<Row>
  delete: (args: { where: Row }) => Promise<Row>
}

/**
 * Colonnes d'identifiant sans relation Prisma qui désignent un référentiel :
 * elles suivent la copie quand une entrée personnelle est recréée (FB-GJLDGZ).
 */
const REFERENTIELS_HORS_RELATION: Readonly<Record<string, readonly RelMeta[]>> = {
  ProphylaxieElevage: [{ fkField: "especeAnimaleId", targetModel: "EspeceAnimale", nullable: true }],
  // Le nom reste écrit sur la dépense : le lien peut revenir vide.
  DepenseManuelle: [{ fkField: "fournisseurId", targetModel: "Fournisseur", nullable: true }],
}

/**
 * Client et facture d'une vente de récolte, de fruits ou de bois : ces colonnes
 * n'ont pas de relation Prisma. Laissées telles quelles, elles désignaient la
 * facture ou le client d'un autre rang du compte restauré, et le FEC comptait
 * l'encaissement d'une vente sur une facture qui n'en venait pas. De même la
 * culture, la planche et l'arbre d'une intervention.
 */
const LIENS_HORS_RELATION: Readonly<Record<string, readonly RelMeta[]>> = {
  Recolte: [
    { fkField: "clientId", targetModel: "Client", nullable: true },
    { fkField: "factureId", targetModel: "Facture", nullable: true },
  ],
  Intervention: [
    { fkField: "cultureId", targetModel: "Culture", nullable: true },
    { fkField: "plancheId", targetModel: "Planche", nullable: true },
    { fkField: "arbreId", targetModel: "Arbre", nullable: true },
  ],
  RecolteArbre: [{ fkField: "clientId", targetModel: "Client", nullable: true }],
  ProductionBois: [{ fkField: "clientId", targetModel: "Client", nullable: true }],
}

/** Écriture d'un référentiel personnel recréé : un refus de la base remonte tel quel. */
function ecrireReferentiel<T>(_modele: string, _reference: unknown, ecriture: () => Promise<T>): Promise<T> {
  return ecriture()
}

function delegue(client: unknown, nom: string): DelegueDynamique {
  return (client as Record<string, DelegueDynamique>)[nom]
}

type ModelClass = "referential" | "owned" | "child" | "excluded"

interface RelMeta {
  /** champ scalaire portant la clé étrangère (ex. "factureId") */
  fkField: string
  /** modèle cible (ex. "Facture") */
  targetModel: string
  /** la colonne FK accepte-t-elle null ? */
  nullable: boolean
}

interface ModelMeta {
  name: string
  /** propriété du client Prisma (ex. "ITP" → "iTP", "Culture" → "culture") */
  delegate: string
  pkField: string | null
  pkIsInteger: boolean
  pkType: string
  /** champs scalaires à copier (hors PK entière, hors champs relationnels) */
  scalarFields: { name: string; type: string; isList: boolean }[]
  /** clés étrangères (champ scalaire → modèle cible) */
  rels: RelMeta[]
  hasUserId: boolean
  /**
   * Référentiel COMMUNAUTAIRE : porte `userId` ET `partageCommunaute`, donc une
   * partie de ses lignes appartient à d'autres membres. Déduit du schéma, jamais
   * recopié dans une liste.
   */
  estCommunautaire: boolean
  klass: ModelClass
}

// ─────────────────────────────────────────────────────────────────────────────
// Introspection du schéma (DMMF)
// ─────────────────────────────────────────────────────────────────────────────

let cachedManifest: Map<string, ModelMeta> | null = null

function delegateName(modelName: string): string {
  return modelName.charAt(0).toLowerCase() + modelName.slice(1)
}

function buildManifest(): Map<string, ModelMeta> {
  if (cachedManifest) return cachedManifest

  const models = Prisma.dmmf.datamodel.models
  const manifest = new Map<string, ModelMeta>()

  for (const m of models) {
    // PK simple uniquement ; les PK composites (join référentiels) sont exclues.
    const idField = m.fields.find((f) => f.isId && f.kind === "scalar")
    const hasCompositePk = !!m.primaryKey && (m.primaryKey.fields?.length ?? 0) > 0
    const hasUserId = m.fields.some((f) => f.name === "userId" && f.kind === "scalar")

    // Les listes scalaires font aussi partie des réglages à restaurer, et les
    // champs ÉNUMÉRÉS aussi : Prisma les range dans un genre à part (`enum`),
    // et les oublier ici perdait la valeur à la restauration. Sur un champ
    // obligatoire sans défaut, une seule ligne annulait toute la restauration
    // (équipe debug, D93) ; ailleurs la valeur retombait en silence sur son
    // défaut (couches d'une parcelle).
    const scalarFieldNames = new Map<string, { type: string; required: boolean; isList: boolean }>()
    for (const f of m.fields) {
      if (f.kind === "scalar" || f.kind === "enum") {
        scalarFieldNames.set(f.name, { type: f.type, required: f.isRequired, isList: f.isList })
      }
    }

    // Les relations métier peuvent porter [id, userId] pour empêcher une
    // référence inter-exploitation. userId est réinjecté depuis le tenant.
    const rels: RelMeta[] = []
    for (const f of m.fields) {
      if (f.kind !== "object" || !f.relationFromFields?.length) continue
      const fks = f.relationFromFields.filter((nom) => nom !== 'userId')
      const fkField = f.relationFromFields.length === 1 ? f.relationFromFields[0] : fks.length === 1 ? fks[0] : null
      if (!fkField) continue
      const scalar = scalarFieldNames.get(fkField)
      rels.push({ fkField, targetModel: f.type, nullable: scalar ? !scalar.required : true })
    }

    let klass: ModelClass
    if (EXCLUDED.has(m.name) || !idField || hasCompositePk) {
      klass = "excluded"
    } else if (REFERENTIAL.has(m.name)) {
      klass = "referential"
    } else if (hasUserId) {
      klass = "owned"
    } else {
      klass = "child"
    }

    // Champs scalaires à copier : on exclut la PK entière (autoincrement) pour
    // laisser la base régénérer ; on garde la PK string (préservée).
    const pkField = idField?.name ?? null
    const pkIsInteger = idField?.type === "Int" || idField?.type === "BigInt"
    const scalarFields = [...scalarFieldNames.entries()]
      .filter(([name]) => !(pkIsInteger && name === pkField))
      .map(([name, meta]) => ({ name, type: meta.type, isList: meta.isList }))

    manifest.set(m.name, {
      name: m.name,
      delegate: delegateName(m.name),
      pkField,
      pkIsInteger,
      pkType: idField?.type ?? "String",
      scalarFields,
      rels,
      hasUserId,
      // Référentiel COMMUNAUTAIRE : porte à la fois `userId` et
      // `partageCommunaute`, donc une partie de ses lignes appartient à d'autres
      // membres et n'est pas visible de tous. Déduit du schéma plutôt que
      // recopié dans une liste — une liste oubliée est exactement ce qui a
      // laissé les espèces, variétés et ITP privés de la communauté partir dans
      // la sauvegarde de n'importe quel compte.
      estCommunautaire: hasUserId && scalarFieldNames.has("partageCommunaute"),
      klass,
    })
  }

  cachedManifest = manifest
  return manifest
}

// ─────────────────────────────────────────────────────────────────────────────
// EXPORT
// ─────────────────────────────────────────────────────────────────────────────

export interface ExportResult {
  format: string
  exportDate: string
  appVersion: string
  /** id utilisateur source (sert d'information ; non réutilisé tel quel) */
  sourceUserId: string
  /** Date de création du compte source : « admin » existe sur toutes les installations. */
  sourceUserCreatedAt?: string
  /** données : { Modèle: Row[] } */
  data: Record<string, Row[]>
  stats: Record<string, number>
  /** Contenu volontairement omis (brut des capteurs au-delà du seuil), à montrer à l'utilisateur. */
  avertissements?: string[]
}

/** Phrase d'avertissement si le compte a une boutique en ligne, sinon `null`. */
async function decrireBoutiqueNonSauvegardee(userId: string): Promise<string | null> {
  const compter = async (modele: string) => Number(await delegue(prisma, modele)?.count({ where: { userId } })) || 0
  const [boutiques, produits, commandes] = await Promise.all([
    compter("boutique"),
    compter("produitBoutique"),
    compter("commandeBoutique"),
  ])
  if (boutiques + produits + commandes === 0) return null
  const pluriel = (n: number, mot: string) => `${n.toLocaleString("fr-FR")} ${mot}${n > 1 ? "s" : ""}`
  return `Boutique en ligne non incluse : ${pluriel(produits, "produit")} et leur stock, ${pluriel(commandes, "commande")}. Ces données ne seront pas restaurées par ce fichier.`
}

/**
 * Référentiels dont une fiche du catalogue, citée par les données du compte et
 * absente de l'instance d'arrivée, est recréée comme fiche de la ferme. Une
 * fertilisation importée ne peut pas se passer de son fertilisant : sans cela
 * la ligne était abandonnée, sous un avertissement qui disait l'inverse.
 */
const OFFICIELS_RECREES_SI_CITES: ReadonlySet<string> = new Set(["Fertilisant"])

/** Référentiels personnels sans partage à la communauté : officiel, ou propre au compte. */
const VISIBILITE_PARTICULIERE: Readonly<Record<string, (userId: string) => Row>> = {
  Aliment: whereAlimentAccessible,
  Fournisseur: whereFournisseurAccessible,
  Fertilisant: whereFertilisantAccessible,
}

/** Lignes d'un référentiel que le compte voit, à l'export comme à la restauration ; `undefined` = toutes. */
function visibiliteModele(meta: ModelMeta, userId: string): Row | undefined {
  return meta.estCommunautaire ? visibiliteReferentiel(userId) : VISIBILITE_PARTICULIERE[meta.name]?.(userId)
}

/** Vue du manifeste attendue par `portabilite/referentiels-personnels`. */
function modelesRestaures(manifest: Map<string, ModelMeta>): ModeleRestaure[] {
  return [...manifest.values()].filter((m) => m.klass !== "excluded").map((m) => ({
    name: m.name, referentiel: m.klass === "referential", pkField: m.pkField, relations: [...m.rels, ...(REFERENTIELS_HORS_RELATION[m.name] ?? [])],
  }))
}

export async function exportAccount(userId: string, appVersion = "1.0.0"): Promise<ExportResult> {
  const manifest = buildManifest()
  const data: Record<string, Row[]> = {}
  const stats: Record<string, number> = {}
  const avertissements: string[] = []

  // La boutique en ligne n'est pas dans la sauvegarde (son adresse est unique
  // sur l'instance, ses commandes portent des données de clients et un
  // instantané fiscal). L'écran promettait pourtant « toutes vos données » :
  // on le dit, avec ce qui manque (équipe debug, D77).
  const avertissementBoutique = await decrireBoutiqueNonSauvegardee(userId)
  if (avertissementBoutique) avertissements.push(avertissementBoutique)

  // 1) Référentiels : tout, SAUF le privé d'autrui dans les référentiels
  //    communautaires (cf. REFERENTIAL_COMMUNAUTAIRE).
  for (const meta of manifest.values()) {
    if (meta.klass !== "referential") continue
    const where = visibiliteModele(meta, userId)
    const rows = await delegue(prisma, meta.delegate).findMany(
      where ? { where } : undefined
    )
    // Fournisseurs du catalogue partagé : IBAN, BIC et clé RIB restent réservés
    // à l'administration (audit #42), y compris dans une sauvegarde. La ferme
    // emporte ses propres fiches entières.
    data[meta.name] = meta.name === "Fournisseur" ? rows.map((r) => (r.userId === userId ? r : sansCoordonneesBancaires(r))) : rows
    stats[meta.name] = rows.length
  }
  // Une variété partagée par un autre membre cite parfois son propre fournisseur,
  // dont l'ancien identifiant est le nom : ce lien ne sort pas de chez lui.
  const fournisseursVisibles = new Set((data.Fournisseur ?? []).map((f) => f.id))
  data.Variete = (data.Variete ?? []).map((v) => (v.fournisseurId && !fournisseursVisibles.has(v.fournisseurId) ? { ...v, fournisseurId: null } : v))

  // 2) Données owned : filtrées par userId. On retire le champ userId du dump
  //    (réinjecté à l'import avec l'utilisateur cible).
  const ownedIds = new Map<string, Set<unknown>>() // model → set des PK exportées
  for (const meta of manifest.values()) {
    if (meta.klass !== "owned") continue
    const rows = await delegue(prisma, meta.delegate).findMany({
      where: { userId },
    })
    data[meta.name] = rows.map((row) => {
      const copie = Object.fromEntries(Object.entries(row).map(([nom, valeur]) => [nom, valeurExportable(valeur)]))
      // Une sauvegarde de données ne transporte aucun accès bancaire.
      if (meta.name === 'ConnexionStripe') Object.assign(copie, { jetonChiffre: '', actif: false, verrouSynchroJusqua: null })
      return copie
    })
    stats[meta.name] = rows.length
    if (meta.pkField) {
      ownedIds.set(
        meta.name,
        new Set(rows.map((r) => r[meta.pkField as string])),
      )
    }
  }

  // 3) Enfants : lignes dont les FK vers des modèles owned/child appartiennent
  //    à l'utilisateur. Plusieurs passes au cas où un enfant dépend d'un enfant.
  const childExportedIds = new Map<string, Set<unknown>>()
  const childModels = [...manifest.values()].filter((m) => m.klass === "child")
  let progress = true
  const done = new Set<string>()
  while (progress) {
    progress = false
    for (const meta of childModels) {
      if (done.has(meta.name)) continue
      // FK pointant vers un modèle owned ou child déjà résolu
      const ownerRels = meta.rels.filter(
        (r) =>
          (manifest.get(r.targetModel)?.klass === "owned" &&
            ownedIds.has(r.targetModel)) ||
          (manifest.get(r.targetModel)?.klass === "child" &&
            childExportedIds.has(r.targetModel)),
      )
      // Si une FK propriétaire pointe vers un child pas encore traité, on
      // attend le prochain tour. Une auto-référence (lieu de détention parent)
      // ne bloque pas : l'import la rattache en second passage.
      const waitingOnChild = meta.rels.some(
        (r) =>
          r.targetModel !== meta.name &&
          manifest.get(r.targetModel)?.klass === "child" &&
          !childExportedIds.has(r.targetModel),
      )
      if (waitingOnChild) continue

      const parents = (model: string) => [...(ownedIds.get(model) ?? childExportedIds.get(model) ?? [])]
      // Filtrer en base : les mesures peuvent être nombreuses. Ne jamais
      // charger celles de toutes les exploitations avant de trier en mémoire.
      const where = {
        AND: ownerRels.map((r) => ({ OR: [
          { [r.fkField]: { in: parents(r.targetModel) } },
          ...(r.nullable ? [{ [r.fkField]: null }] : []),
        ] })),
        OR: ownerRels.map((r) => ({ [r.fkField]: { in: parents(r.targetModel) } })),
      }
      // Au-delà du seuil (`SEUIL_MESURES_BRUTES_EXPORT`), le brut des capteurs
      // rendrait la sauvegarde irrestaurable : compté sans être chargé, il
      // reste hors du fichier.
      if (meta.name === "MesureCapteur" && ownerRels.length) {
        const nombre = await delegue(prisma, meta.delegate).count({ where })
        if (nombre > SEUIL_MESURES_BRUTES_EXPORT) {
          avertissements.push(
            `Mesures brutes des capteurs non incluses : ${nombre.toLocaleString("fr-FR")} mesures dépassent le seuil de ${SEUIL_MESURES_BRUTES_EXPORT.toLocaleString("fr-FR")} de la sauvegarde. Les connecteurs, les capteurs et leurs agrégats journaliers (minimum, maximum, moyenne) sont sauvegardés ; le détail des mesures brutes (${RETENTION_MESURES_JOURS} derniers jours au plus) ne sera pas restauré.`,
          )
          data[meta.name] = []
          stats[meta.name] = 0
          childExportedIds.set(meta.name, new Set())
          done.add(meta.name)
          progress = true
          continue
        }
      }
      const allRows = ownerRels.length ? await delegue(prisma, meta.delegate).findMany({ where }) : []
      const kept = allRows.filter((row) => {
        // garder la ligne si, pour chaque FK propriétaire non nulle, l'id
        // référencé fait partie des données exportées de l'utilisateur
        for (const r of ownerRels) {
          const v = row[r.fkField]
          if (v === null || v === undefined) continue
          const parentSet =
            ownedIds.get(r.targetModel) ?? childExportedIds.get(r.targetModel)
          if (parentSet && !parentSet.has(v)) return false
        }
        // si aucune FK propriétaire résolue, on n'exporte pas (donnée non
        // rattachable à l'utilisateur)
        if (ownerRels.length === 0) return false
        // au moins une FK propriétaire doit être renseignée et appartenir au user
        return ownerRels.some((r) => {
          const v = row[r.fkField]
          if (v === null || v === undefined) return false
          const parentSet =
            ownedIds.get(r.targetModel) ?? childExportedIds.get(r.targetModel)
          return parentSet ? parentSet.has(v) : false
        })
      })
      data[meta.name] = kept
      stats[meta.name] = kept.length
      if (meta.pkField) {
        childExportedIds.set(
          meta.name,
          new Set(kept.map((r) => r[meta.pkField as string])),
        )
      }
      done.add(meta.name)
      progress = true
    }
  }
  // Enfants restés non résolus (dépendance circulaire d'enfants) : export vide
  for (const meta of childModels) {
    if (!done.has(meta.name)) {
      data[meta.name] = []
      stats[meta.name] = 0
    }
  }

  // 4) Fiches privées d'un autre membre dont ces données ne peuvent pas se passer.
  await ajouterFichesCitees(modelesRestaures(manifest), data, userId, async ({ name, pkField }, ids, champs) => {
    const rows = await delegue(prisma, manifest.get(name)!.delegate).findMany({
      where: { [pkField as string]: { in: ids } },
      select: Object.fromEntries(champs.map((champ) => [champ, true])),
    })
    stats[name] += rows.length
    return rows
  })

  // JSON n'a pas d'entier 64 bits : une chaîne décimale conserve la précision
  // des BigInt (PK et FK), sans modifier les identifiants utilisés ci-dessus
  // pour sélectionner les enfants. L'import les relit selon le DMMF.
  // La version de fiche est un compteur technique : elle ne sort ni de la
  // sauvegarde ni des exports tabulaires qui en dérivent, quel que soit le
  // classement du modèle (compte, référentiel ou enfant).
  for (const [model, rows] of Object.entries(data)) {
    const sansVersion = MODELES_A_VERSION_DE_FICHE.has(model)
    data[model] = rows.map((row) => Object.fromEntries(
      Object.entries(row).filter(([key]) => !(sansVersion && key === "version")).map(([key, value]) => [key, valeurExportable(value)]),
    ))
  }

  return {
    format: EXPORT_FORMAT_VERSION,
    exportDate: new Date().toISOString(),
    appVersion,
    sourceUserId: userId,
    sourceUserCreatedAt: (await prisma.user.findFirst({ where: { id: userId }, select: { createdAt: true } }))?.createdAt.toISOString(),
    data,
    stats,
    avertissements,
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// IMPORT
// ─────────────────────────────────────────────────────────────────────────────

export interface ImportResult {
  imported: Record<string, number>
  skipped: Record<string, number>
  total: number
  warnings: string[]
}

interface PendingPatch {
  delegate: string
  pkField: string
  newPk: unknown
  fkField: string
  targetModel: string
  oldValue: unknown
}

/**
 * Pièces citées sans clé étrangère par une table en ajout seul : leur nouveau
 * numéro s'écrit à la création, aucun second passage ne le corrigerait. Une
 * pièce supprimée avant la sauvegarde garde son ancien numéro, comme repère.
 */
const PIECES_CITEES_A_LA_CREATION: Readonly<Record<string, { type: string; champ: string; cibles: Readonly<Record<string, string>> }>> = {
  RegistrePhytoHistorique: { type: "source", champ: "sourceId", cibles: { intervention: "Intervention", observation_sante: "ObservationSante", operation_arbre: "OperationArbre" } },
}

/** Modèles owned/child dans l'ordre où leurs lignes se créent (`ordreDeCreation`). */
function topoOrder(manifest: Map<string, ModelMeta>, models: ModelMeta[]): ModelMeta[] {
  const cibles = (m: ModelMeta, nullable: boolean) => m.rels.filter((r) => r.nullable === nullable).map((r) => r.targetModel)
  return ordreDeCreation(models.map((m) => ({ nom: m.name, requis: [...cibles(m, false), ...Object.values(PIECES_CITEES_A_LA_CREATION[m.name]?.cibles ?? {})], facultatifs: cibles(m, true) }))).map((nom) => manifest.get(nom)!)
}

/**
 * Valeur d'une ligne telle qu'elle s'écrit en JSON : un entier 64 bits en
 * chaîne décimale, des octets en base64. Laissé tel quel, un `Buffer` devenait
 * `{"type":"Buffer","data":[…]}`, que la restauration ne savait pas relire
 * (équipe debug, D76).
 */
function valeurExportable(valeur: unknown): unknown {
  if (typeof valeur === "bigint") return valeur.toString()
  if (valeur instanceof Uint8Array) return Buffer.from(valeur).toString("base64")
  return valeur
}

/** Octets d'une sauvegarde : base64 (format actuel) ou formes laissées par les fichiers déjà téléchargés. */
function octetsDepuisSauvegarde(value: unknown): Buffer {
  if (value instanceof Uint8Array) return Buffer.from(value)
  if (typeof value === "string") {
    // `Buffer.from(…, "base64")` ne refuse rien : la forme se contrôle ici.
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
      throw new Error("Contenu binaire illisible dans la sauvegarde")
    }
    return Buffer.from(value, "base64")
  }
  const estOctet = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 255
  if (Array.isArray(value) && value.every(estOctet)) return Buffer.from(value)
  if (value && typeof value === "object") {
    // `JSON.stringify` d'un Buffer : { type: "Buffer", data: [...] }.
    const { type, data } = value as { type?: unknown; data?: unknown }
    if (type === "Buffer" && Array.isArray(data) && data.every(estOctet)) return Buffer.from(data)
    // `JSON.stringify` d'un Uint8Array : { "0": 37, "1": 80, … }.
    const cles = Object.keys(value)
    const octets = Object.values(value)
    if (cles.length > 0 && cles.every((c, i) => c === String(i)) && octets.every(estOctet)) return Buffer.from(octets)
  }
  throw new Error("Contenu binaire illisible dans la sauvegarde")
}

function coerceValue(value: unknown, type: string): unknown {
  if (value === null || value === undefined) return value
  if (type === "Bytes") return octetsDepuisSauvegarde(value)
  if (type === "DateTime") {
    return value instanceof Date ? value : new Date(value as string)
  }
  if (type === "BigInt") {
    if (typeof value === "bigint") return value
    if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value)
    if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value)
    throw new Error("Entier BigInt invalide ou sans précision suffisante dans la sauvegarde")
  }
  return value
}

/** Le compte cible porte déjà des données de ferme : la restauration est refusée. */
export class ErreurCompteDejaRempli extends Error {
  constructor(public readonly existants: Record<string, number>) {
    super("Ce compte contient déjà des données : la restauration est annulée, rien n'a été modifié.")
    this.name = "ErreurCompteDejaRempli"
  }
}

/**
 * Modèles qui signent une ferme déjà saisie. Un compte neuf n'en porte aucun
 * (ses réglages, son abonnement et son exploitation ne comptent pas).
 */
export const MODELES_FERME_SAISIE = [
  "planche", "culture", "recolte", "arbre", "lotArbres", "animal", "lotAnimaux",
  "facture", "venteManuelle", "depenseManuelle", "client",
  "immobilisation", "emprunt", "inventaireStock", "clotureExercice",
] as const
// Pas de fournisseur ici : un carnet d'adresses ouvert d'avance n'est pas une ferme saisie.

/**
 * Compte, par modèle, les données de ferme déjà présentes sur le compte.
 * L'écran promet qu'un import sur un compte rempli est annulé : sans ce
 * contrôle, les lignes à identifiant entier étaient recréées à côté des
 * existantes (planches, cultures, factures en double), sans erreur.
 */
export async function compterFermeSaisie(
  client: Prisma.TransactionClient,
  userId: string,
): Promise<Record<string, number>> {
  const existants: Record<string, number> = {}
  for (const modele of MODELES_FERME_SAISIE) {
    const delegue = (client as unknown as Record<string, { count?: (args: unknown) => Promise<number> } | undefined>)[modele]
    if (!delegue?.count) continue
    const nombre = await delegue.count({ where: { userId } })
    if (nombre > 0) existants[modele] = nombre
  }
  return existants
}

/**
 * Importe les données d'un export dans le compte `userId`.
 * Toutes les écritures sont faites dans une transaction unique : en cas
 * d'erreur, rien n'est appliqué.
 *
 * @param dryRun  si vrai, la transaction est volontairement annulée à la fin
 *                (utilisé pour les tests / pré-validation).
 */
export async function importAccount(
  userId: string,
  payload: ExportResult,
  opts: { dryRun?: boolean; isAdmin?: boolean } = {},
): Promise<ImportResult> {
  const manifest = buildManifest()
  const data = { ...(payload?.data ?? {}) }
  if (data.Fournisseur) data.Fournisseur = nommerFournisseurs(data.Fournisseur)
  // Fiches de fertilisant sans nom : le fichier date d'avant le 2026-12-31, et porte les teneurs
  // d'avant la remise d'aplomb du catalogue. Relevées avant que l'identifiant leur serve de nom.
  const fertilisantsDAvant = new Set((data.Fertilisant ?? []).filter((f) => !(typeof f.nom === "string" && f.nom.trim())).map((f) => f.id))
  if (data.Fertilisant) data.Fertilisant = nommerFertilisants(data.Fertilisant)
  const warnings: string[] = []
  const imported: Record<string, number> = {}
  const skipped: Record<string, number> = {}

  // idMap[model] : ancien PK → nouveau PK
  const idMap = new Map<string, Map<unknown, unknown>>()
  const ensureMap = (model: string) => {
    if (!idMap.has(model)) idMap.set(model, new Map())
    return idMap.get(model)!
  }

  class RollbackSignal extends Error {}

  const runner = async (tx: Prisma.TransactionClient) => {
    // Dans la transaction : deux restaurations lancées ensemble ne passent pas
    // toutes les deux le contrôle sur un compte encore vide.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'gleba:restauration:' + userId}))`
    const existants = await compterFermeSaisie(tx, userId)
    if (Object.keys(existants).length > 0) throw new ErreurCompteDejaRempli(existants)
    // Les écritures d'un exercice clos reviennent avec leur clôture : le compte n'en avait aucune,
    // la base n'a rien à défendre pendant la reprise. Les empreintes se reprennent à la fin.
    await tx.$executeRaw`SELECT set_config('gleba.reprise_de_compte', 'oui', true)`

    const pending: PendingPatch[] = []
    /** Lignes que le compte portait encore, par modèle. */
    const restes = new Map<string, LignesRestantes>()
    /** Lignes de la sauvegarde écartées au profit de celles du compte cible. */
    const conservees = new Map<string, number>()
    const referencesStock: { delegate: string; pkField: string; newPk: unknown; type: string; oldId: string }[] = []

    // Fiches du compte encore là : restaurer sa propre sauvegarde ne les recrée pas.
    // Sans ce tri, sa variété d'une espèce retirée du partage ramenait à chaque
    // passage une copie de plus de cette espèce.
    const encoreLa = new Set<string>()
    const compte = payload?.sourceUserCreatedAt ? await tx.user.findFirst({ where: { id: userId }, select: { createdAt: true } }) : null
    const memeCompte = vientDuCompte(payload, userId, compte?.createdAt)
    for (const { name, delegate, klass, pkField, estCommunautaire } of payload?.sourceUserId === userId ? manifest.values() : []) {
      const proprietaire = klass === "referential" ? champProprietaire(name, estCommunautaire) : null
      if (!proprietaire || !pkField || !data[name]?.length) continue
      const siennes = await delegue(tx, delegate).findMany({ where: { [proprietaire]: userId }, select: { [pkField]: true } })
      for (const ligne of siennes) encoreLa.add(`${name}:${String(ligne[pkField])}`)
    }

    // Itinéraires que le compte voit ici : ils gardent leur identifiant et leur espèce.
    const itinerairesVus = await tx.iTP.findMany({
      where: { AND: [{ id: { in: (data.ITP ?? []).map((row) => String(row.id)) } }, visibiliteReferentiel(userId)] },
      select: { id: true },
    })
    const gardees = new Set(itinerairesVus.map(({ id }) => `ITP:${id}`))

    // Entrées de référentiel utiles au compte, copies déjà faites et plafond
    // de la recréation des référentiels personnels (FB-GJLDGZ).
    const referentielsUtiles = referentielsUtilises(modelesRestaures(manifest), data, payload?.sourceUserId, { sauf: encoreLa, gardees })
    // Fiches de l'administrateur ou du catalogue dont un autre membre a repris l'identifiant (« Modèle:identifiant »).
    const dUnAutre = new Set<string>()
    const copiesDuCompte = new Map<string, Set<unknown>>()
    let referentielsRecrees = 0

    // 1) RÉFÉRENTIELS — upsert par id (préservé). idMap = identité.
    // Sécurité (audit 2026-07 #21) : les référentiels sont GLOBAUX et partagés.
    // Seul un admin peut les écraser ; un import de compte utilisateur ne
    // touche QUE ses propres données (owned/child ci-dessous).
    for (const meta of manifest.values()) {
      if (meta.klass !== "referential" || !meta.pkField) continue
      const pkField = meta.pkField
      const lignes = data[meta.name] ?? []
      const proprietaire = champProprietaire(meta.name, meta.estCommunautaire)
      const utiles = referentielsUtiles.get(meta.name)
      const map = ensureMap(meta.name)

      // Espèce dont dépend la fiche, peut-être celle d'un autre membre. Copiée pour ce
      // compte, elle emmène la variété ou la race qu'il en utilise : sinon une culture
      // aurait l'espèce copiée et une variété de l'ancienne. Un itinéraire visible (lien
      // facultatif) reste où il est : recopié, ses semaines pouvaient faire refuser toute
      // la restauration, ou le confondre avec un autre de même période.
      const parents = meta.rels.filter((rel) => manifest.get(rel.targetModel)?.estCommunautaire)
      const suitUneCopie = (row: Row) => parents.some(({ targetModel, fkField, nullable }) => {
        const cible = idMap.get(targetModel)?.get(row[fkField])
        return !nullable && cible !== undefined && cible !== row[fkField]
      })
      const aCopier = new Set(proprietaire ? lignes.filter((row) => utiles?.has(row[pkField]) && suitUneCopie(row)).map((row) => row[pkField]) : [])

      // Un admin réécrit le catalogue officiel et ses propres fiches, jamais celle d'un
      // autre membre : depuis la sauvegarde, il a pu la corriger, la retirer du partage
      // ou partir. Elle garde l'espèce du fichier, même quand il s'en fait une copie.
      // Une fiche dont l'espèce n'est plus sur cette instance suit le chemin ordinaire.
      const aReecrire = opts.isAdmin ? lignes.filter((row) => !proprietaire || (row[proprietaire] ?? userId) === userId) : []
      // Un identifiant lisible (« chevre_naine ») a pu être repris depuis par un autre membre.
      if (proprietaire && aReecrire.length > 0) {
        const prises = await delegue(tx, meta.delegate).findMany({
          where: { [pkField]: { in: aReecrire.map((row) => row[pkField]) }, AND: [{ [proprietaire]: { not: null } }, { [proprietaire]: { not: userId } }] },
          select: { [pkField]: true },
        })
        for (const ligne of prises) dUnAutre.add(`${meta.name}:${String(ligne[pkField])}`)
      }
      const absentes = new Set<unknown>()
      for (const { targetModel, fkField } of parents) {
        const cible = manifest.get(targetModel)!
        const ailleurs = [...new Set(aReecrire.map((row) => row[fkField]))].filter((id) => id !== null && id !== undefined && idMap.get(targetModel)?.get(id) !== id)
        if (ailleurs.length === 0) continue
        const la = await delegue(tx, cible.delegate).findMany({ where: { [cible.pkField as string]: { in: ailleurs } }, select: { [cible.pkField as string]: true } })
        const presentes = new Set(la.map((ligne) => ligne[cible.pkField as string]))
        ailleurs.filter((id) => !presentes.has(id) || dUnAutre.has(`${targetModel}:${String(id)}`)).forEach((id) => absentes.add(id))
      }
      const reecriture = new Set(aReecrire.filter((row) => !dUnAutre.has(`${meta.name}:${String(row[pkField])}`) && !parents.some((rel) => absentes.has(row[rel.fkField]))))

      // Un vieux fichier ne défait pas le catalogue des fertilisants : une fiche déjà là garde ses
      // valeurs corrigées, et un doublon historique absent ne revient pas dans les listes.
      const anciennes = meta.name === "Fertilisant" ? fertilisantsDAvant : new Set<unknown>()
      const dejaLa = anciennes.size > 0
        ? new Set((await tx.fertilisant.findMany({ where: { id: { in: [...anciennes].map(String) } }, select: { id: true } })).map((f) => f.id as unknown))
        : new Set<unknown>()
      // Sa propre fiche, effacée puis recréée sous le même nom : l'identifiant du fichier n'existe
      // plus, et son nom est pris. Elle est reprise plus bas par son nom, pas abandonnée.
      const aReprendre = new Set<Row>()

      // Les siennes d'abord : la copie d'une fiche du même nom ne prend pas leur place.
      let reecrites = 0
      for (const row of reecriture) {
        const pk = coerceValue(row[pkField], meta.pkType)
        if (pk === null || pk === undefined) continue
        const createData = buildScalarData(meta, row)
        const updateData = { ...createData }
        delete (updateData as Row)[pkField]
        if (anciennes.has(row[pkField])) {
          if (dejaLa.has(pk)) {
            if (!aCopier.has(row[pkField])) map.set(pk, pk)
            continue
          }
          if (DOUBLONS_DU_CATALOGUE.has(String(pk))) (createData as Row).actif = false
        }
        try {
          await tx.$executeRawUnsafe("SAVEPOINT sp_ref")
          await delegue(tx, meta.delegate).upsert({
            where: { [pkField]: pk },
            create: createData,
            update: updateData,
          })
          await tx.$executeRawUnsafe("RELEASE SAVEPOINT sp_ref")
          if (!aCopier.has(row[pkField])) map.set(pk, pk)
          reecrites++
        } catch (e) {
          // Sans savepoint, une erreur avorte TOUTE la transaction Postgres
          // (25P02) et les upserts suivants échouaient en silence → faux
          // succès (audit 2026-07 #50). On rétablit l'état et on continue.
          await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT sp_ref").catch(() => {})
          const nomPris = e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002"
          if (nomPris && proprietaire && row[proprietaire] === userId) {
            aReprendre.add(row)
            continue
          }
          // Le message de Prisma commence par une ligne vide.
          const motif = (e as Error).message.split("\n").find((ligne) => ligne.trim())?.trim() ?? "écriture refusée"
          warnings.push(`Référentiel ${meta.name} #${String(pk)} ignoré : ${motif}`)
        }
      }

      // Les fiches du compte d'abord : elles gardent leur nom, un homonyme est renommé.
      const duCompte = (row: Row) => !!proprietaire && row[proprietaire] === payload?.sourceUserId
      const restantes = lignes.filter((row) => !reecriture.has(row) || aCopier.has(row[pkField]) || aReprendre.has(row))
      const rows = [...restantes.filter(duCompte), ...restantes.filter((row) => !duCompte(row))]
      let recreees = 0
      if (rows.length > 0) {
        // idMap identité, mais SEULEMENT pour les clés réellement présentes sur
        // la cible.
        //
        // L'identité était posée pour toutes les lignes du fichier, y compris
        // celles que cet import ne recrée pas : une culture rattachée à un ITP
        // personnel voyait donc sa FK « résolue » vers un identifiant inexistant,
        // violait la clé étrangère et était ABANDONNÉE, avec un simple warning
        // noyé dans le rapport. Une sauvegarde complète réimportée perdait ainsi
        // en silence toutes les cultures appuyées sur un itinéraire perso. Les
        // clés absentes de la map partent en `deferredForRow` : la culture est
        // créée sans itinéraire, ce qui est récupérable, au lieu d'être perdue.
        const pks = rows
          .map((row) => row[pkField])
          .filter((pk) => pk !== null && pk !== undefined)
        if (pks.length > 0) {
          const delegue = (tx as unknown as Record<string, { findMany: (args: unknown) => Promise<Row[]> }>)[
            meta.delegate
          ]
          // Présentes ET visibles par le compte : une référence du fichier ne rattache
          // jamais une ligne du compte à l'entrée privée d'un autre (son contenu sortirait
          // ensuite embarqué dans les lectures métier). Même règle que l'export ; l'entrée
          // privée d'autrui est traitée comme absente, sans révéler qu'elle existe.
          const visibilite = visibiliteModele(meta, userId)
          const presentes = await delegue.findMany({
            where: visibilite ? { AND: [{ [pkField]: { in: pks } }, visibilite] } : { [pkField]: { in: pks } },
            select: { [pkField]: true },
          })
          for (const ligne of presentes) {
            const pk = ligne[pkField]
            if (!aCopier.has(pk)) map.set(pk, pk)
          }
          const cibles = new Set(map.values())
          // FB-GJLDGZ : les entrées PERSONNELLES du fichier qui ne sont pas
          // visibles ici (compte vierge de la même instance, autre instance)
          // sont recréées pour ce compte, privées et sous un nouvel identifiant.
          // Sans cela, toute ligne qui en dépend par une référence obligatoire
          // (culture, récolte, stock, animal) rendait la restauration impossible.
          if (proprietaire) {
            const ecritures = delegue as unknown as Parameters<typeof recreerReferentielPersonnel>[0]["delegue"]
            for (const row of rows) {
              const ancien = row[pkField]
              if (ancien === null || ancien === undefined || map.has(ancien)) continue
              // Une fiche officielle absente n'est pas recréée, sauf celle d'une espèce copiée,
              // celle dont un autre membre a repris l'identifiant, ou un fertilisant que les
              // données citent : sa référence est obligatoire, la fertilisation serait perdue.
              const citeeObligatoire = OFFICIELS_RECREES_SI_CITES.has(meta.name) && !!utiles?.has(ancien)
              if ((row[proprietaire] === null || row[proprietaire] === undefined) && !aCopier.has(ancien) && !dUnAutre.has(`${meta.name}:${String(ancien)}`) && !citeeObligatoire) continue
              // Seulement ce qui sert au compte : ses propres entrées et celles que
              // ses données utilisent. Le reste du catalogue partagé de l'instance
              // d'origine, embarqué par l'export, n'est pas recopié.
              if (!utiles?.has(ancien)) continue
              if (referentielsRecrees >= PLAFOND_REFERENTIELS_RECREES) {
                if (referentielsRecrees === PLAFOND_REFERENTIELS_RECREES) {
                  referentielsRecrees++
                  warnings.push(`Plus de ${PLAFOND_REFERENTIELS_RECREES} entrées personnelles de référentiel dans ce fichier : les suivantes ne sont pas recréées.`)
                }
                continue
              }
              const donnees = buildScalarData(meta, row)
              // La base vide la plantation d'un semis direct (`itp_dates_consistency`) : la vider
              // ici aussi, sinon la copie d'une restauration précédente n'est pas reconnue.
              if (meta.name === "ITP" && donnees.semainePlantation != null) {
                // eslint-disable-next-line no-restricted-syntax -- Identifiant technique exact du modèle Prisma.
                const especeId = idMap.get("Espece")?.get(row.especeId)
                const espece = especeId ? await tx.espece.findUnique({ where: { id: String(especeId) }, select: { typeCultureSemis: true } }) : null
                if (espece?.typeCultureSemis === "semis_direct") donnees.semainePlantation = null
              }
              const copie = await ecrireReferentiel(meta.name, ancien, () => recreerReferentielPersonnel({
                modele: meta.name,
                delegue: ecritures,
                pkField,
                donnees,
                proprietaire,
                utilisateurCible: userId,
                relations: meta.rels,
                resoudre: (modeleCible, ancienId) => idMap.get(modeleCible)?.get(ancienId),
                estDuCompte: (modeleCible, id) => copiesDuCompte.get(modeleCible)?.has(id) ?? false,
                dejaPrise: (id) => cibles.has(id),
              }))
              if (!copie) continue
              map.set(ancien, copie.id)
              cibles.add(copie.id)
              const copies = copiesDuCompte.get(meta.name) ?? copiesDuCompte.set(meta.name, new Set()).get(meta.name)!
              copies.add(copie.id)
              if (!copie.reprise) { recreees++; referentielsRecrees++ }
              if (copie.reprisePeriode) {
                warnings.push(`${meta.name} : « ${String(row.nom ?? "").slice(0, 80)} » occupe la même période qu'un itinéraire déjà présent sur ce compte pour cette espèce ; cet itinéraire existant est repris.`)
              }
              if (copie.renomme) {
                warnings.push(`${meta.name} : « ${String(row.nom ?? "").slice(0, 80)} » existe déjà sur cette instance ; votre copie est restaurée sous le nom « ${copie.renomme.slice(0, 100)} ».`)
              }
            }
          }
          // Seulement ce que les données utilisent : une fiche citée par rien ne manque à rien.
          const manquantes = pks.filter((pk) => !map.has(pk) && utiles?.has(pk)).length
          if (manquantes > 0) {
            warnings.push(
              `${meta.name} : ${manquantes} référence(s) du fichier n'existent pas sur cette instance. Les lignes qui en dépendaient sont créées sans cette référence plutôt que perdues.`
            )
          }
        }
        skipped[meta.name] = rows.length - recreees
      }
      if (opts.isAdmin || recreees > 0) imported[meta.name] = reecrites + recreees
    }

    // 2) OWNED + CHILD — ordre topologique, remap PK entières, FK réécrites.
    const dynamicModels = [...manifest.values()].filter(
      (m) => m.klass === "owned" || m.klass === "child",
    )
    const ordered = topoOrder(manifest, dynamicModels)

    // La fiche de l'exploitation est reprise de la sauvegarde : l'historique du
    // régime de TVA la suit ENTIER. Une période du compte cible, absente du
    // fichier, contredirait sinon le régime de la fiche restaurée.
    if ((data.Exploitation ?? []).length) await tx.regimeTvaPeriode.deleteMany({ where: { userId } })

    for (const meta of ordered) {
      if (!meta.pkField) continue
      // Sécurité (contre-relecture du 2026-11-26) : même règle qu'à l'export.
      // Un modèle sans propriétaire ne s'importe que rattaché à une donnée du
      // compte. Sans lien possible vers un modèle transporté (autorisation
      // d'impersonation, détails de référentiels partagés, erreurs d'API…),
      // l'export n'en produit jamais : un fichier qui en contient est forgé,
      // et ses lignes s'écrivaient telles quelles.
      const liensProprietaires = meta.rels.filter((r) => {
        const cible = manifest.get(r.targetModel)?.klass
        return r.targetModel !== meta.name && (cible === "owned" || cible === "child")
      })
      if (meta.klass === "child" && liensProprietaires.length === 0) {
        const nombre = (data[meta.name] ?? []).length
        if (nombre) {
          skipped[meta.name] = nombre
          warnings.push(`${nombre} ligne(s) « ${meta.name} » ignorée(s) : ce type de donnée n'appartient à aucun compte.`)
        }
        continue
      }
      const rows = [...(data[meta.name] ?? [])]
      if (meta.name === 'MouvementStockCommercial') rows.sort((a, b) => Number(!!a.origineRetourId) - Number(!!b.origineRetourId))
      const map = ensureMap(meta.name)
      await rattacherCatalogueCommun(meta, (args) => delegue(tx, meta.delegate).findMany(args), map)
      const horsRelation = [...(LIENS_HORS_RELATION[meta.name] ?? []), ...(REFERENTIELS_HORS_RELATION[meta.name] ?? [])]
      const restantes = await LignesRestantes.lire({
        modele: meta,
        delegue: delegue(tx, meta.delegate),
        userId,
        parents: liensProprietaires.map((r) => ({ fkField: r.fkField, ids: restes.get(r.targetModel)?.reprises ?? [] })),
        liens: new Map(meta.rels.map((r) => [r.fkField, restes.get(r.targetModel)])),
        liensSansCle: new Map(horsRelation.map((r) => [r.fkField, restes.get(r.targetModel)])),
        nouvelId: (champ, ancien) => idMap.get(horsRelation.find((r) => r.fkField === champ)?.targetModel ?? "")?.get(ancien),
        fichier: rows,
        memeCompte,
        inutile: meta.name === 'MesureCapteur',
      })
      restes.set(meta.name, restantes)
      let count = 0
      let skip = 0
      // Brut des capteurs : inséré par lots, pas ligne par ligne (trois
      // allers-retours par ligne dans une transaction de 120 s). Aucune table
      // ne le référence : ni id à reporter, ni patch différé.
      const lot: Row[] = []
      const viderLot = async () => {
        const lignes = lot.splice(0)
        if (!lignes.length) return
        try {
          await tx.$executeRawUnsafe("SAVEPOINT sp_lot")
          const { count: crees } = await delegue(tx, meta.delegate).createMany({ data: lignes, skipDuplicates: true })
          await tx.$executeRawUnsafe("RELEASE SAVEPOINT sp_lot")
          count += crees
          skip += lignes.length - crees
        } catch (e) {
          await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT sp_lot").catch(() => {})
          skip += lignes.length
          warnings.push(`${meta.name} : ${lignes.length} ligne(s) ignorée(s) (${(e as Error).message.split("\n")[0]})`)
        }
      }

      interface Suite { row: Row; oldPk: unknown; differes: { fkField: string; targetModel: string; oldValue: unknown }[] }
      const pkField = meta.pkField
      const noter = (newPk: unknown, { row, oldPk, differes }: Suite) => {
        if (oldPk !== null && oldPk !== undefined) map.set(oldPk, newPk)
        count++
        if (['LigneFacture', 'LigneDocumentCommercial', 'MouvementStockCommercial'].includes(meta.name) && typeof row.articleStockType === 'string' && typeof row.articleStockId === 'string' && MODELES_STOCK_COMMERCIAL[row.articleStockType]) {
          referencesStock.push({ delegate: meta.delegate, pkField, newPk, type: row.articleStockType, oldId: row.articleStockId })
        }
        for (const d of differes) pending.push({ delegate: meta.delegate, pkField, newPk, ...d })
      }
      // Savepoint par ligne : sinon la 1re erreur avorte toute la
      // transaction et les créations suivantes échouent en silence tandis
      // que la fonction renvoyait quand même « N importés » (audit #50).
      const isoler = async (ecriture: () => Promise<void>) => {
        try {
          await tx.$executeRawUnsafe("SAVEPOINT sp_row")
          await ecriture()
          await tx.$executeRawUnsafe("RELEASE SAVEPOINT sp_row")
        } catch (e) {
          await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT sp_row").catch(() => {})
          skip++
          warnings.push(`${meta.name} : une ligne ignorée (${(e as Error).message.split("\n")[0]})`)
        }
      }
      const parLots = new EcritureParLots<Suite>({
        tx,
        delegue: delegue(tx, meta.delegate),
        modele: { name: meta.name, pkField, pkType: meta.pkType },
        versSoi: [...meta.rels, ...horsRelation].filter((r) => r.targetModel === meta.name).map((r) => r.fkField),
        actif: rows.length >= SEUIL_LOTS && restantes.vide,
        uneSeule: (donnees, suite) => isoler(async () => noter((await delegue(tx, meta.delegate).create({ data: donnees }))[pkField], suite)),
        ecrite: noter,
      })

      const identifiant = meta.pkType === "String" ? await identifiantsAEcrire(delegue(tx, meta.delegate), pkField, rows) : (ancien: unknown) => ancien
      for (const row of rows) {
        await parLots.avant(row)
        // Une ligne sans propriétaire doit citer au moins une donnée du compte.
        if (meta.klass === "child" && !liensProprietaires.some((r) => row[r.fkField] !== null && row[r.fkField] !== undefined)) {
          skip++
          continue
        }
        const oldPk = coerceValue(row[meta.pkField], meta.pkType)
        const createData = buildScalarData(meta, row)
        // Connexion Stripe : arrive inactive, sans jeton ni bail. Nouvel id
        // (revue du 2026-10-30) : sur la même instance, la source peut encore
        // exister ; l'unicité par exploitation et l'index partiel `WHERE actif`
        // laissent coexister cette ligne inactive, l'id d'origine non. Les
        // comptes bancaires suivent le nouvel id par idMap.
        if (meta.name === 'ConnexionStripe') {
          Object.assign(createData, { jetonChiffre: '', actif: false, verrouSynchroJusqua: null })
          delete createData[meta.pkField]
        }
        if (['CibleReglement', 'AffectationElevage', 'DateAttendue'].includes(meta.name) || (meta.name === 'OccurrencePrevision' && row.cle)) createData.cle = 'transfert:' + String(row.id)
        // Fuseau recopié dans `AT TIME ZONE` par l'agrégation nocturne : seule
        // la liste fermée de l'écran est acceptée, comme par la route du connecteur.
        if (meta.name === 'ConnecteurCapteurs' && !FUSEAUX_PROPOSES.includes(String(createData.fuseau))) {
          if (createData.fuseau !== undefined) {
            warnings.push(`Connecteur de capteurs « ${String(row.nom ?? '').slice(0, 80)} » : fuseau « ${String(createData.fuseau).slice(0, 64)} » inconnu, remplacé par ${FUSEAU_PAR_DEFAUT}. Corrigez-le si besoin dans Paramètres > Capteurs.`)
          }
          createData.fuseau = FUSEAU_PAR_DEFAUT
        }
        // PK : on retire l'entière (autoincrement) ; on garde la string (cuid), sauf prise.
        if (meta.pkIsInteger) {
          delete createData[meta.pkField]
        } else if (createData[meta.pkField] !== undefined) {
          createData[meta.pkField] = identifiant(createData[meta.pkField])
        }

        // userId → utilisateur cible
        if (meta.hasUserId) {
          createData.userId = userId
        }

        // Les références polymorphes de stock ne doivent jamais garder un ID numérique de l'instance source.
        if (['LigneFacture', 'LigneDocumentCommercial', 'MouvementStockCommercial'].includes(meta.name) && MODELES_STOCK_COMMERCIAL[String(row.articleStockType)]) {
          createData.articleStockId = meta.name === 'MouvementStockCommercial' ? `archive:${row.articleStockId}` : null
          if (meta.name !== 'MouvementStockCommercial') createData.articleStockType = null
        }
        const citee = PIECES_CITEES_A_LA_CREATION[meta.name]
        if (citee) {
          const nouveau = idMap.get(citee.cibles[String(row[citee.type])])?.get(row[citee.champ])
          if (nouveau !== undefined) createData[citee.champ] = nouveau
        }
        // Résolution des FK. Les FK différées (référence en avant / cycle /
        // auto-référence) sont mises à null puis reconnectées en 2e passage.
        const deferredForRow: { fkField: string; targetModel: string; oldValue: unknown }[] = []
        // Colonnes que la sauvegarde ne sait pas remplir : une ligne conservée y garde sa valeur.
        const liensNonResolus = new Set<string>()
        let unresolvedRequired = false

        for (const rel of meta.rels) {
          if (rel.fkField === "userId") continue
          const oldVal = createData[rel.fkField]
          if (oldVal === null || oldVal === undefined) continue

          const targetMeta = manifest.get(rel.targetModel)

          // Cible non migrée (exclue, ou référentiel à PK composite) → null
          if (!targetMeta || targetMeta.klass === "excluded") {
            liensNonResolus.add(rel.fkField)
            if (rel.nullable) createData[rel.fkField] = null
            else unresolvedRequired = true
            continue
          }

          const targetMap = idMap.get(rel.targetModel)
          if (targetMap && targetMap.has(oldVal)) {
            createData[rel.fkField] = targetMap.get(oldVal)
          } else if (rel.nullable) {
            // référence pas encore connue → null maintenant, patch ensuite
            createData[rel.fkField] = null
            liensNonResolus.add(rel.fkField)
            deferredForRow.push({ fkField: rel.fkField, targetModel: rel.targetModel, oldValue: oldVal })
          } else {
            unresolvedRequired = true
          }
        }

        if (unresolvedRequired) {
          skip++
          continue
        }

        // Même remappage qu'une clé étrangère : rien ne garantit que la facture
        // et le client soient importés avant la vente, d'où le second passage.
        for (const rel of LIENS_HORS_RELATION[meta.name] ?? []) {
          const ancien = createData[rel.fkField]
          if (ancien === null || ancien === undefined) continue
          const nouveau = idMap.get(rel.targetModel)?.get(ancien)
          createData[rel.fkField] = nouveau ?? null
          if (nouveau === undefined) liensNonResolus.add(rel.fkField)
          if (nouveau === undefined) deferredForRow.push({ fkField: rel.fkField, targetModel: rel.targetModel, oldValue: ancien })
        }

        // Colonnes d'identifiant sans relation Prisma qui visent un référentiel.
        for (const rel of REFERENTIELS_HORS_RELATION[meta.name] ?? []) {
          const ancien = createData[rel.fkField]
          if (ancien !== null && ancien !== undefined) createData[rel.fkField] = idMap.get(rel.targetModel)?.get(ancien) ?? null
        }
        // Composition d'une ration : ses aliments suivent les copies recréées.
        if (meta.name === "PlanRation") {
          const { composition, nonResolus } = remapperCompositionRation(createData.composition, (ancien) => idMap.get("Aliment")?.get(ancien))
          createData.composition = composition
          if (nonResolus) warnings.push(`Ration « ${String(row.nom ?? "").slice(0, 80)} » : ${nonResolus} aliment(s) indisponible(s) sur ce compte, à choisir de nouveau.`)
        }

        // La sortie d'un lot par une consommation porte l'identifiant de cette
        // consommation dans sa clé (`sortie-lots.ts`). Renumérotée ici, l'ancienne
        // clé désignerait une autre sortie : annuler l'une rendrait le stock de l'autre.
        if (meta.name === 'MouvementStockCommercial' && typeof createData.cleIdempotence === 'string') {
          createData.cleIdempotence = createData.cleIdempotence.replace(/^consommation:(\d+):/, (cle, ancien) => {
            const sortie = idMap.get('Consommation')?.get(Number(ancien))
            return sortie === undefined ? cle : `consommation:${String(sortie)}:`
          })
        }

        if (meta.name === 'MesureCapteur') {
          lot.push(createData)
          if (lot.length >= LOT_IMPORT_MESURES) await viderLot()
          continue
        }

        const suite = { row, oldPk, differes: deferredForRow }
        const existante = restantes.prendre(oldPk, createData)
        if (!existante) {
          await parLots.ajouter(createData, suite)
          continue
        }
        // Ligne que le compte porte encore : elle garde son identifiant.
        const newPk = existante[pkField]
        const { aEcrire, gardee } = restantes.ecarts(existante, createData)
        for (const champ of liensNonResolus) delete aEcrire[champ]
        if (gardee) conservees.set(meta.name, (conservees.get(meta.name) ?? 0) + 1)
        if (resteTelleQuelle(meta.name)) {
          if (oldPk !== null && oldPk !== undefined) map.set(oldPk, newPk)
          skip++
          continue
        }
        await isoler(async () => {
          if (Object.keys(aEcrire).length > 0) {
            const version = MODELES_A_VERSION_DE_FICHE.has(meta.name) ? { version: { increment: 1 } } : {}
            await reecrireLigne(delegue(tx, meta.delegate), meta, existante, { ...aEcrire, ...version })
          }
          noter(newPk, suite)
        })
      }

      await parLots.vider()
      await viderLot()

      imported[meta.name] = count
      if (skip) skipped[meta.name] = skip
    }

    // 3) Patches différés (FK en avant / cycles)
    for (const p of pending) {
      const targetMap = idMap.get(p.targetModel)
      const newFk = targetMap?.get(p.oldValue)
      if (newFk === undefined) continue // cible jamais importée → reste null
      try {
        await tx.$executeRawUnsafe("SAVEPOINT sp_patch")
        await delegue(tx, p.delegate).update({
          where: { [p.pkField]: p.newPk },
          data: { [p.fkField]: newFk },
        })
        await tx.$executeRawUnsafe("RELEASE SAVEPOINT sp_patch")
      } catch {
        /* ligne disparue / contrainte : on laisse la FK à null (savepoint) */
        await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT sp_patch").catch(() => {})
      }
    }
    for (const reference of referencesStock) {
      const cible = MODELES_STOCK_COMMERCIAL[reference.type]
      const typeSource = manifest.get(cible)?.pkType
      const sourceId = typeSource === "Int" ? Number(reference.oldId) : coerceValue(reference.oldId, typeSource ?? "String")
      const nouveau = idMap.get(cible)?.get(sourceId)
      if (nouveau !== undefined) await delegue(tx, reference.delegate).update({ where: { [reference.pkField]: reference.newPk }, data: { articleStockType: reference.type, articleStockId: String(nouveau) } })
    }
    // Les clés du journal de règlements désignent des pièces polymorphes.
    // Leurs identifiants suivent les pièces remappées sur l'instance cible.
    const sourcesReglements: Record<string, string> = {
      // eslint-disable-next-line no-restricted-syntax -- Identifiant technique exact du modèle Prisma.
      vente_produit: 'VenteProduit', recolte: 'Recolte', recolte_arbre: 'RecolteArbre',
      production_bois: 'ProductionBois', abattage: 'Abattage', achat_animal: 'LotAnimaux',
      achat_animal_individuel: 'Animal', consommation_aliment: 'ConsommationAliment',
      soin_animal: 'SoinAnimal', fertilisation: 'Fertilisation', intervention: 'Intervention',
      intervention_travail: 'Intervention',
      campagne_plantation: 'CampagnePlantation', operation_arbre: 'OperationArbre',
      emprunt_interets: 'EcheanceEmprunt', emprunt_assurance: 'EcheanceEmprunt',
    }
    const miroirsRemappes: { delegate: string; pk: unknown; sourceId: unknown }[] = []
    for (const nom of ['VenteManuelle', 'DepenseManuelle']) {
      for (const row of data[nom] ?? []) {
        if (!row.auto || row.sourceId == null) continue
        const pk = idMap.get(nom)?.get(row.id)
        const sourceId = idMap.get(sourcesReglements[String(row.sourceType)])?.get(row.sourceId)
        if (pk !== undefined && sourceId !== undefined) miroirsRemappes.push({ delegate: delegateName(nom), pk, sourceId })
      }
    }
    // Libérer les anciennes clés avant d'appliquer une permutation d'IDs.
    for (const m of miroirsRemappes) await delegue(tx, m.delegate).update({ where: { id: m.pk }, data: { sourceId: null } })
    for (const m of miroirsRemappes) await delegue(tx, m.delegate).update({ where: { id: m.pk }, data: { sourceId: m.sourceId } })
    // Une décision de l'Économie de l'élevage suit sa vente ou sa dépense ; sans elle, elle
    // tomberait sur la pièce qui prend l'ancien numéro. Les autres clés gardent leur repère.
    const piecesAffectees: Record<string, string> = { vente_produit: 'VenteProduit', abattage: 'Abattage', vente: 'VenteManuelle', ligne_facture: 'LigneFacture', facture: 'Facture', depense: 'DepenseManuelle', bien: 'Immobilisation', 'bien-sorti': 'Immobilisation' }
    for (const row of data.AffectationElevage ?? []) {
      const pk = idMap.get('AffectationElevage')?.get(row.id), [type, ancien, ...suite] = String(row.cle).split(':')
      if (pk === undefined) continue
      const nouveau = Object.hasOwn(piecesAffectees, type) ? idMap.get(piecesAffectees[type])?.get(Number(ancien)) : ancien
      if (nouveau === undefined) await tx.affectationElevage.deleteMany({ where: { id: String(pk), userId } })
      else await delegue(tx, 'affectationElevage').update({ where: { id: pk }, data: { cle: [type, nouveau, ...suite].join(':') } })
    }
    const piecesDossiers = new Map((data.DossierReglement ?? []).map((d) => [d.id, String(d.referencePiece)]))
    const PREFIXES_CLES: Record<string, string> = { Facture: 'facture:', VenteManuelle: 'vente:manuel:', DepenseManuelle: 'depense:manuel:', Emprunt: 'emprunt:', EcheanceEmprunt: 'echeance-emprunt:', OperationBancaire: 'operation:' }
    /** Clé et référence d'une pièce réglée ou attendue, sous ses nouveaux numéros. */
    const suivrePiece = (row: Record<string, unknown>) => {
      const type = String(row.type), ancienneCle = String(row.cle)
      let reference = idMap.get(type)?.get(type === 'OperationBancaire' ? String(row.reference) : Number(row.reference))
      let cle = ancienneCle
      if (ancienneCle.startsWith('[')) {
        const [nature, source, mode, ancienId] = JSON.parse(ancienneCle) as string[]
        const nouveauId = mode === 'id' ? idMap.get(sourcesReglements[source])?.get(Number(ancienId)) : undefined
        cle = JSON.stringify([nature, source, mode, String(nouveauId ?? ancienId)])
        if (reference === undefined && ['VenteManuelle', 'DepenseManuelle'].includes(type)) {
          const miroir = (data[type] ?? []).find((m) => m.auto && m.sourceType === source && String(mode === 'ref' ? m.sourceRef : m.sourceId) === ancienId)
          if (miroir) reference = idMap.get(type)?.get(miroir.id)
        }
      } else if (reference !== undefined && PREFIXES_CLES[type]) {
        cle = PREFIXES_CLES[type] + reference
      }
      return { type, ancienneCle, cle, reference }
    }
    // Une prévision et une date attendue suivent leur pièce ; sans elle, elles tomberaient sur celle qui prend l'ancien numéro.
    for (const modele of ['OccurrencePrevision', 'DateAttendue']) for (const row of data[modele] ?? []) {
      const pk = idMap.get(modele)?.get(row.id)
      if (pk === undefined || !row.cle) continue
      const { cle, reference } = suivrePiece(row)
      if (reference === undefined) await delegue(tx, delegateName(modele)).delete({ where: { id: pk } })
      else await delegue(tx, delegateName(modele)).update({ where: { id: pk }, data: { cle, reference: String(reference) } })
    }
    for (const row of data.CibleReglement ?? []) {
      const pk = idMap.get('CibleReglement')?.get(row.id)
      if (pk === undefined) continue
      const { type, ancienneCle, cle, reference } = suivrePiece(row)
      await delegue(tx, 'cibleReglement').update({ where: { id: pk }, data: { cle, ...(reference !== undefined ? { reference: String(reference) } : {}) } })
      // Sans pièce saisie, le dossier porte le numéro de sa vente ou de sa dépense : il suit le nouveau.
      const ancienne = { cle: ancienneCle, type, reference: String(row.reference) }
      if (reference !== undefined && pieceDuDossier({ referencePiece: piecesDossiers.get(row.dossierId) ?? "", cibles: [ancienne] }) === numeroSansPiece(ancienneCle, ancienne.reference))
        await tx.dossierReglement.updateMany({ where: { userId, cibles: { some: { id: String(pk) } } }, data: { referencePiece: numeroSansPiece(cle, String(reference)) } })
    }
    // Les pièces d'un prêt portent son numéro : charges d'intérêts et d'assurance, règlements de ses échéances.
    const pieceDuPret = (ancienne: unknown) => {
      const lu = typeof ancienne === 'string' ? /^EMP-(\d+)$/.exec(ancienne) : null, pk = lu ? idMap.get('Emprunt')?.get(Number(lu[1])) : undefined
      return pk === undefined ? null : `EMP-${pk}`
    }
    for (const row of data.DepenseManuelle ?? []) {
      const pk = idMap.get('DepenseManuelle')?.get(row.id), piece = String(row.sourceType ?? '').startsWith('emprunt_') ? pieceDuPret(row.numeroPiece) : null
      if (pk !== undefined && piece) await delegue(tx, 'depenseManuelle').update({ where: { id: pk }, data: { numeroPiece: piece } })
    }
    const dossiersDePret = new Set((data.CibleReglement ?? []).filter((c) => c.type === 'Emprunt' || c.type === 'EcheanceEmprunt' || String(c.cle).includes('"emprunt_')).map((c) => c.dossierId))
    for (const row of data.DossierReglement ?? []) {
      const pk = idMap.get('DossierReglement')?.get(row.id), piece = dossiersDePret.has(row.id) ? pieceDuPret(row.referencePiece) : null
      if (pk !== undefined && piece) await delegue(tx, 'dossierReglement').update({ where: { id: pk }, data: { referencePiece: piece } })
    }
    // Lignes gardées avec leurs propres valeurs : la culture ou la planche qu'elles
    // citent est revenue sous un nouveau numéro.
    for (const [modele, restantes] of restes) {
      const meta = manifest.get(modele)
      if (!meta?.pkField) continue
      const { lignes, perdus } = restantes.liensARenouer()
      for (const { pk, data: liens } of lignes) await delegue(tx, meta.delegate).update({ where: { [meta.pkField]: pk }, data: liens })
      if (perdus) warnings.push(avertissementLiensPerdus(perdus))
    }
    // Une seule station active, comme à l'écran : celle de la sauvegarde.
    const stationsActives = (data.StationMeteo ?? []).filter((station) => station.active === true).flatMap((station) => idMap.get("StationMeteo")?.get(station.id) ?? []) as string[]
    if (stationsActives.length) await tx.stationMeteo.updateMany({ where: { userId, active: true, id: { notIn: stationsActives } }, data: { active: false } })
    for (const [modele, nombre] of conservees) warnings.push(avertissementConservees(modele, nombre))

    // Revue Codex du 2026-11-12 (CAP-01) : une journée d'agrégat restaurée
    // sans aucune mesure brute ce jour-là devient une part archivée. Une
    // mesure tardive de ce jour la complète au lieu de la remplacer par le
    // calcul de son seul brut (`src/lib/capteurs/agregats.ts`).
    const journeesArchivees = await marquerAgregatsSansBrut(tx, userId)
    if (journeesArchivees) {
      const pl = journeesArchivees > 1
      warnings.push(`${journeesArchivees} journée${pl ? "s" : ""} d'agrégats restaurée${pl ? "s" : ""} sans ${pl ? "leurs" : "ses"} mesures brutes : minimum, maximum, moyenne et nombre sont conservés tels quels ; une mesure arrivée en retard pour ${pl ? "ces jours" : "ce jour"} s'y ajoute sans les remplacer.`)
    }

    // Ancien export : l'origine d'un écartement de traite (`ecarteManuel`) n'y
    // figure pas. Une traite écartée qu'aucun soin importé ne couvre l'a été à
    // la main ; sans cette reprise, le premier soin voisin la remettait dans le
    // lait utilisable.
    const traitesSansOrigine = (data.CollecteLait ?? [])
      .filter((row) => row.ecarteAttente === true && row.ecarteManuel === undefined)
      .flatMap((row) => {
        const id = idMap.get('CollecteLait')?.get(row.id)
        return typeof id === 'string' ? [id] : []
      })
    const traitesManuelles = await marquerEcartementsManuels(tx, userId, traitesSansOrigine)
    if (traitesManuelles) {
      const pl = traitesManuelles > 1
      warnings.push(`${traitesManuelles} traite${pl ? "s" : ""} écartée${pl ? "s" : ""} sans soin correspondant : reprise${pl ? "s" : ""} comme écartée${pl ? "s" : ""} à la main.`)
    }

    // Même reprise pour l'origine d'une facture : le FEC s'y fie quand la vente
    // qui la portait est effacée.
    const facturesDeVente = facturesNeesDUneVente(data).flatMap((ancien) => {
      const id = idMap.get('Facture')?.get(ancien as number)
      return typeof id === 'number' ? [id] : []
    })
    if (facturesDeVente.length) await tx.facture.updateMany({ where: { userId, id: { in: facturesDeVente } }, data: { neeDUneVente: true } })

    // Sauvegarde d'avant les livraisons partielles : la commande y désigne son bon,
    // le bon ignore sa commande. Détaché, il laissait tout à livrer une seconde fois.
    await tx.$executeRaw`UPDATE documents_commerciaux d SET commande_id = c.id FROM commandes_clients c
      WHERE c.bon_id = d.id AND d.commande_id IS NULL AND c.user_id = ${userId} AND d.user_id = ${userId}`

    // Les exercices clos se verrouillent sur les écritures reprises ; une clôture prise en route ne se reprend pas.
    await tx.$executeRaw`DELETE FROM clotures_exercices WHERE user_id = ${userId} AND statut = 'en_cours'`
    await tx.$executeRaw`UPDATE clotures_exercices SET empreinte = gleba_empreinte_exercice(user_id, debut, fin) WHERE user_id = ${userId}`

    if (opts.dryRun) {
      throw new RollbackSignal("dry-run")
    }
  }

  try {
    await prisma.$transaction(runner, { timeout: 120_000 })
  } catch (e) {
    if (!(e instanceof RollbackSignal)) throw e
    warnings.push("Mode test : transaction annulée (aucune donnée écrite).")
  }

  const total = Object.values(imported).reduce((a, b) => a + b, 0)
  return { imported, skipped, total, warnings }
}

/** Construit l'objet de données scalaires (typage Date/Decimal géré). */
/**
 * Modèles dont `version` est la version de fiche (`src/lib/api/version-fiche.ts`).
 * Elle ne se restaure pas : la fiche recréée repart de zéro. Recopiée, une
 * version qui recule laisserait passer un formulaire resté ouvert, et un
 * fichier forgé portant le plus grand entier rendrait la fiche impossible à
 * enregistrer. D'autres modèles ont un champ `version` qui est une donnée.
 */
// eslint-disable-next-line no-restricted-syntax -- noms de modèles Prisma, sans accent par construction
const MODELES_A_VERSION_DE_FICHE = new Set("Culture Recolte Intervention ITP Espece Variete UserStockEspece Association Rotation Client Fournisseur DocumentCommercial Boutique CommandeBoutique Exploitation Arbre ObjetJardin LotArbres RecolteArbre ObservationSante ParcelleGeo Abattage VenteProduit ProductionOeuf ProductionRuche NaissanceAnimale Saillie PlanRation ReservationElevage ConsommationAliment SoinAnimal LotAnimaux Animal JustificatifAlimentElevage JustificatifEquarrissageElevage ProphylaxieElevage PreparationDocumentCirculation LieuDetentionElevage IntervenantElevage PedigreeElevage EspeceAnimale".split(" "))

function buildScalarData(meta: ModelMeta, row: Row): Row {
  const out: Row = {}
  for (const f of meta.scalarFields) {
    if (!(f.name in row)) continue
    if (f.name === "version" && MODELES_A_VERSION_DE_FICHE.has(meta.name)) continue
    const value = row[f.name]
    out[f.name] = f.isList && Array.isArray(value)
      ? value.map((v) => coerceValue(v, f.type))
      : coerceValue(value, f.type)
  }
  return out
}

/** Observabilité / tests : décrit la classification et l'ordre d'import. */
export function describeManifest() {
  const manifest = buildManifest()
  const byClass: Record<ModelClass, string[]> = {
    referential: [],
    owned: [],
    child: [],
    excluded: [],
  }
  for (const m of manifest.values()) byClass[m.klass].push(m.name)

  const dynamic = [...manifest.values()].filter(
    (m) => m.klass === "owned" || m.klass === "child",
  )
  const order = topoOrder(manifest, dynamic).map((m) => m.name)

  // Vérifie qu'aucun modèle n'apparaît avant un de ses parents (hors auto-réf
  // et hors cycles, qui sont gérés par patch différé).
  const pos = new Map(order.map((n, i) => [n, i]))
  const violations: string[] = []
  for (const m of dynamic) {
    for (const r of m.rels) {
      const t = manifest.get(r.targetModel)
      if (!t || (t.klass !== "owned" && t.klass !== "child")) continue
      if (r.targetModel === m.name) continue // auto-référence → patch différé
      if ((pos.get(r.targetModel) ?? 0) > (pos.get(m.name) ?? 0)) {
        violations.push(`${m.name} avant ${r.targetModel} (${r.fkField})`)
      }
    }
  }
  // Champs copiés par modèle : le test de couverture y cherche tout champ
  // scalaire ou énuméré du schéma (un champ oublié se perd à la restauration).
  const champs: Record<string, string[]> = {}
  for (const m of manifest.values()) champs[m.name] = m.scalarFields.map((f) => f.name)
  return { byClass, order, violations, champs }
}

/** Validation légère d'un payload d'import. */
export function isValidExportPayload(x: unknown): x is ExportResult {
  if (!x || typeof x !== "object") return false
  const o = x as Record<string, unknown>
  return typeof o.format === "string" && !!o.data && typeof o.data === "object"
}
