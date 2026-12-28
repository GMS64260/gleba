/**
 * Lignes que le compte porte encore quand une sauvegarde est restaurée.
 *
 * « Supprimer mes données de culture » garde les parcelles, les zones du verger,
 * les campagnes, les stocks par espèce, les compteurs de numéros… Restaurer
 * ensuite les recréait à côté : refus de toute la restauration quand une
 * contrainte d'unicité s'y opposait (stocks, compteurs), doublons silencieux
 * sinon (revue du 2026-12-22). Une ligne encore là est donc reprise, et ses
 * liens sont renoués par la restauration.
 *
 * Reconnue, dans l'ordre : par une contrainte d'unicité (elle seule évite deux
 * écritures en conflit), par son identifiant, par sa date de création, que la
 * restauration recopie. Chaque ligne n'est reprise qu'une fois. Une ligne
 * gardée que le fichier n'a pas retrouve aussi la culture ou la planche revenue
 * sous un nouveau numéro.
 */
import { Prisma } from "@prisma/client"
import { interventionAuRegistre, observationAuRegistre, operationAuRegistre } from "@/lib/tracabilite/historique-phyto"

type Ligne = Record<string, unknown>
interface Champ { name: string; type: string }

export interface ModeleRepris {
  name: string
  pkField: string | null
  hasUserId: boolean
  scalarFields: readonly Champ[]
}

/**
 * La sauvegarde fait foi, sauf pour ces lignes, qui restent telles quelles :
 * journaux en ajout seul, fond de plan (il a son image, la sauvegarde n'a que le
 * calage), capteurs et leur jeton, pharmacie (elle suit les soins gardés),
 * banque, règlements et pièces commerciales.
 */
const GARDEES_TELLES_QUELLES = new Set([
  "RegistrePhytoHistorique", "AnnulationSoinAnimal", "GrowthCampaignContact", "FondPlan", "StockMedicamentElevage",
  "ConnecteurCapteurs", "Capteur", "MesureCapteurJour",
  "ConnexionStripe", "CompteBancaire", "OperationBancaire", "VirementBancaire", "TentativeImportReleve",
  "DossierReglement", "CibleReglement", "Reglement", "DocumentCommercial", "LigneDocumentCommercial", "EnvoiCommercial",
])

/**
 * Actes déjà inscrits à un registre réglementaire : l'écran ne les corrige qu'en
 * déposant l'original au journal. La restauration n'en renoue que les liens.
 */
const AU_REGISTRE: Readonly<Record<string, (ligne: never) => boolean>> = {
  Intervention: interventionAuRegistre,
  ObservationSante: observationAuRegistre,
  OperationArbre: operationAuRegistre,
  SoinAnimal: (soin: { fait: boolean }) => soin.fait,
  InjectionSoin: (injection: { dateRealisee: Date | null }) => injection.dateRealisee !== null,
  DeclarationReglementaireEvenement: () => true,
}

/** Compteurs de numéros : ils ne reculent jamais, un numéro déjà donné ne ressert pas. */
const COMPTEURS: Readonly<Record<string, string>> = { SequenceFacture: "prochainNum", SequenceLotFromage: "prochainNum" }

/** Index `NULLS NOT DISTINCT` : une collecte sans animal ni lot est unique, elle aussi. */
const UNICITE_VIDES_EGAUX = new Set(["CollecteLait"])

/** Propres à la ligne du compte : ni comparées, ni réécrites. */
const PROPRES_A_LA_LIGNE = new Set(["userId", "createdAt", "updatedAt", "version"])

/** Ce que le registre a figé d'un acte : s'il a changé, le lien de la sauvegarde n'est plus celui de l'acte. */
const CONTEXTE_FIGE = ["cultureRegistre", "localisationRegistre"]

/**
 * La sauvegarde vient-elle de ce compte ? Le premier administrateur s'appelle
 * « admin » sur toutes les installations : seule sa date de création distingue
 * les deux comptes. Une sauvegarde plus ancienne ne la donne pas.
 */
export function vientDuCompte(source: { sourceUserId?: unknown; sourceUserCreatedAt?: unknown } | undefined, userId: string, createdAt: Date | undefined): boolean {
  if (source?.sourceUserId !== userId) return false
  if (source.sourceUserCreatedAt == null) return userId !== "admin"
  return createdAt !== undefined && new Date(String(source.sourceUserCreatedAt)).getTime() === createdAt.getTime()
}

export const resteTelleQuelle = (modele: string) => GARDEES_TELLES_QUELLES.has(modele)

export const avertissementConservees = (modele: string, nombre: number) => modele in AU_REGISTRE
  ? `${modele} : ${nombre} ligne(s) déjà au registre et différente(s) de la sauvegarde, gardée(s) telle(s) quelle(s).`
  : `${modele} : ${nombre} réglage(s) de la sauvegarde non repris, ce compte avait déjà le sien (conservé).`

export const avertissementLiensPerdus = (nombre: number) => nombre > 1
  ? `À vérifier : ${nombre} traitements visent une culture, une planche ou un arbre qui n'est plus dans ce compte. Leur délai avant récolte n'est pas contrôlé.`
  : "À vérifier : 1 traitement vise une culture, une planche ou un arbre qui n'est plus dans ce compte. Son délai avant récolte n'est pas contrôlé."

/** Même texte pour la valeur lue en base et celle du fichier (décimal, grand entier et date en chaîne). */
function empreinte(valeur: unknown, type?: string): string {
  if (valeur === null || valeur === undefined || valeur === Prisma.DbNull || valeur === Prisma.JsonNull) return "∅"
  if (type === "Decimal" && /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(String(valeur))) return new Prisma.Decimal(String(valeur)).toString()
  if (valeur instanceof Date || (type === "DateTime" && typeof valeur === "string")) return String(new Date(valeur).getTime())
  if (type === "BigInt") return String(valeur)
  if (typeof valeur === "bigint" || Prisma.Decimal.isDecimal(valeur)) return String(valeur)
  if (Array.isArray(valeur)) return `[${valeur.map((v) => empreinte(v)).join(",")}]`
  if (typeof valeur === "object") {
    return `{${Object.entries(valeur).sort(([a], [b]) => (a < b ? -1 : 1)).map(([cle, v]) => `${cle}:${empreinte(v)}`).join(",")}}`
  }
  return JSON.stringify(valeur)
}

/** Date de création, en base ou dans le fichier ; `undefined` si le modèle n'en a pas. */
function creation(ligne: Ligne): number | undefined {
  const instant = ligne.createdAt == null ? NaN : new Date(ligne.createdAt as string | Date).getTime()
  return Number.isNaN(instant) ? undefined : instant
}

/** Contraintes d'unicité du modèle, clé primaire à part. */
function unicites({ name, pkField }: ModeleRepris): string[][] {
  const modele = Prisma.dmmf.datamodel.models.find((m) => m.name === name)
  if (!modele) return []
  return [...modele.uniqueFields.map((champs) => [...champs]), ...modele.fields.filter((f) => f.isUnique).map((f) => [f.name])]
    .filter((champs) => !champs.includes(pkField ?? ""))
}

/** Colonne qui désigne une autre ligne → ce que le compte portait encore du modèle visé (`undefined` : pas encore lu). */
type Liens = ReadonlyMap<string, LignesRestantes | undefined>

interface Contexte {
  /** Lignes de la sauvegarde, telles que lues dans le fichier. */
  fichier: readonly Ligne[]
  /** Liens à clé étrangère : effacer la ligne visée les vide. */
  liens: Liens
  /** Liens sans clé étrangère (culture, planche et arbre d'une intervention) : ils gardent le numéro d'une ligne effacée. */
  liensSansCle?: Liens
  /** Identifiant qu'une ligne du fichier a pris dans le compte. */
  nouvelId?: (champ: string, ancien: unknown) => unknown
  /** Autres colonnes qui portent l'identifiant d'une ligne, réécrit par la restauration. */
  reperes?: readonly string[]
  /** La sauvegarde vient de ce compte (`vientDuCompte`) : ses numéros sont ceux de la base. */
  memeCompte: boolean
}

interface Lecture extends Contexte {
  modele: ModeleRepris
  delegue: { findMany(args: unknown): Promise<Ligne[]> }
  userId: string
  /** Lignes déjà reprises dont dépend un modèle sans propriétaire (lieux de détention d'une exploitation). */
  parents: readonly { fkField: string; ids: readonly unknown[] }[]
  /** Masse insérée par lots : rien à lire. */
  inutile: boolean
}

export class LignesRestantes {
  /** Identifiants des lignes reprises : leurs lignes filles se cherchent sous elles. */
  readonly reprises: unknown[] = []
  private readonly pk: string
  private readonly presentes: ReadonlySet<unknown>
  private readonly libres: Map<unknown, Ligne>
  private readonly types: ReadonlyMap<string, string>
  private readonly contenu: readonly string[]
  private readonly uniques: { champs: string[]; lignes: Map<string, Ligne> }[]
  /** Les numéros du fichier sont-ils ceux du compte ? */
  private readonly memesNumeros: boolean
  /** Identifiant dans le fichier → ligne du compte, et l'inverse. */
  private readonly paires = new Map<string, Ligne>()
  private readonly inverses = new Map<Ligne, string>()
  /** Actes repris sans être réécrits, et les liens que la sauvegarde leur a rendus. */
  private readonly figees = new Map<Ligne, ReadonlySet<string>>()

  constructor(private readonly modele: ModeleRepris, lignes: readonly Ligne[], private readonly contexte: Contexte) {
    const { fichier, liens, liensSansCle, reperes = [], memeCompte } = contexte
    this.pk = modele.pkField as string
    this.libres = new Map(lignes.map((ligne) => [ligne[this.pk], ligne]))
    this.presentes = new Set(this.libres.keys())
    this.types = new Map(modele.scalarFields.map((f) => [f.name, f.type]))
    this.contenu = modele.scalarFields.filter(({ name, type }) => type !== "Bytes" && name !== this.pk && !PROPRES_A_LA_LIGNE.has(name)
      && !liens.has(name) && !liensSansCle?.has(name) && !reperes.includes(name)).map((f) => f.name)
    this.uniques = lignes.length === 0 ? [] : unicites(modele).map((champs) => ({ champs, lignes: new Map(lignes.map((ligne) => [this.cle(champs, ligne), ligne])) }))
    // Garde-fou : une date de création différente dément le numéro (base recopiée sur une autre installation).
    this.memesNumeros = memeCompte && fichier.every((ligne) => {
      const presente = this.libres.get(ligne[this.pk])
      return !presente || creation(ligne) === creation(presente)
    })
    if (lignes.length > 0 && !(modele.name in COMPTEURS)) this.apparier(lignes, fichier)
  }

  /** Seulement les lignes du compte : un fichier retouché ne fait jamais reprendre celle d'un autre. */
  static async lire({ modele, delegue, userId, parents, inutile, ...contexte }: Lecture): Promise<LignesRestantes> {
    const repris = parents.filter(({ ids }) => ids.length > 0)
    const where = inutile || (contexte.fichier.length === 0 && !contexte.liensSansCle?.size) ? null
      : modele.hasUserId ? { userId }
        : repris.length > 0 ? { OR: repris.map(({ fkField, ids }) => ({ [fkField]: { in: ids } })) } : null
    // Sans les fichiers joints (relevés bancaires bruts) : jamais comparés, ils pèsent jusqu'à 1 Mo chacun.
    const select = Object.fromEntries([{ name: modele.pkField as string, type: "" }, ...modele.scalarFields].filter((f) => f.type !== "Bytes").map((f) => [f.name, true]))
    return new LignesRestantes(modele, where ? await delegue.findMany({ where, select }) : [], contexte)
  }

  /**
   * Des lignes créées d'un même geste ont la même date : le contenu les
   * départage, et la dernière sans vis-à-vis de part et d'autre est la même
   * ligne, modifiée depuis.
   */
  private apparier(lignes: readonly Ligne[], fichier: readonly Ligne[]): void {
    const parDate = new Map<number | undefined, { compte: Set<Ligne>; fichier: Ligne[] }>()
    const groupe = (ligne: Ligne) => {
      const date = creation(ligne)
      const existant = parDate.get(date)
      if (existant) return existant
      const nouveau = { compte: new Set<Ligne>(), fichier: [] }
      parDate.set(date, nouveau)
      return nouveau
    }
    const lier = (duFichier: Ligne, duCompte: Ligne) => {
      this.paires.set(String(duFichier[this.pk]), duCompte)
      this.inverses.set(duCompte, String(duFichier[this.pk]))
    }
    const reste = fichier.filter((ligne) => {
      const meme = this.parIdentifiant(ligne[this.pk])
      if (meme) lier(ligne, meme)
      return !meme
    })
    for (const ligne of lignes) if (!this.inverses.has(ligne)) groupe(ligne).compte.add(ligne)
    for (const ligne of reste) groupe(ligne).fichier.push(ligne)
    const empreintes = new Map<Ligne, string[]>()
    const valeurs = (ligne: Ligne) => {
      const connues = empreintes.get(ligne) ?? this.contenu.map((champ) => empreinte(ligne[champ], this.types.get(champ)))
      empreintes.set(ligne, connues)
      return connues
    }
    for (const [date, { compte, fichier: duFichier }] of parDate) {
      if (compte.size === 0) continue
      const modifiees = duFichier.filter((ligne) => {
        // Colonne absente d'une sauvegarde plus ancienne : elle ne dit rien.
        const attendues = this.contenu.map((champ) => (champ in ligne ? empreinte(ligne[champ], this.types.get(champ)) : null))
        for (const candidate of compte) {
          if (!valeurs(candidate).every((valeur, i) => attendues[i] === null || attendues[i] === valeur)) continue
          lier(ligne, candidate)
          compte.delete(candidate)
          return false
        }
        return true
      })
      if (date !== undefined && modifiees.length === 1 && compte.size === 1) lier(modifiees[0], [...compte][0])
    }
  }

  /** Le compte n'a aucune ligne de ce modèle : tout est à créer. */
  get vide(): boolean {
    return this.presentes.size === 0
  }

  /** La ligne du fichier est-elle encore là, sous son propre identifiant ? */
  parIdentifiant(ancienPk: unknown): Ligne | undefined {
    return this.memeIdentifiant(ancienPk) ? this.libres.get(ancienPk) : undefined
  }

  /** Un identifiant en texte est unique partout ; un numéro ne vaut que dans son installation. */
  private memeIdentifiant(ancien: unknown): boolean {
    return typeof ancien === "string" || this.memesNumeros
  }

  /** Ligne du compte à reprendre pour cette ligne du fichier, liens déjà réécrits ; `undefined` : à créer. */
  prendre(ancienPk: unknown, donnees: Ligne): Ligne | undefined {
    if (this.libres.size === 0) return undefined
    const prevue = this.paires.get(String(ancienPk))
    const paire = prevue && this.libres.has(prevue[this.pk]) ? prevue : undefined
    const unique = this.parUnicite(donnees)
    if (unique && paire && unique !== paire) {
      // Un nom passé d'une ligne à l'autre depuis : les deux lignes du fichier échangent la leur.
      const autre = this.inverses.get(unique)
      if (autre !== undefined) {
        this.paires.set(autre, paire)
        this.inverses.set(paire, autre)
      }
    }
    const trouvee = unique ?? paire
    if (trouvee) {
      this.libres.delete(trouvee[this.pk])
      this.reprises.push(trouvee[this.pk])
    }
    return trouvee
  }

  private cle(champs: readonly string[], ligne: Ligne): string {
    return champs.map((champ) => empreinte(ligne[champ], this.types.get(champ))).join("|")
  }

  private parUnicite(donnees: Ligne): Ligne | undefined {
    for (const { champs, lignes } of this.uniques) {
      if (!UNICITE_VIDES_EGAUX.has(this.modele.name) && champs.some((champ) => donnees[champ] === null || donnees[champ] === undefined)) continue
      const trouvee = lignes.get(this.cle(champs, donnees))
      if (trouvee && this.libres.has(trouvee[this.pk])) return trouvee
    }
    return undefined
  }

  /** Nouveau numéro de la ligne effacée que ce lien sans clé étrangère désigne encore, si elle est revenue. */
  private lienRevenu(ligne: Ligne, champ: string): unknown {
    const ancien = ligne[champ]
    if (ancien == null || !this.memeIdentifiant(ancien) || !this.lienPerdu(ligne, champ)) return undefined
    return this.contexte.nouvelId?.(champ, ancien)
  }

  private lienPerdu(ligne: Ligne, champ: string): boolean {
    return ligne[champ] != null && this.contexte.liensSansCle?.get(champ)?.presentes.has(ligne[champ]) === false
  }

  /**
   * Liens à remettre, une fois tout importé, sur les lignes gardées avec leurs
   * propres valeurs : celles que le fichier n'a pas et les actes au registre.
   * `perdus` : traitements, faits ou prévus, dont le délai avant récolte ne vise plus rien, à signaler. Le délai suit la
   * culture si elle est notée, sinon la planche, sinon l'arbre.
   */
  liensARenouer(): { lignes: { pk: unknown; data: Ligne }[]; perdus: number } {
    const champs = [...(this.contexte.liensSansCle?.keys() ?? [])]
    const resultat = { lignes: [] as { pk: unknown; data: Ligne }[], perdus: 0 }
    if (champs.length === 0 || resteTelleQuelle(this.modele.name)) return resultat
    for (const ligne of [...this.libres.values(), ...this.figees.keys()]) {
      const casses = champs.filter((champ) => this.lienPerdu(ligne, champ) && !this.figees.get(ligne)?.has(champ))
      const revenus = casses.map((champ) => [champ, this.lienRevenu(ligne, champ)] as const).filter(([, nouveau]) => nouveau !== undefined)
      const vise = champs.find((champ) => ligne[champ] != null)
      const perdu = casses.some((champ) => champ === vise) && !revenus.some(([champ]) => champ === vise)
      if (perdu && this.modele.name === "Intervention" && interventionAuRegistre({ ...ligne, fait: true } as never)) resultat.perdus += 1
      const data = Object.fromEntries(revenus.filter(([champ, nouveau]) => nouveau !== ligne[champ]))
      if (Object.keys(data).length > 0) resultat.lignes.push({ pk: ligne[this.pk], data })
    }
    return resultat
  }

  /**
   * Colonnes à réécrire pour que la ligne reprise ait les valeurs de la
   * sauvegarde ; `gardee` : la ligne du compte l'emporte et la sauvegarde disait
   * autre chose.
   */
  ecarts(ligne: Ligne, donnees: Ligne): { aEcrire: Ligne; gardee: boolean } {
    const { liens, liensSansCle, reperes = [] } = this.contexte
    const differents = Object.entries(donnees).filter(([champ, valeur]) => champ !== this.pk && !PROPRES_A_LA_LIGNE.has(champ)
      && this.types.get(champ) !== "Bytes" && empreinte(ligne[champ], this.types.get(champ)) !== empreinte(valeur, this.types.get(champ)))
    const compteur = COMPTEURS[this.modele.name]
    if (compteur) return { aEcrire: Object.fromEntries(differents.filter(([champ, valeur]) => champ === compteur && Number(valeur) > Number(ligne[champ]))), gardee: false }
    const gardee = differents.some(([champ]) => this.contenu.includes(champ))
    if (resteTelleQuelle(this.modele.name)) return { aEcrire: {}, gardee }
    if (!AU_REGISTRE[this.modele.name]?.(ligne as never)) return { aEcrire: Object.fromEntries(differents), gardee: false }
    // L'acte garde ses liens, même corrigés depuis : seul celui que l'effacement a vidé ou perdu revient. Après une
    // restauration précédente, son numéro n'est plus celui du fichier : le lien de la sauvegarde vaut si l'acte est le même.
    const memeActe = CONTEXTE_FIGE.every((champ) => empreinte(ligne[champ]) === empreinte(donnees[champ]))
    const rendus = differents.filter(([champ, valeur]) => valeur != null && memeActe && liensSansCle?.has(champ)
      && this.lienPerdu(ligne, champ) && this.lienRevenu(ligne, champ) === undefined)
    this.figees.set(ligne, new Set(rendus.map(([champ]) => champ)))
    return { gardee, aEcrire: Object.fromEntries([...rendus, ...differents.filter(([champ, valeur]) => reperes.includes(champ)
      || (valeur != null && ligne[champ] == null && liens.get(champ)?.presentes.has(valeur) === false))]) }
  }
}

/**
 * Écrit les valeurs de la sauvegarde sur une ligne reprise. Un lot de bois
 * entamé est figé par un déclencheur tant qu'il a un reliquat ; le vidage a
 * retiré ses sorties, il est donc libéré d'abord. Un lot livré reste figé.
 */
export async function reecrireLigne(
  delegue: { update(args: unknown): Promise<unknown>; count(args: unknown): Promise<number> },
  modele: ModeleRepris, ligne: Ligne, aEcrire: Ligne,
): Promise<void> {
  const where = { [modele.pkField as string]: ligne[modele.pkField as string] }
  const reliquat = ligne.stockDisponibleCommercial
  if (modele.name === "ProductionBois" && reliquat != null && await delegue.count({ where: { ...where, mouvementsCommerciaux: { some: {} } } }) === 0) {
    await delegue.update({ where, data: { stockDisponibleCommercial: null } })
    await delegue.update({ where, data: { stockDisponibleCommercial: reliquat, ...aEcrire } })
    return
  }
  await delegue.update({ where, data: aEcrire })
}
