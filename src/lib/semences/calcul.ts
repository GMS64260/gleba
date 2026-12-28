/**
 * PROMPT 06 — Calcul des besoins en semences, plants et caieux.
 *
 * Une seule fonction pure `calculerBesoin` couvre les 3 modes :
 *   - graine_directe : besoin_g  = surface_m2 × dose_g_par_m2 × (1 + marge)
 *   - plant_repique  : besoin_g  = (nb_plants / graines_par_gramme) × (1 + marge)
 *   - bulbe_caieu    : besoin_caieux = nb_plants, plus surface × caïeux/m² des
 *     cultures sans nombre de plants  (PAS de calcul en grammes)
 *
 * Le code de planification appelle ce helper en passant les valeurs déjà
 * agrégées par espèce/variété, ce qui rend la logique testable sans toucher
 * à la BDD.
 *
 * Audit Marc 2026-05-14 — Ajout du champ `uniteDose` pour distinguer
 * les dosages en g/m², plants/m², graines/godet ou caieux/m².
 */

export type ModeSemis = 'graine_directe' | 'plant_repique' | 'bulbe_caieu' | 'bouture'

export type UniteDose = 'g_m2' | 'pieces_m2' | 'graines_plant' | 'caieux_m2'

/**
 * `IGNORE`  : rien à commander (aucune surface, aucun plant) — hors plan.
 * `DONNEE_MANQUANTE` : la culture est bien planifiée mais le référentiel ne
 *   permet aucun calcul (pas de dose, pas de graines/g). QA cmswxo3ri : la
 *   Phacélie prévue sur 4 planches disparaissait purement et simplement de
 *   l'écran Semences et du total à commander, sans le moindre message — un
 *   engrais vert sans `doseSemis` retombait dans `IGNORE`, filtré comme « rien
 *   à faire ». Une donnée absente doit se voir, pas s'escamoter.
 */
export type StatutSemence = 'OK' | 'LOW' | 'MISSING' | 'IGNORE' | 'DONNEE_MANQUANTE' | 'SURFACE_MANQUANTE'

/**
 * Pourquoi un besoin planifié vaut zéro : le référentiel ne permet aucun calcul
 * (`referentiel` : dose, graines/g…) ou la culture n'a ni surface ni plants
 * exploitables (`dimension` : culture sans planche ou sans longueur).
 *
 * QA 2026-09-28 : « Radis — Dose = 1,5 g/m², Surface = 0,0 m², Statut = Dose
 * manquante », avec un bandeau qui renvoyait au référentiel. La dose était là ;
 * c'est la surface qui manquait. Les deux causes se corrigent à des endroits
 * différents, elles ont donc deux statuts.
 */
export type RaisonBesoinNul = 'referentiel' | 'dimension' | null

export interface BesoinSemenceInput {
  mode: ModeSemis | null | undefined
  /** Surface cumulée pour ce besoin (m²). */
  surfaceM2: number
  /** Nombre de plants cumulés pour ce besoin. */
  nbPlants: number
  /**
   * Mode `bulbe_caieu` : caïeux des cultures SANS nombre de plants, calculés à
   * la surface (surface × dose) culture par culture ; ils s'ajoutent à
   * `nbPlants`. Absent : besoin d'une seule culture, qui se compte à ses plants
   * ou, à défaut, à sa surface.
   */
  caieuxALaSurface?: number | null
  /** Dose recommandée (g/m²) — utilisée pour `graine_directe`. */
  doseGParM2?: number | null
  /** Densité de graines (graines/g) — utilisée pour `plant_repique`. */
  grainesParGramme?: number | null
  /** Marge de sécurité en pourcentage (0-100). Défaut : 15 %. */
  margeSecuritePct?: number | null
  /** Stock actuel en grammes (modes graine). */
  stockGrammes?: number | null
  /**
   * Stock compté dans l'unité du besoin : plants ou caïeux, et graines quand un
   * plant repiqué n'a pas de graines par gramme.
   */
  stockUnites?: number | null
  /**
   * Graines comptées en stock, sans poids mesuré. Un besoin de plants à repiquer
   * se compte aussi en graines : les deux se comparent alors graine à graine,
   * avant tout arrondi en grammes (35 graines suffisent à 35 godets).
   */
  grainesComptees?: number | null
  /**
   * Unité dans laquelle est exprimée `doseGParM2`. Permet de gérer les cas
   * où le référentiel donne ex. 2 graines/godet (pépinière) ou 4 plants/m²
   * (repiquage) ou 20 caieux/m² (ail). Si null, on retombe sur la convention
   * historique (g/m² en mode graine_directe, graines/g via `grainesParGramme`).
   */
  uniteDose?: UniteDose | null
  /** Taux de germination réaliste de l'espèce (mémo pour tooltip UI). */
  tauxGerminationPct?: number | null
}

export interface BesoinSemenceResult {
  mode: ModeSemis
  besoinGrammes: number      // 0 si mode bulbe_caieu
  besoinCaieux: number       // 0 si mode graine_*
  /** Nombre de graines à semer pour des plants à repiquer, marge comprise ; null si le besoin ne se compte pas en graines. */
  besoinGraines: number | null
  surfaceM2: number
  nbPlants: number
  margeSecuritePct: number
  stockGrammes: number
  stockUnites: number
  manqueGrammes: number      // max(0, besoinGrammes - stockGrammes)
  manqueCaieux: number       // max(0, besoinCaieux - stockUnites)
  /** Graines manquantes, null comme `besoinGraines`. */
  manqueGraines: number | null
  statut: StatutSemence
}

const DEFAULT_MARGE = 15

/** Un comptage entier ne gagne pas une unité à cause du flottant 200 × 1,1. */
export function quantiteEntiereAvecMarge(quantite: number, margePct: number): number {
  const majoree = quantite * (100 + Math.max(0, margePct)) / 100
  const entierProche = Math.round(majoree)
  const tolerance = 4 * Number.EPSILON * Math.max(1, Math.abs(majoree))
  return Math.abs(majoree - entierProche) <= tolerance ? entierProche : Math.ceil(majoree)
}

/**
 * Graines par gramme indicatives par espèce (≈ 1000 / PMG en g), pour les
 * variétés dont `nbGrainesG` n'est pas renseigné. Évite qu'un plant repiqué
 * tombe silencieusement à « 0 g / — à commander » (feedback testeur
 * cmpm700xw : chou kale sans dose). Sources : catalogues Kokopelli/ITAB.
 */
const GRAINES_PAR_GRAMME_DEFAUT: Record<string, number> = {
  chou: 330, "chou kale": 330, "chou pommé": 330, "chou-fleur": 330,
  "chou de bruxelles": 330, "chou brocoli": 330, "chou frisé": 330,
  "chou de chine": 400, "chou-rave": 330, brocoli: 330,
  tomate: 325, aubergine: 250, poivron: 150, piment: 150,
  laitue: 800, mâche: 800, roquette: 550, épinard: 100, mache: 800,
  poireau: 400, oignon: 250, échalote: 250, ciboulette: 800,
  carotte: 800, panais: 450, persil: 600, céleri: 2500, celeri: 2500,
  betterave: 50, radis: 100, navet: 400, fenouil: 250,
  concombre: 35, courgette: 7, courge: 5, melon: 35, "courge butternut": 5,
  basilic: 700, coriandre: 90, aneth: 700, thym: 6000,
  haricot: 4, "haricot vert": 4, "haricot sec": 4, "petit pois": 4, pois: 4, fève: 1, feve: 1,
}

/**
 * Retourne un nombre de graines/g indicatif pour une espèce (fallback quand
 * la variété n'a pas de PMG renseigné). null si inconnu.
 */
export function defaultGrainesParGramme(especeNom: string | null | undefined): number | null {
  if (!especeNom) return null
  const n = especeNom.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim()
  // Match exact puis par inclusion (ex. "Chou kale" → "chou").
  for (const [k, v] of Object.entries(GRAINES_PAR_GRAMME_DEFAUT)) {
    if (k.normalize("NFD").replace(/[̀-ͯ]/g, "") === n) return v
  }
  for (const [k, v] of Object.entries(GRAINES_PAR_GRAMME_DEFAUT)) {
    const kn = k.normalize("NFD").replace(/[̀-ͯ]/g, "")
    if (n.includes(kn) || kn.includes(n)) return v
  }
  return null
}

/**
 * Mode de propagation retenu quand l'espèce n'en déclare pas : une plantation
 * prévue veut des plants à produire, sinon la graine va en place.
 *
 * « Semences » et « Plants » avaient chacun leur défaut : la même courge était un
 * semis direct sur l'un et 29 plants à commander sur l'autre (fiche du 2026-12-27).
 */
export function modeDeSemisRetenu(modeSemis: string | null | undefined, plantationPrevue: boolean): { mode: string; deduit: boolean } {
  if (modeSemis) return { mode: modeSemis, deduit: false }
  return { mode: plantationPrevue ? 'plant_repique' : 'graine_directe', deduit: true }
}

/** Graines/g de la variété, à défaut la valeur indicative de son espèce : règle du besoin comme du stock. */
export function grainesParGrammeRetenues(
  nbGrainesG: number | null | undefined,
  especeNom: string | null | undefined,
): number | null {
  return nbGrainesG ?? defaultGrainesParGramme(especeNom)
}

/**
 * Dose de semis d'une culture et son unité : la même pour les besoins de
 * semences et pour leur coût. L'itinéraire rattaché prime sur l'espèce, mais il
 * n'exprime que des g/m² et des graines par plant : il ne la supplée que dans
 * ces unités, sinon des g/m² prendraient la place de pièces/m².
 */
export function doseDeSemis(
  espece: { modeSemis?: string | null; doseSemis?: number | null; uniteDose?: string | null } | null | undefined,
  itp: { doseSemis?: number | null; nbGrainesPlant?: number | null } | null | undefined,
): { dose: number | null; uniteDose: UniteDose | null; deLItineraire: boolean } {
  const uniteEspece = (espece?.uniteDose ?? null) as UniteDose | null
  const doseItp = (uniteEspece === 'graines_plant'
    ? itp?.nbGrainesPlant
    : uniteEspece === null || uniteEspece === 'g_m2' ? itp?.doseSemis : null) ?? null
  const dose = doseItp ?? espece?.doseSemis ?? (
    espece?.modeSemis === 'plant_repique' && uniteEspece === 'graines_plant' ? 1 : null
  )
  return { dose, uniteDose: doseItp !== null && uniteEspece === null ? 'g_m2' : uniteEspece, deLItineraire: doseItp !== null }
}

/**
 * Grammes de semences d'un SEMIS DIRECT dosé à la surface : surface × dose
 * (g/m²) de l'itinéraire, à défaut celle de l'espèce. Sans marge de sécurité.
 *
 * C'est la règle de « Semences nécessaires » (`planification.ts`). Le
 * récapitulatif de Semer, lui, ne comptait que des graines par plant : pour un
 * radis semé en ligne, il concluait « stock suffisant » avec 1 g là où 12 g
 * sont nécessaires (équipe debug, D101).
 *
 * `null` quand la règle ne s'applique pas : plant repiqué, bulbe, bouture,
 * dose exprimée autrement qu'en g/m², dose ou surface inconnue.
 */
export function besoinSemisDirectGrammes(args: {
  modeSemis?: string | null
  uniteDose?: string | null
  doseItp?: number | null
  doseEspece?: number | null
  surfaceM2?: number | null
}): number | null {
  if (args.modeSemis && args.modeSemis !== 'graine_directe') return null
  if (args.uniteDose && args.uniteDose !== 'g_m2') return null
  const dose = args.doseItp ?? args.doseEspece ?? null
  const surface = args.surfaceM2 ?? 0
  if (dose == null || !(dose > 0) || !(surface > 0)) return null
  return surface * dose
}

export function calculerBesoin(input: BesoinSemenceInput): BesoinSemenceResult {
  const mode: ModeSemis = (input.mode ?? 'graine_directe') as ModeSemis
  const marge = Math.max(0, input.margeSecuritePct ?? DEFAULT_MARGE)
  const margeFactor = 1 + marge / 100

  const surfaceM2 = Math.max(0, input.surfaceM2 ?? 0)
  const nbPlants = Math.max(0, input.nbPlants ?? 0)
  const stockGrammes = Math.max(0, input.stockGrammes ?? 0)
  const stockUnites = Math.max(0, input.stockUnites ?? 0)

  let besoinGrammes = 0
  let besoinCaieux = 0
  let besoinGraines: number | null = null
  let raisonBesoinNul: RaisonBesoinNul = null

  // L'unité de la dose détermine l'interprétation. Si le référentiel ne la
  // précise pas, on retombe sur la convention historique (g/m² en mode
  // graine_directe).
  const uniteDose: UniteDose | null = input.uniteDose ?? null

  switch (mode) {
    case 'graine_directe': {
      const dose = input.doseGParM2 ?? 0
      if (dose > 0 && surfaceM2 > 0) {
        if (uniteDose === 'pieces_m2') {
          // Dose = plants/m² : on commande des plants/boutures (unités entières)
          besoinCaieux = quantiteEntiereAvecMarge(surfaceM2 * dose, marge)
        } else {
          // g/m² par défaut
          besoinGrammes = arrondiGrammes(surfaceM2 * dose * margeFactor)
        }
      } else {
        raisonBesoinNul = dose > 0 ? 'dimension' : 'referentiel'
      }
      break
    }

    case 'plant_repique': {
      // Deux conventions selon le référentiel :
      // - uniteDose=graines_plant : `doseGParM2` est en graines/godet,
      //   total = nbPlants × graines/godet, converti en grammes via
      //   grainesParGramme (de la variété). Si pas de graines/g connu,
      //   on commande en unités (besoinCaieux).
      // - sinon : ancien comportement nbPlants / grainesParGramme.
      const gpg = input.grainesParGramme ?? 0
      if (uniteDose === 'graines_plant') {
        const grainesPlant = input.doseGParM2 ?? 1
        const totalGraines = nbPlants * grainesPlant
        if (totalGraines > 0) {
          besoinGraines = quantiteEntiereAvecMarge(totalGraines, marge)
          if (gpg > 0) besoinGrammes = arrondiGrammes((totalGraines / gpg) * margeFactor)
          else besoinCaieux = besoinGraines
        } else {
          raisonBesoinNul = 'dimension'
        }
      } else if (gpg > 0 && nbPlants > 0) {
        besoinGraines = quantiteEntiereAvecMarge(nbPlants, marge)
        besoinGrammes = arrondiGrammes((nbPlants / gpg) * margeFactor)
      } else {
        raisonBesoinNul = gpg > 0 ? 'dimension' : 'referentiel'
      }
      break
    }

    case 'bulbe_caieu': {
      // Feedback Marc 2026-05-16 — V3 Bug 7 : pour l'oignon, l'ail ou la
      // pomme de terre planté(e)s en bulbille/tubercule, 1 caïeu = 1
      // plant. La règle « surface × dose_caieux/m² » donnait 991
      // caïeux pour 30 m² alors que `nbPlants` valait 414, ce qui
      // confondait l'utilisateur (les deux KPIs sont censés représenter
      // la même chose). On privilégie désormais `nbPlants × marge`
      // quand `nbPlants > 0`, et on retombe sur `surface × dose` seulement
      // si la culture n'a pas de nbRangs/espacement saisis.
      //
      // Revue du 2026-12-19 : ce choix se fait par CULTURE. Fait sur le cumul
      // d'une variété, dix caïeux saisis sur une planche effaçaient les cent
      // calculés à la surface d'une autre (`caieuxALaSurface`).
      const aLaSurface = input.caieuxALaSurface
        ?? (nbPlants > 0 || uniteDose !== 'caieux_m2' ? 0 : surfaceM2 * Math.max(0, input.doseGParM2 ?? 0))
      // Au millionième : un cumul de surfaces flottantes n'ajoute pas un caïeu.
      const caieux = Math.round((nbPlants + Math.max(0, aLaSurface)) * 1e6) / 1e6
      if (caieux > 0) {
        besoinCaieux = quantiteEntiereAvecMarge(caieux, marge)
      } else {
        besoinCaieux = 0
        raisonBesoinNul = surfaceM2 > 0 ? 'referentiel' : 'dimension'
      }
      break
    }

    case 'bouture': {
      // Boutures : comptage en unités sans marge.
      besoinCaieux = nbPlants
      if (nbPlants === 0) raisonBesoinNul = 'dimension'
      break
    }
  }

  const manqueCaieux = Math.max(0, besoinCaieux - stockUnites)
  let manqueGrammes = Math.max(0, arrondiGrammes(besoinGrammes - stockGrammes, besoinGrammes))
  let manqueGraines: number | null = null
  let stockGraines = stockGrammes
  if (besoinGraines !== null) {
    const gpg = input.grainesParGramme ?? 0
    const comptees = Math.max(0, input.grainesComptees ?? 0)
    if (!(gpg > 0)) {
      manqueGraines = manqueCaieux
    } else if (comptees > 0) {
      stockGraines = comptees
      manqueGraines = Math.max(0, besoinGraines - comptees)
      manqueGrammes = grammesPour(manqueGraines, gpg)
    } else {
      // Poids mesuré : les graines qu'il contient, au plus près.
      manqueGraines = manqueGrammes > 0 ? Math.max(1, besoinGraines - Math.floor(stockGrammes * gpg + 1e-6)) : 0
      if (manqueGraines > 0) manqueGrammes = Math.max(manqueGrammes, grammesPour(manqueGraines, gpg))
    }
  }

  return {
    mode,
    besoinGrammes,
    besoinCaieux,
    besoinGraines,
    surfaceM2,
    nbPlants,
    margeSecuritePct: marge,
    stockGrammes,
    stockUnites,
    manqueGrammes,
    manqueCaieux,
    manqueGraines,
    // Le statut suit la quantité à commander : jamais « Insuffisant » pour rien à acheter.
    statut: computeStatut(
      besoinGrammes > 0
        ? { besoin: besoinGrammes, stock: stockGraines, manque: manqueGrammes }
        : { besoin: besoinCaieux, stock: stockUnites, manque: manqueCaieux },
      // QA cmswxo3ri — une culture planifiée sans dose au référentiel n'est pas
      // « rien à commander » : c'est une donnée manquante, qui doit rester
      // visible à l'écran au lieu d'être filtrée avec les lignes hors plan.
      surfaceM2 > 0 || nbPlants > 0,
      raisonBesoinNul,
    ),
  }
}

/** Statut d'un besoin planifié dont le calcul ne donne rien, selon la cause. */
function statutBesoinNul(cultureplanifiee: boolean, raison: RaisonBesoinNul): StatutSemence {
  if (!cultureplanifiee) return 'IGNORE'
  return raison === 'dimension' ? 'SURFACE_MANQUANTE' : 'DONNEE_MANQUANTE'
}

function computeStatut(
  { besoin, stock, manque }: { besoin: number; stock: number; manque: number },
  cultureplanifiee: boolean,
  raisonBesoinNul: RaisonBesoinNul,
): StatutSemence {
  if (besoin === 0) return statutBesoinNul(cultureplanifiee, raisonBesoinNul)
  if (stock === 0) return 'MISSING'
  return manque > 0 ? 'LOW' : 'OK'
}

/**
 * Au centigramme, et plus finement sous le gramme : une graine de tomate pèse
 * 0,003 g, arrondie à zéro son besoin passait pour une dose manquante.
 * `echelle` : le besoin dont la quantité est tirée.
 */
function arrondiGrammes(n: number, echelle = n): number {
  const precision = echelle < 1 ? 1e6 : 100
  return Math.round(n * precision) / precision
}

/**
 * Poids à acheter pour un nombre de graines, arrondi au-dessus : au plus près, l'achat
 * conseillé laissait la ligne « Insuffisant » (QA cmy7ph91g, 2026-12-28).
 */
function grammesPour(graines: number, grainesParGramme: number): number {
  return Math.max(0, Math.ceil((graines / grainesParGramme) * 1e6 - 1e-3)) / 1e6
}
