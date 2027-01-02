/**
 * À quoi ressemblent les bêtes d'un lot : ce qu'il faut à la vue 3D pour les
 * dessiner, sans leur nom ni leur numéro. Module pur.
 *
 * Seul le dessin en dépend : une race qu'on ne reconnaît pas prend l'allure la
 * plus courante de son espèce, et une espèce sans modèle n'est pas dessinée.
 */
import { especeBaseConnue } from "@/lib/elevage/espece-base"

export type Stature = "femelle" | "male" | "petit"

/** Des bêtes qui se dessinent pareil. */
export interface Allure {
  /** Modèle du catalogue 3D, « chevre/alpine ». */
  modele: string
  stature: Stature
  nombre: number
}

type Races = readonly (readonly [motif: RegExp, race: string])[]
interface Genre {
  /** Famille de modèles, et race montrée quand rien ne dit laquelle. */
  famille: string
  defaut: string
  races?: Races
  /** La couleur notée sur la fiche décide aussi : un chat sans race a une robe. */
  robes?: Races
  /** Stature que dit déjà le nom de l'espèce : un bouc, un agneau. */
  stature?: Stature
  /** Durée de l'enfance (jours), quand ce n'est pas celle de la famille. */
  jeunesse?: number
}

const CHEVRE: Genre = { famille: "chevre", defaut: "commune", races: [[/alpin/, "alpine"], [/saanen/, "saanen"], [/poitevin/, "poitevine"], [/\brove/, "rove"], [/provencal/, "provencale"]] }
const MOUTON: Genre = { famille: "mouton", defaut: "commune", races: [[/lacaun/, "lacaune"], [/merinos/, "merinos"], [/solognot/, "solognote"], [/suffolk/, "suffolk"]] }
const BOVIN: Genre = { famille: "bovin", defaut: "limousine", races: [
  [/normand/, "normande"], [/limousin/, "limousine"], [/charolais/, "charolaise"], [/salers/, "salers"], [/montbeliard/, "montbeliarde"], [/holstein/, "holstein"], [/aubrac/, "aubrac"],
] }
const PORC: Genre = { famille: "porc", defaut: "large_white", races: [
  [/\bnain|kunekune|vietnamien|gottingen|juliana|mini.?pig/, "nain"], [/gascon/, "gascon"], [/bayeux/, "bayeux"], [/cul.?noir/, "culnoir_limousin"], [/duroc/, "duroc"],
] }
const POULE: Genre = { famille: "poule", defaut: "rousse", races: [
  [/marans/, "marans"], [/sussex/, "sussex"], [/wyandotte/, "wyandotte"], [/coucou/, "coucou"], [/orpington/, "orpington"], [/leghorn/, "leghorn"], [/bresse/, "bresse"], [/\bchair/, "chair"],
] }
const EQUIN: Genre = { famille: "equin", defaut: "selle", races: [
  [/\btrait|percheron|comtois|breton|ardennais|boulonnais|auxois|\bcob\b/, "trait"], [/poney|shetland|haflinger|fjord|islandais/, "poney"],
] }
const propre = (famille: string, defaut: string, plus: Partial<Genre> = {}): Genre => ({ famille, defaut, ...plus })

const GENRES = new Map<string, Genre>(Object.entries({
  chevre: CHEVRE, bouc: { ...CHEVRE, stature: "male" }, chevreau: { ...CHEVRE, stature: "petit" },
  brebis: MOUTON, mouton: MOUTON, belier: { ...MOUTON, stature: "male" }, agneau: { ...MOUTON, stature: "petit" },
  vache: BOVIN, taureau: { ...BOVIN, stature: "male" }, veau: { ...BOVIN, stature: "petit" },
  cochon: PORC, porc: PORC, porcelet: { ...PORC, stature: "petit" },
  poule: POULE, poulet: { ...POULE, defaut: "chair" },
  canard: propre("palmipede", "rouen"), oie: propre("palmipede", "toulouse"), dinde: propre("gallinace", "dinde"), pintade: propre("gallinace", "pintade"), caille: propre("gallinace", "caille", { jeunesse: 21 }),
  lapin: propre("lapin", "blanc", { races: [[/\bnain|belier|angora|tete de lion|fuzzy|hermine|polonais/, "nain"], [/papillon/, "papillon"], [/geant/, "geant"], [/fauve/, "fauve"], [/californien/, "californien"]] }),
  cheval: EQUIN, poney: propre("equin", "poney"), ane: propre("equin", "ane"), mulet: propre("equin", "mulet"),
  chien: propre("chien", "labrador", { races: [
    [/montagne des pyrenees|patou|saint.bernard|terre.neuve|leonberg|samoyede|berger blanc|malamute/, "patou"],
    [/berger (allemand|belge)|malinois|loup|beauceron|doberman|rottweiler|husky|akita/, "berger_allemand"],
    [/terrier|teckel|bichon|coton|chihuahua|carlin|shih|lhassa|spitz|nain|cavalier|caniche|corgi|shiba|basenji|cocker|bouledogue/, "terrier"],
    [/border|colley|berger|briard|sheltie|bouvier|setter|epagneul|springer|barbet/, "border"],
    [/beagle|basset|gascogne|griffon|ridgeback|braque|pointer|courant|dalmatien|whippet|greyhound|weimaraner/, "courant"],
  ] }),
  chat: propre("chat", "tigre", {
    races: [
      [/siamois|\bthai|oriental|balinais|tonkinois|birmanie|ragdoll|snowshoe|neva/, "siamois"], [/chartreux|bleu russe|korat|nebelung|british shorthair/, "chartreux"], [/bombay|burmese/, "noir"], [/abyssin|somali/, "roux"],
      [/persan|maine|norvegien|siberien|angora|longhair|highland|ragamuffin|selkirk|laperm|\bvan\b|exotic/, "poil_long"],
    ],
    robes: [[/blanc|bicolore|tricolore|ecaille|calico|\bpie\b/, "bicolore"], [/noir/, "noir"], [/\broux|rousse|orange|creme/, "roux"], [/bleu|\bgris\b(?! tigre)/, "chartreux"]],
  }),
  furet: propre("chat", "furet"),
  rat: propre("rongeur", "rat", { robes: [[/blanc|albinos/, "rat_blanc"]] }), souris: propre("rongeur", "souris", { robes: [[/blanc|albinos/, "souris_blanche"]] }),
  cobaye: propre("rongeur", "cobaye", { robes: [[/\broux|rousse|rouge/, "cobaye_roux"]] }),
  gerbille: propre("rongeur", "gerbille"), hamster: propre("rongeur", "hamster"), chinchilla: propre("rongeur", "chinchilla"), octodon: propre("rongeur", "octodon"),
  perruche: propre("voliere", "perruche"), calopsitte: propre("voliere", "calopsitte"), inseparable: propre("voliere", "inseparable"), perroquet: propre("voliere", "perroquet"), canari: propre("voliere", "canari"), mandarin: propre("voliere", "mandarin"),
  gecko: propre("rampant", "gecko_leopard", { races: [[/crete/, "gecko_crete"]] }), pogona: propre("rampant", "pogona"),
  axolotl: propre("rampant", "axolotl", { robes: [[/sauvage|noir|brun/, "axolotl_sauvage"]] }),
  serpent: propre("serpent", "serpent_des_bles"), python: propre("serpent", "python_royal"), tortue: propre("tortue", "hermann"),
  escargot: propre("escargot", "gros_gris", { races: [[/petit/, "petit_gris"]] }),
} satisfies Record<string, Genre>))

/** Jours en dessous desquels une bête a encore l'allure d'un petit. */
const JEUNESSE: Record<string, number> = {
  chevre: 120, mouton: 120, bovin: 210, porc: 90, equin: 240, poule: 36, palmipede: 36, gallinace: 45, lapin: 60, chien: 150, chat: 150, rongeur: 30,
}
const JOUR = 86_400_000
/** Passé cet âge (ms), toute bête se dessine adulte. */
export const ENFANCE_MAX = Math.max(...Object.values(JEUNESSE)) * JOUR

const replier = (texte: string | null | undefined) =>
  (texte ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/_/g, " ")

/** La race du premier texte qui en nomme une : la fiche de la bête, puis l'espèce choisie. */
const reconnaitre = (textes: readonly (string | null | undefined)[], races: Races = []) => {
  for (const texte of textes.map(replier)) {
    const trouvee = texte && races.find(([motif]) => motif.test(texte))
    if (trouvee) return trouvee[1]
  }
}

interface EspeceLue { id: string; nom?: string | null }
export interface BeteLue {
  especeAnimaleId?: string | null
  race?: string | null
  raceAnimale?: { nom: string } | null
  sexe?: string | null
  dateNaissance?: Date | null
  couleur?: string | null
}
/** Des petits nés dans le lot, que nul n'a encore enregistrés un à un. */
export interface NaissanceLue { date: Date; nombre: number }

/** Modèle et stature d'une bête, ou d'une tête du lot que personne n'a décrite ; nul pour une espèce sans modèle. */
function decrire(espece: EspeceLue, bete: BeteLue, maintenant: Date): Omit<Allure, "nombre"> | null {
  const genre = GENRES.get(especeBaseConnue(espece.id) ?? "")
  if (!genre) return null
  const { famille, defaut, races, robes, stature, jeunesse = JEUNESSE[famille] ?? 0 } = genre
  const race = reconnaitre([bete.raceAnimale?.nom, bete.race, espece.id, espece.nom], races) ?? reconnaitre([bete.couleur, bete.race, bete.raceAnimale?.nom], robes) ?? defaut
  // Sans date de naissance, un agneau reste un agneau, même quand on connaît son sexe.
  const petit = bete.dateNaissance ? maintenant.getTime() - bete.dateNaissance.getTime() < jeunesse * JOUR : stature === "petit"
  const sexe = bete.sexe === "male" || bete.sexe === "femelle" ? bete.sexe : stature
  return {
    modele: `${famille}/${race}`,
    // Une bête au sexe inconnu se dessine en femelle : un troupeau de laitières ne se couvre pas de cornes.
    stature: petit ? "petit" : sexe === "male" ? "male" : "femelle",
  }
}

/**
 * Allures d'un lot de `tetes` bêtes, les plus nombreuses d'abord. Les bêtes
 * enregistrées une à une se montrent telles qu'elles sont, puis les petits nés dans
 * le lot (`naissances`, les derniers nés d'abord) ; les autres têtes ont l'allure de
 * l'espèce du lot. Jamais plus de bêtes que le lot n'en compte.
 *
 * Rien ne dit quelles têtes sans fiche ont quitté le lot. On ne montre donc pas plus
 * de petits que le lot n'a de têtes au-delà de son arrivée (`arrivees`) : une fois les
 * agneaux vendus, il reste les brebis.
 */
export function allures(lot: { espece: EspeceLue; tetes: number; arrivees?: number; naissances?: readonly NaissanceLue[] }, betes: readonly BeteLue[], maintenant: Date): Allure[] {
  const groupes = new Map<string, Allure>()
  const ajouter = (a: Omit<Allure, "nombre"> | null, nombre: number) => {
    if (!a || nombre <= 0) return
    const cle = `${a.modele}/${a.stature}`, groupe = groupes.get(cle)
    if (groupe) groupe.nombre += nombre
    else groupes.set(cle, { ...a, nombre })
  }
  const presentes = betes.slice(0, Math.max(0, lot.tetes))
  for (const b of presentes) ajouter(decrire(b.especeAnimaleId && b.especeAnimaleId !== lot.espece.id ? { id: b.especeAnimaleId } : lot.espece, b, maintenant), 1)
  let reste = lot.tetes - presentes.length, enPlus = lot.tetes - (lot.arrivees ?? 0)
  for (const { date, nombre } of lot.naissances ?? []) {
    const petits = Math.max(0, Math.min(reste, enPlus, nombre))
    ajouter(decrire(lot.espece, { dateNaissance: date }, maintenant), petits)
    reste -= petits
    enPlus -= petits
  }
  ajouter(decrire(lot.espece, {}, maintenant), reste)
  return [...groupes.values()].sort((a, b) => b.nombre - a.nombre || (a.modele + a.stature).localeCompare(b.modele + b.stature))
}
