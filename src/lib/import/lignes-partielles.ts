/**
 * Lignes d'un export JSON relues par l'import partiel.
 *
 * L'export écrit toutes les colonnes ; l'import en recopiait une liste tenue à
 * la main. Le reste se perdait sans un mot : la position GPS et le prix d'un
 * arbre, la parcelle d'une planche. Une colonne à défaut prenait même une valeur
 * fausse (« productif : oui »). Les colonnes suivent ici le schéma : celle
 * ajoutée demain reviendra sans qu'on y pense (FB-9HDSM6).
 */
import { Prisma } from "@prisma/client"
import { LignesRestantes } from "@/lib/portabilite/lignes-restantes"
import { normaliserDateApi } from "@/lib/validations/date-api"

type Ligne = Record<string, unknown>
// eslint-disable-next-line no-restricted-syntax -- noms de modèles Prisma, sans accent par construction
export type ModelePartiel = "Planche" | "Culture" | "Recolte" | "Fertilisation" | "ObjetJardin" | "Arbre"

/** Propres à la base d'arrivée. `createdAt` revient : c'est lui qui fait reconnaître la ligne au prochain import. */
const PROPRES_A_LA_BASE = new Set(["id", "userId", "updatedAt", "version"])

/** Liens sans clé étrangère, que le schéma ne dit pas. */
const LIENS_SANS_CLE: Partial<Record<ModelePartiel, readonly string[]>> = { Recolte: ["clientId", "factureId"] }

function champsDuModele(modele: ModelePartiel) {
  const { fields } = Prisma.dmmf.datamodel.models.find((m) => m.name === modele)!
  const liens = new Set([...fields.flatMap((f) => f.relationFromFields ?? []), ...(LIENS_SANS_CLE[modele] ?? [])])
  return { colonnes: fields.filter((f) => f.kind === "scalar" && !PROPRES_A_LA_BASE.has(f.name)), liens }
}

/** Colonnes d'un modèle qui désignent une autre ligne : la route les vérifie une à une avant de les écrire. */
export const liensDuModele = (modele: ModelePartiel): string[] => [...champsDuModele(modele).liens]

/** `undefined` : valeur que la colonne ne peut pas porter. */
function lireValeur(valeur: unknown, type: string): unknown {
  switch (type) {
    case "DateTime": {
      const date = normaliserDateApi(valeur)
      return date.ok ? date.value ?? null : undefined
    }
    case "Int": return Number.isInteger(valeur) ? valeur : undefined
    case "Float": return Number.isFinite(valeur) ? valeur : undefined
    case "Boolean": return typeof valeur === "boolean" ? valeur : undefined
    case "String": return typeof valeur === "string" ? valeur : undefined
    default: return undefined
  }
}

/**
 * Colonnes de la ligne, sauf ses liens, telles que le fichier les porte (`false`
 * et 0 compris). Une colonne absente du fichier est omise : défaut de la base à
 * la création, valeur inchangée à la mise à jour. `illisibles` : colonnes dont la
 * valeur n'a pas pu être reprise.
 */
export function champsDuFichier(modele: ModelePartiel, ligne: Ligne): { champs: Ligne; illisibles: string[] } {
  const { colonnes, liens } = champsDuModele(modele)
  const champs: Ligne = {}
  const illisibles: string[] = []
  for (const { name, type, isRequired } of colonnes) {
    if (liens.has(name) || ligne[name] === undefined) continue
    const valeur = ligne[name] === null ? null : lireValeur(ligne[name], type)
    if (valeur === undefined) illisibles.push(name)
    else if (valeur !== null || !isRequired) champs[name] = valeur
  }
  return { champs, illisibles }
}

/** Ce qui désigne une ligne quand ses autres valeurs ont été corrigées depuis. */
const IDENTITE: Record<Exclude<ModelePartiel, "Planche">, readonly string[]> = {
  Culture: ["especeId", "plancheId", "annee"],
  Recolte: ["especeId", "cultureId", "date", "quantite"],
  Fertilisation: ["plancheId", "fertilisantId", "date"],
  ObjetJardin: ["nom", "type"],
  Arbre: ["nom", "type"],
}

/** Colonnes qu'un import d'avant cette correction écrivait : les seules sûres pour reconnaître ce qu'il a créé. */
const DEJA_REPRISES: Record<Exclude<ModelePartiel, "Planche">, readonly string[]> = {
  Culture: ["especeId", "varieteId", "itpId", "plancheId", "annee", "dateSemis", "datePlantation", "dateRecolte", "semisFait",
    "plantationFaite", "recolteFaite", "terminee", "quantite", "nbRangs", "longueur", "espacement", "finRecolte", "aFaire", "notes"],
  Recolte: ["especeId", "cultureId", "date", "quantite", "unite", "notes"],
  Fertilisation: ["plancheId", "fertilisantId", "date", "quantite", "notes"],
  ObjetJardin: ["nom", "type", "largeur", "longueur", "posX", "posY", "rotation2D", "couleur", "notes"],
  Arbre: ["nom", "type", "espece", "variete", "portGreffe", "fournisseur", "dateAchat", "datePlantation", "age", "posX", "posY",
    "envergure", "hauteur", "etat", "pollinisateur", "couleur", "notes"],
}

/** Jamais comparées : l'import les écrit autrement que le fichier, ou renumérote ce qu'elles désignent. */
const HORS_COMPARAISON = new Set(["recolteOrigineId", "consommationId", "clientId", "factureId", "prixKg", "prixTotal", "stockDisponibleCommercial", "sourceStockOrigine"])

/**
 * Lignes du fichier déjà dans le compte : `rang` dans `pretes` → identifiant.
 * Relu deux fois, un fichier créait chaque arbre et chaque culture en double
 * (FB-RFW8YY). `pretes` : lignes prêtes à écrire, liens déjà résolus.
 *
 * Reconnues par leur date de création, que l'import recopie, puis par leur
 * contenu pour un fichier exporté avant que cette date n'y soit. Une ligne du
 * compte n'est prise qu'une fois : deux arbres du même nom restent deux arbres.
 */
export function dejaPresentes(modele: Exclude<ModelePartiel, "Planche">, duCompte: readonly Ligne[], pretes: readonly Ligne[]): Map<number, number> {
  const { colonnes } = champsDuModele(modele)
  const trouvees = new Map<number, number>()
  const passes = [
    { champs: colonnes.filter((f) => !HORS_COMPARAISON.has(f.name)), datees: true },
    { champs: colonnes.filter((f) => IDENTITE[modele].includes(f.name)), datees: true },
    { champs: colonnes.filter((f) => DEJA_REPRISES[modele].includes(f.name)), datees: false },
  ]
  const sansDate = (ligne: Ligne): Ligne => ({ ...ligne, createdAt: null })
  for (const { champs, datees } of passes) {
    const prises = new Set(trouvees.values())
    const libres = duCompte.filter((ligne) => !prises.has(ligne.id as number))
    // Rang en texte : jamais pris pour le numéro d'une ligne du compte.
    const restantes = pretes.flatMap((ligne, rang) => (trouvees.has(rang) || (datees && ligne.createdAt == null) ? [] : [{ ...ligne, id: `rang-${rang}` }]))
    if (libres.length === 0 || restantes.length === 0) continue
    const fichier: Ligne[] = datees ? restantes : restantes.map(sansDate)
    const reconnues = new LignesRestantes(
      { name: modele, pkField: "id", hasUserId: true, scalarFields: champs },
      datees ? libres : libres.map(sansDate),
      { fichier, liens: new Map(), memeCompte: false },
    )
    for (const ligne of fichier) {
      const presente = reconnues.prendre(ligne.id, ligne)
      if (presente) trouvees.set(Number(String(ligne.id).slice("rang-".length)), presente.id as number)
    }
  }
  // eslint-disable-next-line no-restricted-syntax -- noms de modèles Prisma, sans accent par construction
  if (modele === "Recolte") reconnaitreLots(trouvees, duCompte, pretes)
  return trouvees
}

/**
 * Vendre 4 kg d'un lot de 10 kg le coupe en deux lignes, nées au même instant que
 * lui. Ligne à ligne, aucune ne ressemble plus à celle du fichier : le lot entier
 * revenait en stock, et la production comptait double. Un lot de même quantité
 * totale des deux côtés est donc déjà là, coupé dans le compte ou dans le fichier.
 */
function reconnaitreLots(trouvees: Map<number, number>, duCompte: readonly Ligne[], pretes: readonly Ligne[]): void {
  const total = (lignes: readonly Ligne[]) => lignes.reduce((somme, ligne) => somme + Number(ligne.quantite), 0)
  for (const datees of [true, false]) {
    const lots = new Map<string, { compte: Ligne[]; rangs: number[] }>()
    const lotDe = (ligne: Ligne) => {
      const cle = JSON.stringify([datees ? ligne.createdAt : null, ligne.especeId, ligne.cultureId ?? null, ligne.date])
      const lot = lots.get(cle) ?? { compte: [], rangs: [] }
      lots.set(cle, lot)
      return lot
    }
    for (const ligne of duCompte) lotDe(ligne).compte.push(ligne)
    pretes.forEach((ligne, rang) => { if ((ligne.createdAt != null) === datees) lotDe(ligne).rangs.push(rang) })
    for (const { compte, rangs } of lots.values()) {
      if (compte.length === 0 || Math.abs(total(compte) - total(rangs.map((rang) => pretes[rang]))) > 1e-6) continue
      const saisie = compte.find((ligne) => ligne.recolteOrigineId == null) ?? compte[0]
      for (const rang of rangs) if (!trouvees.has(rang)) trouvees.set(rang, saisie.id as number)
    }
  }
}

/** Deux valeurs d'une même colonne, date ou nombre, vide et absente confondues. */
const memeValeur = (a: unknown, b: unknown) => (a instanceof Date ? a.getTime() : a ?? null) === (b instanceof Date ? b.getTime() : b ?? null)

/** La ligne du compte porte-t-elle déjà ces valeurs ? */
export const dejaIdentique = (presente: Ligne, donnees: Ligne) => Object.entries(donnees).every(([champ, valeur]) => memeValeur(presente[champ], valeur))

/**
 * Parcelle ou zone du compte que désigne une ligne du fichier : la même, sinon
 * la seule du même nom. Un numéro ne vaut que dans son installation : la zone 3
 * du fichier n'est la zone 3 du compte que si elle porte aussi le même nom.
 */
export function lieuDesigne<Id extends string | number>(duCompte: readonly { id: Id; nom: string | null }[], id: unknown, nom: unknown): Id | null {
  const meme = duCompte.find((lieu) => lieu.id === id)
  if (meme && (typeof id === "string" || meme.nom === nom)) return meme.id
  const homonymes = typeof nom === "string" && nom ? duCompte.filter((lieu) => lieu.nom === nom) : []
  return homonymes.length === 1 ? homonymes[0].id : null
}

/** Références en texte citées par des lignes du fichier, une fois chacune. */
export const referencesCitees = (lignes: readonly object[] | undefined, champ: string): string[] => [
  ...new Set((lignes ?? []).flatMap((ligne) => {
    const valeur = (ligne as Ligne)[champ]
    return typeof valeur === "string" && valeur ? [valeur] : []
  })),
]
