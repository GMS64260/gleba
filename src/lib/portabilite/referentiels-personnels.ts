/* eslint-disable no-restricted-syntax -- Identifiants techniques exacts des modèles Prisma. */
/**
 * Restauration d'un compte : recréation des référentiels PERSONNELS du fichier.
 *
 * Une espèce, une variété, un itinéraire, une espèce animale, une race, un
 * aliment, un porte-greffe ou une essence créés par l'utilisateur vivent dans
 * les tables de référentiel, avec un propriétaire. Une restauration par un
 * compte ordinaire ne savait que les RETROUVER par identifiant : sur un compte
 * vierge (autre compte de la même instance, ou autre instance) elles sont
 * invisibles ou absentes, et toute culture, récolte, stock ou animal qui en
 * dépend rendait la restauration impossible (FB-GJLDGZ).
 *
 * Règles :
 * - seules les lignes que le fichier marque personnelles sont recréées, jamais
 *   une entrée officielle absente de l'instance ; la variété ou la race
 *   officielle d'une espèce recréée la suit, en copie du compte ;
 * - la copie appartient au compte cible, n'est jamais partagée, reçoit un
 *   nouvel identifiant : l'entrée privée d'un autre compte n'est ni lue, ni
 *   réutilisée, ni modifiée ;
 * - une entrée du compte cible portant déjà le même nom est reprise plutôt que
 *   doublée, sauf si une autre entrée du fichier l'occupe : deux espèces du même
 *   nom, la sienne et celle d'un autre membre, restent deux espèces ;
 * - ce qui relève de la modération ou du catalogue officiel (provenance,
 *   statut de validation, partage, variété « Non spécifiée » d'une espèce
 *   d'autrui) est remis à sa valeur « personnel » ;
 * - la clé de dédoublonnage est recalculée depuis le nom, jamais lue du fichier ;
 * - seules les entrées utiles au compte sont recréées (les siennes et celles
 *   que ses données référencent), pas tout le catalogue partagé d'une instance.
 */

import { normalizeReferentielKey, normalizeVarieteName } from "@/lib/normalize"
import { PROPRIETAIRE_COMMUNAUTE } from "@/lib/referentiel-communaute"

type Ligne = Record<string, unknown>

export type ChampProprietaire = "userId" | "ownerUserId"

export interface RelationReferentiel {
  fkField: string
  targetModel: string
  nullable: boolean
}

interface DelegueReferentiel {
  findFirst: (args: { where: Ligne; select?: Ligne }) => Promise<Ligne | null>
  count: (args: { where: Ligne }) => Promise<number>
  create: (args: { data: Ligne }) => Promise<Ligne>
}

/** Référentiels personnels sans partage à la communauté, et la colonne de leur propriétaire. */
const PROPRIETAIRE_PARTICULIER: Record<string, ChampProprietaire> = { Aliment: "ownerUserId", Fournisseur: "userId", Fertilisant: "userId" }

/** Champ du propriétaire d'un référentiel personnel, ou null s'il n'en a pas. */
export function champProprietaire(modele: string, estCommunautaire: boolean): ChampProprietaire | null {
  return PROPRIETAIRE_PARTICULIER[modele] ?? (estCommunautaire ? "userId" : null)
}

/**
 * Unicités portées par toute l'instance, tous comptes confondus : une entrée
 * privée d'un autre compte (souvent le compte d'origine, sur la même instance)
 * bloque le même nom. La copie est alors renommée.
 */
const UNICITES_INSTANCE: Record<string, string[]> = {
  PorteGreffe: ["nom"],
  RaceAnimale: ["especeAnimaleId", "nom"],
}

/** Champs qui limitent la recherche d'un homonyme (une variété se nomme dans son espèce). */
const PORTEE_HOMONYME: Record<string, string[]> = {
  Variete: ["especeId"],
  RaceAnimale: ["especeAnimaleId"],
}

/** Valeurs imposées à une copie personnelle, quoi que dise le fichier. */
const VALEURS_PERSONNELLES: Record<string, Ligne> = {
  ITP: { sourceRecordId: null, statutValidation: "personnel" },
  Aliment: { origine: "prive" },
}

let compteur = 0
/** Identifiant au format des `@default(cuid())` du schéma (« c » + 24 caractères base 36). */
function nouvelIdentifiantReferentiel(): string {
  const alea = new Uint8Array(12)
  globalThis.crypto.getRandomValues(alea)
  compteur = (compteur + 1) % 36 ** 4
  return "c" + Date.now().toString(36).padStart(8, "0").slice(-8)
    + compteur.toString(36).padStart(4, "0")
    + Array.from(alea, (octet) => (octet % 36).toString(36)).join("")
}

/** Clé de dédoublonnage recalculée depuis le nom, comme le font les routes de création. */
const CLE_DEPUIS_NOM: Partial<Record<string, (nom: string) => string>> = {
  Espece: normalizeReferentielKey,
  ITP: normalizeReferentielKey,
  Variete: normalizeVarieteName,
  Fournisseur: cleFicheDeFerme,
  Fertilisant: cleFicheDeFerme,
}

/** Un nom sans lettre ni chiffre (« - ») n'a pas de clé : son texte en tient lieu, l'index unique en exige une par fiche. */
function cleFicheDeFerme(nom: string): string {
  return normalizeReferentielKey(nom) || nom.trim().toLowerCase()
}

/**
 * Fiches du fichier, nommées. L'identifiant d'un fournisseur était son nom
 * jusqu'au 2026-12-29, celui d'un fertilisant jusqu'au 2026-12-31 : une
 * sauvegarde de cette époque n'en porte pas d'autre.
 */
function nommerFiches(lignes: readonly Ligne[]): Ligne[] {
  return lignes.map((ligne) => {
    const nom = typeof ligne.nom === "string" && ligne.nom.trim() ? ligne.nom : String(ligne.id ?? "")
    return { ...ligne, nom, nomNormalise: cleFicheDeFerme(nom) }
  })
}
export const nommerFournisseurs = nommerFiches
export const nommerFertilisants = nommerFiches

/**
 * Période d'un itinéraire : unique par auteur et par espèce (index
 * `itps_periode_unique_idx`). Un itinéraire du compte sur la même période est
 * repris, sinon la création violerait l'index et annulerait tout.
 */
const PERIODE_ITP = ["especeId", "semaineSemis", "semainePlantation", "semaineRecolte", "typePlanche"] as const

/** Plafond des entrées recréées par restauration (chacune coûte plusieurs requêtes). */
export const PLAFOND_REFERENTIELS_RECREES = 5000

const SUFFIXE = "restauré"
const ESSAIS_RENOMMAGE = 50

/**
 * Critères d'homonymie, du plus sûr au plus large : la clé de dédoublonnage,
 * puis le nom exact d'une entrée ancienne qui n'a pas de clé.
 */
function criteresHomonyme(modele: string, donnees: Ligne): Ligne[] {
  const criteres: Ligne[] = []
  const nom = typeof donnees.nom === "string" && donnees.nom ? donnees.nom : null
  if (typeof donnees.nomNormalise === "string" && donnees.nomNormalise) {
    criteres.push({ nomNormalise: donnees.nomNormalise })
    // La clé d'une variété, d'un fournisseur ou d'un fertilisant est obligatoire : aucune entrée ancienne sans clé à chercher.
    if (nom && modele !== "Variete" && modele !== "Fournisseur" && modele !== "Fertilisant") criteres.push({ nomNormalise: null, nom })
  } else if (nom) criteres.push({ nom })
  else if (typeof donnees.nomCommun === "string" && donnees.nomCommun) {
    criteres.push({ nomCommun: donnees.nomCommun, ...(typeof donnees.nomLatin === "string" ? { nomLatin: donnees.nomLatin } : {}) })
  }
  const portee = Object.fromEntries((PORTEE_HOMONYME[modele] ?? []).map((champ) => [champ, donnees[champ] ?? null]))
  return criteres.map((critere) => ({ ...critere, ...portee }))
}

export interface RecreationReferentiel {
  modele: string
  /** Délégué Prisma du modèle, pris sur la transaction de la restauration. */
  delegue: DelegueReferentiel
  pkField: string
  /** Ligne du fichier, scalaires déjà typés (dates, décimaux). */
  donnees: Ligne
  proprietaire: ChampProprietaire
  /** Compte qui restaure : seul propriétaire possible de la copie. */
  utilisateurCible: string
  relations: readonly RelationReferentiel[]
  /** Nouvel identifiant d'une référence déjà traitée, `undefined` si elle est indisponible. */
  resoudre: (modeleCible: string, ancienId: unknown) => unknown | undefined
  /** L'entrée (identifiant déjà résolu) est-elle une copie ou une reprise du compte cible ? */
  estDuCompte: (modeleCible: string, id: unknown) => boolean
  /** Une autre entrée du fichier correspond-elle déjà à celle-ci ? */
  dejaPrise: (id: unknown) => boolean
}

/**
 * Recrée (ou reprend) une entrée personnelle pour le compte cible.
 * Rend `null` quand une référence obligatoire de l'entrée est elle-même
 * indisponible : rien n'est écrit, la restauration décide de la suite.
 */
export async function recreerReferentielPersonnel(
  args: RecreationReferentiel
): Promise<{ id: unknown; reprise: boolean; renomme: string | null; reprisePeriode?: boolean } | null> {
  const { modele, delegue, pkField, proprietaire, utilisateurCible } = args
  const donnees: Ligne = { ...args.donnees }

  for (const rel of args.relations) {
    if (rel.fkField === proprietaire || rel.fkField === "userId" || rel.targetModel === "User") continue
    const ancien = donnees[rel.fkField]
    if (ancien === null || ancien === undefined) continue
    const nouveau = args.resoudre(rel.targetModel, ancien)
    if (nouveau !== undefined) donnees[rel.fkField] = nouveau
    else if (rel.nullable) donnees[rel.fkField] = null
    else return null
  }

  donnees[proprietaire] = utilisateurCible
  if ("partageCommunaute" in donnees) donnees.partageCommunaute = false
  Object.assign(donnees, VALEURS_PERSONNELLES[modele] ?? {})
  // La variété « Non spécifiée » d'une espèce est attribuée d'office aux cultures
  // sans variété : elle ne reste telle que sur une espèce du compte lui-même,
  // jamais sur une espèce officielle ou partagée, où elle capterait les
  // cultures des autres comptes.
  if (modele === "Variete" && "isPlaceholder" in donnees) {
    donnees.isPlaceholder = donnees.isPlaceholder === true && args.estDuCompte("Espece", donnees.especeId)
  }
  const cle = CLE_DEPUIS_NOM[modele]
  const poserNom = (nom: string) => {
    donnees.nom = nom
    if (cle) donnees.nomNormalise = cle(nom)
  }
  const origine = typeof donnees.nom === "string" && donnees.nom.trim() ? donnees.nom : null
  if (origine) poserNom(origine)
  else if (modele === "Variete") return null
  else if (cle) donnees.nomNormalise = null

  // Un nom occupé par une autre entrée du fichier, par un itinéraire d'une autre
  // espèce ou, pour une unicité d'instance, par un autre compte : la copie est
  // renommée, ou reprise sous ce nouveau nom si une restauration l'a déjà créée.
  const unicite = UNICITES_INSTANCE[modele]
  let renomme: string | null = null
  for (let essai = 1; ; essai++) {
    let occupe = false
    for (const homonyme of criteresHomonyme(modele, donnees)) {
      const existante = await delegue.findFirst({
        where: { ...homonyme, [proprietaire]: utilisateurCible },
        select: { [pkField]: true, ...(modele === "ITP" ? Object.fromEntries(PERIODE_ITP.map((champ) => [champ, true])) : {}) },
      })
      if (!existante) continue
      // Sous un nom « (restauré) », la période aussi doit correspondre : ce peut être la copie d'un autre homonyme.
      const autreItineraire = modele === "ITP" && (renomme ? PERIODE_ITP : ["especeId"]).some((champ) => (existante[champ] ?? null) !== (donnees[champ] ?? null))
      // Une essence bocagère n'a pas de champ `nom` à changer : elle est reprise.
      const libre = !origine || !args.dejaPrise(existante[pkField])
      if (libre && !autreItineraire) return { id: existante[pkField], reprise: true, renomme }
      occupe = true
    }
    if (!occupe && unicite && origine) {
      occupe = (await delegue.count({ where: Object.fromEntries(unicite.map((champ) => [champ, donnees[champ]])) })) > 0
    }
    if (!occupe) break
    if (!origine || essai > ESSAIS_RENOMMAGE) return null
    renomme = `${origine} (${SUFFIXE}${essai > 1 ? ` ${essai}` : ""})`
    poserNom(renomme)
  }

  if (modele === "ITP" && donnees.especeId !== null && donnees.especeId !== undefined) {
    const memePeriode = await delegue.findFirst({
      where: {
        ...Object.fromEntries(PERIODE_ITP.map((champ) => [champ, donnees[champ] ?? null])),
        sourceRecordId: null,
        [proprietaire]: utilisateurCible,
      },
      select: { [pkField]: true },
    })
    if (memePeriode) return { id: memePeriode[pkField], reprise: true, renomme: null, reprisePeriode: true }
  }

  const id = nouvelIdentifiantReferentiel()
  donnees[pkField] = id
  await delegue.create({ data: donnees })
  return { id, reprise: false, renomme }
}

export interface ModeleRestaure {
  name: string
  referentiel: boolean
  pkField: string | null
  relations: readonly RelationReferentiel[]
}

/**
 * Entrées de référentiel que les données du compte utilisent, directement ou
 * par une autre entrée utile (une variété tire son espèce, une race son espèce
 * animale). Les entrées dont `auteur` est propriétaire en sont aussi : sa variété
 * tire l'espèce d'un autre ; `sauf` (« Modèle:identifiant ») écarte celles que le
 * compte a encore, et une entrée de `gardees` ne tire pas les siennes. Une sauvegarde embarque tout le catalogue partagé
 * visible de son instance : sans ce tri, une restauration ailleurs le recopierait
 * en entier comme entrées privées du compte.
 */
export function referentielsUtilises(
  modeles: readonly ModeleRestaure[],
  data: Readonly<Record<string, readonly Ligne[] | undefined>>,
  auteur: string | undefined,
  { obligatoiresSeuls = false, sauf, gardees }: { obligatoiresSeuls?: boolean; sauf?: ReadonlySet<string>; gardees?: ReadonlySet<string> } = {}
): Map<string, Set<unknown>> {
  const referentiels = new Map(modeles.filter((m) => m.referentiel).map((m) => [m.name, m]))
  const utiles = new Map<string, Set<unknown>>()
  const noter = (modele: string, id: unknown): boolean => {
    if (id === null || id === undefined || !referentiels.has(modele)) return false
    const connus = utiles.get(modele) ?? utiles.set(modele, new Set()).get(modele)!
    if (connus.has(id)) return false
    connus.add(id)
    return true
  }
  const liens = (modele: ModeleRestaure) => (obligatoiresSeuls ? modele.relations.filter((rel) => !rel.nullable) : modele.relations)
  for (const modele of modeles) {
    if (modele.referentiel) {
      const proprietaire = PROPRIETAIRE_PARTICULIER[modele.name] ?? "userId"
      for (const ligne of data[modele.name] ?? []) {
        if (!auteur || !modele.pkField || ligne[proprietaire] !== auteur) continue
        if (!sauf?.has(`${modele.name}:${String(ligne[modele.pkField])}`)) noter(modele.name, ligne[modele.pkField])
      }
      continue
    }
    for (const ligne of data[modele.name] ?? []) {
      for (const rel of liens(modele)) noter(rel.targetModel, ligne[rel.fkField])
      // Composition d'une ration : liste d'aliments portée par un champ JSON.
      if (modele.name === "PlanRation" && Array.isArray(ligne.composition)) {
        for (const element of ligne.composition) noter("Aliment", (element as Ligne | null)?.alimentId)
      }
    }
  }
  for (let change = true; change; ) {
    change = false
    for (const modele of referentiels.values()) {
      if (!modele.pkField) continue
      const retenus = utiles.get(modele.name)
      if (!retenus?.size) continue
      for (const ligne of data[modele.name] ?? []) {
        if (!retenus.has(ligne[modele.pkField]) || gardees?.has(`${modele.name}:${String(ligne[modele.pkField])}`)) continue
        for (const rel of liens(modele)) change = noter(rel.targetModel, ligne[rel.fkField]) || change
      }
    }
  }
  return utiles
}

/**
 * Ce qu'une sauvegarde donne d'une fiche que le compte ne voit plus : de quoi la
 * nommer et lire les quantités saisies dessus. Le reste (notes, prix, réglages)
 * appartient à son auteur.
 */
const CHAMPS_FICHE_CITEE: Record<string, readonly string[]> = {
  Espece: ["id", "nom", "type", "uniteRendement"],
  Variete: ["id", "nom", "nomNormalise", "especeId", "isPlaceholder"],
  EspeceAnimale: ["id", "nom", "type", "filiere", "production"],
}

/**
 * Complète une sauvegarde avec les fiches privées d'un autre membre dont dépendent
 * les données du compte : leur auteur les a retirées du partage, ou est parti
 * (`reprendreReferentielCommunaute`). Une culture, un stock ou un animal ne peut
 * pas s'en passer, et sans elles toute la restauration était refusée (revue du
 * 2026-12-22). La restauration en fait les copies du compte. Un lien facultatif
 * (itinéraire, porte-greffe, race) n'en ajoute pas : il revient vide, avec un
 * avertissement. L'auteur n'est pas nommé, mais le propriétaire reste marqué : la
 * restauration ne recrée que les entrées qui en ont un. `lire` rend les champs
 * demandés d'un référentiel, par identifiant.
 */
export async function ajouterFichesCitees(
  modeles: readonly ModeleRestaure[],
  data: Record<string, Ligne[]>,
  auteur: string,
  lire: (modele: ModeleRestaure, ids: unknown[], champs: readonly string[]) => Promise<Ligne[]>
): Promise<void> {
  const demandees = new Set<string>()
  // Un tour de plus tant que des fiches s'ajoutent : une variété appelle son espèce.
  for (let ajout = true; ajout; ) {
    ajout = false
    const citees = referentielsUtilises(modeles, data, auteur, { obligatoiresSeuls: true })
    for (const modele of modeles) {
      const { name, pkField } = modele
      const champs = CHAMPS_FICHE_CITEE[name]
      if (!pkField || !champs) continue
      const presentes = new Set((data[name] ?? []).map((ligne) => ligne[pkField]))
      const absentes = [...(citees.get(name) ?? [])].filter((id) => !presentes.has(id) && !demandees.has(`${name}:${id}`))
      if (absentes.length === 0) continue
      absentes.forEach((id) => demandees.add(`${name}:${id}`))
      const lignes = (await lire(modele, absentes, champs)).map((ligne) => ({ ...ligne, userId: PROPRIETAIRE_COMMUNAUTE, partageCommunaute: false }))
      data[name] = [...(data[name] ?? []), ...lignes]
      if (lignes.length > 0) ajout = true
    }
  }
}

/** Réécrit les aliments d'une composition de ration ; rend le nombre d'éléments laissés tels quels. */
export function remapperCompositionRation(
  composition: unknown,
  resoudre: (ancienId: unknown) => unknown | undefined
): { composition: unknown; nonResolus: number } {
  if (!Array.isArray(composition)) return { composition, nonResolus: 0 }
  let nonResolus = 0
  const reecrite = composition.map((element) => {
    if (!element || typeof element !== "object" || !("alimentId" in element)) return element
    const nouveau = resoudre((element as Ligne).alimentId)
    if (nouveau === undefined) { nonResolus++; return element }
    return { ...(element as Ligne), alimentId: nouveau }
  })
  return { composition: reecrite, nonResolus }
}
