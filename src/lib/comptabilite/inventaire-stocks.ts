/**
 * Inventaire des stocks au coût (évolution E64). Module pur, en centimes.
 *
 * Un comptage daté : quantité comptée, coût unitaire et sa méthode, ligne par
 * ligne. Validé, il ne change plus ; une correction ouvre une nouvelle édition.
 * La variation entre deux inventaires validés corrige le résultat de l'année.
 */
import { z } from 'zod'
import { arrondiCentimes } from './arrondi'
import { MODULES_COMPTA, type ModuleCompta } from './modules'

/** Comptes du plan comptable général 2025 : le comptable peut les reclasser. */
export const FAMILLES_STOCK = {
  approvisionnement: { libelle: 'Approvisionnements', compte: '311000', variation: '603100', libVariation: 'Variation des stocks de matières premières et fournitures' },
  en_cours: { libelle: 'Cultures en cours', compte: '331000', variation: '713310', libVariation: 'Variation des en-cours de production' },
  animaux: { libelle: 'Animaux', compte: '331200', variation: '713312', libVariation: 'Variation des animaux en cours d’élevage' },
  produit: { libelle: 'Récoltes et produits', compte: '355000', variation: '713550', libVariation: 'Variation des stocks de produits finis' },
} as const
export type FamilleStock = keyof typeof FAMILLES_STOCK
const FAMILLES = Object.keys(FAMILLES_STOCK) as [FamilleStock, ...FamilleStock[]]

/** D'où vient le coût. `estime` : à accepter en connaissance de cause avant de valider. */
export const METHODES_COUT = {
  achat: { libelle: 'Prix d’achat de la ferme', estime: false },
  production: { libelle: 'Coût de production', estime: false },
  catalogue: { libelle: 'Prix indicatif d’une fiche', estime: true },
  vente_decote: { libelle: 'Prix de vente − 30 %', estime: true },
  autre: { libelle: 'Autre, à expliquer', estime: false },
} as const
export type MethodeCout = keyof typeof METHODES_COUT
const METHODES = Object.keys(METHODES_COUT) as [MethodeCout, ...MethodeCout[]]
/** Décote appliquée au prix de vente faute de coût : même taux que `coutStandardDepuisPrixVente`. */
export const DECOTE_VENTE = 30

/** Notes que Gleba écrit d'avance : elles n'expliquent pas un coût saisi à la main. */
export const NOTES_GLEBA = {
  sachet: 'Même sachet que la ligne d’à côté.',
  plantation: 'Plantation : sa valeur se suit dans Investissements.',
  en_cours: 'Récolte à venir, pas encore un stock. Comptez-la si vous connaissez ce qu’elle a déjà coûté.',
  reproducteurs: 'Animaux gardés pour produire.',
} as const
const ecriteParGleba = (note: string) => (Object.values(NOTES_GLEBA) as string[]).includes(note)

/** `a_choisir` : les animaux, dont seul l'exploitant sait s'ils se vendent ou restent. */
export const TRAITEMENTS = { stock: 'Compté en stock', durable: 'Bien durable, hors stock', exclu: 'Non compté', a_choisir: 'À choisir' } as const
export type Traitement = keyof typeof TRAITEMENTS

const quantite = z.number({ message: 'Quantité illisible.' }).min(0, 'Une quantité ne peut pas être négative.').max(1e9)
export const ligneInventaireSchema = z.object({
  /** Ligne de Comptabilité > Stocks (« aliment-orge »), ou « libre:… » pour un ajout à la main. */
  cle: z.string().min(1).max(200),
  categorie: z.string().trim().min(1).max(80),
  famille: z.enum(FAMILLES),
  atelier: z.enum(MODULES_COMPTA),
  nom: z.string().trim().min(1, 'Donnez un nom à chaque ligne.').max(300),
  unite: z.string().trim().max(40),
  /** Quantité selon Gleba quand la ligne a été relevée. */
  releve: z.number().nullable(),
  compte: quantite.nullable(),
  cout: z.number({ message: 'Coût illisible.' }).min(0, 'Un coût ne peut pas être négatif.').max(1e7).nullable(),
  methode: z.enum(METHODES),
  accepte: z.boolean(),
  traitement: z.enum(Object.keys(TRAITEMENTS) as [Traitement, ...Traitement[]]),
  note: z.string().trim().max(500),
})
/**
 * `valeurCentimes` : valeur arrêtée à la validation. Elle ne vient jamais d'une saisie (le schéma l'ignore) :
 * le serveur la pose en validant, et la rend avec les lignes d'un inventaire validé ou remplacé.
 */
export type LigneInventaire = z.infer<typeof ligneInventaireSchema> & { valeurCentimes?: number }
export const saisieInventaireSchema = z.object({
  lignes: z.array(ligneInventaireSchema).max(3000).refine((l) => new Set(l.map((x) => x.cle)).size === l.length, 'Une ligne figure deux fois.'),
  notes: z.string().trim().max(2000).nullable().default(null),
  valider: z.boolean().default(false),
})
export type SaisieInventaire = z.infer<typeof saisieInventaireSchema>

export const valeurLigne = (l: Pick<LigneInventaire, 'compte' | 'cout' | 'traitement' | 'valeurCentimes'>): number =>
  // Validée, une ligne vaut ce qui a été arrêté ce jour-là. Sinon `arrondiCentimes` : 0,875 × 2,44 × 100 donne
  // 213,4999… en virgule flottante, et 2,135 € valait 2,13 € au lieu de 2,14 € dans le stock, le bilan et le
  // FEC (fiche du 2026-12-31).
  typeof l.valeurCentimes === 'number' ? l.valeurCentimes
    : l.traitement === 'stock' && l.compte !== null && l.cout !== null ? arrondiCentimes(l.compte * l.cout) : 0
/**
 * Valeur d'une ligne validée avant que sa valeur soit gardée : l'arrondi de l'époque, sur le produit flottant.
 * Un inventaire déjà rendu, exercice clos compris, ne bouge pas d'un centime quand l'arrondi est corrigé.
 */
export const valeurAncienArrondi = (l: Pick<LigneInventaire, 'compte' | 'cout' | 'traitement'>): number =>
  l.traitement === 'stock' && l.compte !== null && l.cout !== null ? Math.round(l.compte * l.cout * 100) : 0
export const valeurInventaire = (lignes: readonly LigneInventaire[]): number => lignes.reduce((s, l) => s + valeurLigne(l), 0)

/** Ce qui empêche une ligne d'être validée, en une phrase courte ; `null` si elle est complète. */
export function manqueLigne(l: LigneInventaire): string | null {
  if (l.traitement === 'a_choisir') return 'Dites si ces animaux sont à vendre, ou s’ils restent dans l’élevage.'
  if (l.traitement !== 'stock') return null
  if (l.compte === null) return 'Quantité à compter.'
  if (l.compte === 0) return null
  if (l.cout === null) return 'Coût à renseigner.'
  if (METHODES_COUT[l.methode].estime && !l.accepte) return 'Estimation à accepter ou à corriger.'
  if (l.methode === 'autre' && (l.note.length < 3 || ecriteParGleba(l.note))) return 'Expliquez d’où vient ce coût.'
  return null
}
export const manquesInventaire = (lignes: readonly LigneInventaire[]) => lignes.flatMap((l) => { const quoi = manqueLigne(l); return quoi ? [{ cle: l.cle, nom: l.nom, quoi }] : [] })

/** Coût proposé pour une ligne de Stocks : prix de la ferme, à défaut catalogue, à défaut prix de vente décoté. */
export function proposerCout(prix: number | null, origine: 'ferme' | 'catalogue' | 'vente' | null): Pick<LigneInventaire, 'cout' | 'methode'> {
  if (prix === null || origine === null || !(prix >= 0)) return { cout: null, methode: 'autre' }
  const auDixMillieme = (n: number) => Math.round(n * 10_000) / 10_000
  return origine === 'vente' ? { cout: auDixMillieme(prix * (1 - DECOTE_VENTE / 100)), methode: 'vente_decote' } : { cout: auDixMillieme(prix), methode: origine === 'ferme' ? 'achat' : 'catalogue' }
}

/** « graine » et « graines » sont la même unité ; « panier » et « kg » non. */
const memeUnite = (a: string, b: string) => { const nue = (u: string) => u.toLocaleLowerCase('fr').split(' ').map((m) => m.replace(/s$/, '')).join(' '); return nue(a) === nue(b) }
/**
 * Relit Gleba sans perdre ce qui a été compté : quantités relevées à jour, lignes
 * nouvelles ajoutées. Une ligne dont l'unité a changé se recompte : dix paniers
 * ne sont pas dix kilos.
 */
export function fusionnerReleve(saisies: readonly LigneInventaire[], releve: readonly LigneInventaire[]): LigneInventaire[] {
  const actuelles = new Map(releve.map((l) => [l.cle, l])), connues = new Set(saisies.map((l) => l.cle))
  return [
    ...saisies.map((l) => { const a = actuelles.get(l.cle); return a && !memeUnite(a.unite, l.unite) ? { ...a, traitement: l.traitement, note: l.note } : a ? { ...l, nom: a.nom, unite: a.unite, releve: a.releve, ...(l.cout === null ? { cout: a.cout, methode: a.methode } : {}) } : l.cle.startsWith('libre:') ? l : { ...l, releve: 0 } }),
    ...releve.filter((l) => !connues.has(l.cle)),
  ]
}

export interface VariationStock { atelier: ModuleCompta; famille: FamilleStock; ouverture: number; cloture: number; variation: number }
export interface CauseVariation { nom: string; categorie: string; variation: number; quantite: number; cout: number }
export interface ComparaisonStocks { ouverture: number; cloture: number; variation: number; groupes: VariationStock[]; causes: CauseVariation[] }

/** Ouverture, clôture et variation par atelier et famille, puis ce qui vient des quantités et ce qui vient des coûts. */
export function comparerInventaires(ouverture: readonly LigneInventaire[], cloture: readonly LigneInventaire[]): ComparaisonStocks {
  const groupes = new Map<string, VariationStock>()
  const ajouter = (l: LigneInventaire, champ: 'ouverture' | 'cloture') => {
    const v = valeurLigne(l)
    if (v === 0) return
    const cle = `${l.atelier}|${l.famille}`, g = groupes.get(cle) ?? { atelier: l.atelier, famille: l.famille, ouverture: 0, cloture: 0, variation: 0 }
    g[champ] += v; g.variation = g.cloture - g.ouverture; groupes.set(cle, g)
  }
  for (const l of ouverture) ajouter(l, 'ouverture')
  for (const l of cloture) ajouter(l, 'cloture')

  // Un lot restauré change de numéro : à défaut de la clé, le nom et la catégorie désignent la même matière.
  const nomme = (l: LigneInventaire) => `${l.categorie}|${l.nom}|${l.unite}`
  const restantes = new Map(ouverture.map((l) => [l.cle, l]))
  const causes: CauseVariation[] = []
  const noter = (avant: LigneInventaire | null, apres: LigneInventaire | null) => {
    const va = avant ? valeurLigne(avant) : 0, vb = apres ? valeurLigne(apres) : 0, variation = vb - va
    if (variation === 0) return
    const nom = (apres ?? avant)!.nom, categorie = (apres ?? avant)!.categorie
    // L'effet des quantités se mesure au coût d'ouverture ; le reste vient du coût.
    const auCoutOuvert = avant && apres && va !== 0 && vb !== 0 && avant.unite === apres.unite ? arrondiCentimes(((apres.compte ?? 0) - (avant.compte ?? 0)) * (avant.cout ?? 0)) : variation
    causes.push({ nom, categorie, variation, quantite: auCoutOuvert, cout: variation - auCoutOuvert })
  }
  // Les clés d'abord : un homonyme ne prend pas la ligne d'un autre.
  const orphelines = cloture.filter((l) => { const avant = restantes.get(l.cle); if (avant) { restantes.delete(l.cle); noter(avant, l) } return !avant })
  for (const l of orphelines) {
    const avant = [...restantes.values()].find((x) => nomme(x) === nomme(l)) ?? null
    if (avant) restantes.delete(avant.cle)
    noter(avant, l)
  }
  for (const l of restantes.values()) noter(l, null)
  causes.sort((a, b) => Math.abs(b.variation) - Math.abs(a.variation))
  const o = valeurInventaire(ouverture), c = valeurInventaire(cloture)
  return {
    ouverture: o, cloture: c, variation: c - o, causes,
    groupes: [...groupes.values()].sort((a, b) => MODULES_COMPTA.indexOf(a.atelier) - MODULES_COMPTA.indexOf(b.atelier) || FAMILLES.indexOf(a.famille) - FAMILLES.indexOf(b.famille)),
  }
}

export interface InventaireValide { id: number; date: string; lignes: readonly LigneInventaire[] }
/** Variations que portent les comptes du `du` au `au` : chaque inventaire validé contre le précédent. Le premier de tous sert d'ouverture. */
export function variationsEntre(valides: readonly InventaireValide[], du: string, au: string): (ComparaisonStocks & { id: number; date: string })[] {
  const tries = [...valides].sort((a, b) => a.date.localeCompare(b.date))
  return tries.flatMap((v, i) => (i > 0 && v.date >= du && v.date <= au ? [{ id: v.id, date: v.date, ...comparerInventaires(tries[i - 1].lignes, v.lignes) }] : []))
}

export interface EcritureStock { date: Date; pieceRef: string; libelle: string; lignes: { compteNum: string; compteLib: string; debitCentimes: number; creditCentimes: number }[] }
/** Variation des stocks au FEC, à la date de l'inventaire : une écriture équilibrée par inventaire. */
export function ecrituresStocks(variations: ReturnType<typeof variationsEntre>): EcritureStock[] {
  return variations.flatMap((v) => {
    const parFamille = new Map<FamilleStock, number>()
    for (const g of v.groupes) parFamille.set(g.famille, (parFamille.get(g.famille) ?? 0) + g.variation)
    const lignes = [...parFamille].flatMap(([famille, c]) => {
      if (c === 0) return []
      const f = FAMILLES_STOCK[famille], stock = { compteNum: f.compte, compteLib: `Stocks, ${f.libelle.toLocaleLowerCase('fr')}` }, contre = { compteNum: f.variation, compteLib: f.libVariation }
      return c > 0
        ? [{ ...stock, debitCentimes: c, creditCentimes: 0 }, { ...contre, debitCentimes: 0, creditCentimes: c }]
        : [{ ...contre, debitCentimes: -c, creditCentimes: 0 }, { ...stock, debitCentimes: 0, creditCentimes: -c }]
    })
    return lignes.length ? [{ date: new Date(`${v.date}T00:00:00.000Z`), pieceRef: `INV-${v.id}`, libelle: `Variation des stocks au ${v.date.split('-').reverse().join('/')}`, lignes }] : []
  })
}
