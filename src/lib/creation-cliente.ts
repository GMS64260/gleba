/**
 * Clé de création, côté écran.
 *
 * Une pesée enregistrée dont la réponse se perd affiche « Pas de connexion ».
 * L'utilisateur recommence, et la même cagette compte deux fois (fiche du
 * 2026-12-27). Chaque création (`POST /api/…`) porte donc une clé, gardée tant
 * que le serveur n'a pas répondu : l'essai suivant la reprend, et la route
 * (`creationRejouable`, `src/lib/api/creation-rejouable.ts`) rend la première
 * réponse au lieu de créer. Une fois répondue, la clé est oubliée : deux
 * saisies voulues, même identiques, restent deux saisies.
 *
 * Une clé restée sans réponse peut servir longtemps après : la seconde cagette
 * de 12 kg reprenait celle de la première, et l'écran l'annonçait enregistrée
 * alors que rien n'était ajouté (contre-revue du 2026-12-28). Quand le serveur
 * rend une réponse déjà donnée, `encoreUne` demande donc si c'est la même.
 *
 * `SessionProvider` l'installe une fois pour tous les écrans.
 */
import { commencerPesee, terminerPesee } from './recolte/reprise-pesee'

export const ENTETE_CLE_CREATION = 'x-cle-creation'
/** Posé par le serveur quand la clé attend encore son résultat : l'écran la garde. */
export const ENTETE_CREATION_EN_COURS = 'x-creation-en-cours'
/** Posé par le serveur quand il rend la réponse d'un envoi précédent : l'instant de cet envoi. */
export const ENTETE_DEJA_CREE = 'x-creation-deja-faite'
/** Le premier envoi est enregistré, et celui-ci dit autre chose. */
export const DEJA_ENREGISTRE = 'DEJA_ENREGISTRE'
/** L'envoi avait abouti, puis a été annulé (`api/cle-annulee.ts`) : il n'est pas refait, l'écran prend une clé neuve. */
export const CODE_ENVOI_ANNULE = 'ENVOI_ANNULE'

/** Statuts d'une passerelle : la demande a pu aboutir sans que sa réponse revienne. */
export const STATUTS_SANS_VERDICT: readonly number[] = [502, 503, 504]
/**
 * Vrai quand on ne sait pas si l'envoi a enregistré : coupure (`TypeError` du navigateur), ou réponse reçue
 * sans la fiche créée (« Confirmation … incomplète », levée plus bas). L'écran dit alors « Réponse non
 * reçue » et relit sa liste, au lieu d'annoncer un refus (contre-relecture du 2027-01-01).
 */
export const envoiIncertain = (erreur: unknown): boolean =>
  erreur instanceof TypeError || (erreur instanceof Error && /^Confirmation .* incomplète/.test(erreur.message))

/**
 * Créations dont la clé doit survivre à un rechargement de la page : adresse → geste qui nomme sa portée
 * (`porteeDeCreation`, `src/lib/api/portee-creation.ts`).
 */
export const GESTES_PAR_ADRESSE = {
  '/api/consommations': 'sortie',
  '/api/cultures': 'culture',
  '/api/interventions': 'intervention',
  '/api/comptabilite/factures': 'facture',
  '/api/comptabilite/depenses-manuelles': 'depense-manuelle',
  '/api/comptabilite/ventes-manuelles': 'vente-manuelle',
  '/api/elevage/ventes': 'vente-elevage',
  '/api/elevage/stock-oeufs': 'sortie-oeufs',
  '/api/elevage/stock-ruche': 'sortie-ruche',
} as const
export type AdresseAPortee = keyof typeof GESTES_PAR_ADRESSE

/** `portee` : celle sous laquelle la clé est gardée dans le navigateur, si elle l'est. */
type Envoi = { cle: string; corps: unknown; enVol: boolean; expiration?: number; portee?: string }

/** Options locales du formulaire, retirées avant l'envoi au réseau. */
export type OptionsCreation = RequestInit & {
  porteePesee?: string
  /**
   * Arrosage noté avec ses litres : même reprise que la pesée. Réponse perdue,
   * page rechargée, mêmes 50 L ressaisis : sans clé retrouvée, le registre en
   * comptait 100 et le conseil baissait d'un cran (fiche du 2026-12-31).
   */
  porteeArrosage?: string
  /**
   * Portée donnée par l'écran pour cet envoi, quand l'adresse sert à plusieurs gestes et que la clé ne vaut
   * que pour l'un d'eux : l'avoir d'une facture part à l'adresse des factures, et sa clé ne doit pas être
   * reprise par la création d'une autre pièce (fiche du 2026-12-31 : deux avoirs pour une seule remise).
   */
  porteeEnvoi?: string
  avantSecondePesee?: (premiere: { id: number; unite?: string }) => void
}

/**
 * Portée sous laquelle garder la clé des créations d'une adresse, pour un écran
 * qui la reçoit avec sa lecture et n'a pas à la répéter à chaque envoi. Une
 * sortie de stock dont la réponse se perd, la page rechargée « comme après une
 * fermeture sur mobile », la même perte ressaisie : sans clé retrouvée, le stock
 * était débité deux fois (fiche du 2026-12-31).
 */
const porteesParAdresse = new Map<string, string>()
export function garderSousPortee(chemin: string, portee: string | null | undefined): void {
  if (portee) porteesParAdresse.set(chemin, portee)
  else porteesParAdresse.delete(chemin)
}

/**
 * En-tête d'une lecture : les portées des créations que ses écrans envoient ensuite, sous la forme
 * `/api/adresse=portée;/api/autre=portée`. Une même création part de plusieurs écrans (une culture : le
 * formulaire, le plan du jardin, l'assistant), qui ne lisent pas les mêmes listes ; posée par le serveur
 * sur ces lectures (`avecPortees`, `src/lib/api/portee-creation.ts`) et relevée ici pour tous, la portée
 * n'a pas à être recopiée écran par écran.
 */
export const ENTETE_PORTEES_CREATION = 'x-portees-creation'
function noterPortees(valeur: string | null | undefined): void {
  if (!valeur) return
  for (const paire of valeur.split(';')) {
    const [chemin, portee] = paire.split('=')
    if (chemin?.startsWith('/api/') && /^[0-9a-f]{64}$/.test(portee ?? '')) porteesParAdresse.set(chemin, portee)
  }
}

/** À la connexion : elle ne recharge pas la page, et les portées du compte précédent resteraient en mémoire. */
export const oublierPortees = (): void => porteesParAdresse.clear()

/** Lecture qui ne rend que ces portées, et le temps qu'un envoi l'attend. */
const ADRESSE_PORTEES = '/api/portees-creation'
const ATTENTE_PORTEES_MS = 5_000
let lecturePortees: Promise<void> | null = null
/**
 * Portée d'une adresse au moment d'y envoyer. L'écran la reçoit d'ordinaire avec sa liste, mais le formulaire
 * s'ouvre et se valide avant que la liste n'arrive : sans portée, la clé restait en mémoire seule, et la même
 * saisie refaite après rechargement comptait deux fois (recette du 2027-01-01 : vente de six œufs, achat de
 * 23,47 €, binage). L'envoi la demande donc quand il ne l'a pas. Lecture refusée, coupée ou trop longue : il
 * part sans elle, et sa reprise ne vaut que dans la page ouverte.
 */
async function porteeDe(brut: typeof fetch, chemin: string): Promise<string | undefined> {
  if (!porteesParAdresse.has(chemin) && chemin in GESTES_PAR_ADRESSE) {
    lecturePortees ??= (async () => {
      const arret = new AbortController()
      const minuterie = setTimeout(() => arret.abort(), ATTENTE_PORTEES_MS)
      try {
        noterPortees((await brut(ADRESSE_PORTEES, { signal: arret.signal }))?.headers?.get?.(ENTETE_PORTEES_CREATION))
      } catch {
        // L'envoi lui-même dira s'il n'y a pas de réseau.
      } finally {
        clearTimeout(minuterie)
        lecturePortees = null
      }
    })()
    await lecturePortees
  }
  return porteesParAdresse.get(chemin)
}

/**
 * Action portée par le corps, pour les adresses qui en servent plusieurs (banque : ajouter un compte,
 * importer un relevé, synchroniser). L'envoi sans réponse d'une action n'est repris que par la même :
 * « Ajouter » resté sans réponse, l'import suivant partait avec sa clé, sa réponse la libérait, et
 * « Ajouter » repressé créait un second compte sans question (contre-revue du 2026-12-31).
 */
function actionDe(corps: unknown): string | null {
  if (typeof corps !== 'string' || !corps.includes('"action"')) return null
  try {
    const action = (JSON.parse(corps) as { action?: unknown } | null)?.action
    return typeof action === 'string' ? action : null
  } catch { return null }
}

/**
 * Cultures visées par un envoi d'arrosage. Deux envois qui en partagent une notent la même planche,
 * quels que soient l'écran, les litres ou le nombre de cultures cochées.
 */
function culturesDe(corps: unknown): number[] | null {
  if (typeof corps !== 'string') return null
  try {
    const c = JSON.parse(corps) as { cultureIds?: unknown; cultureId?: unknown } | null
    const ids = Array.isArray(c?.cultureIds) ? c.cultureIds : typeof c?.cultureId === 'number' ? [c.cultureId] : null
    return ids?.length && ids.every((id) => typeof id === 'number') ? ids as number[] : null
  } catch { return null }
}

export function avecCleDeCreation(brut: typeof fetch, encoreUne: (premier: Date) => Promise<boolean> = async () => false): typeof fetch {
  /** Envois sans réponse, par adresse. */
  const sansReponse = new Map<string, Envoi[]>()
  const envoyer: typeof fetch = async (entree, init) => {
    if (typeof entree !== 'string' || !entree.startsWith('/api/') || entree.startsWith('/api/auth/')) return brut(entree, init)
    if (init?.method?.toUpperCase() !== 'POST') {
      const lue = await brut(entree, init)
      // Une lecture peut porter les portées des créations que son écran enverra ensuite.
      if (!init?.method || init.method.toUpperCase() === 'GET') noterPortees(lue?.headers?.get?.(ENTETE_PORTEES_CREATION))
      return lue
    }
    const chemin = entree.split('?')[0]
    const { porteePesee, porteeArrosage, porteeEnvoi, avantSecondePesee, ...options } = init as OptionsCreation
    const portee = chemin === '/api/recoltes' ? porteePesee : chemin === '/api/cultures/irriguer' ? porteeArrosage : porteeEnvoi ?? await porteeDe(brut, chemin)
    // Un arrosage se note depuis plusieurs écrans (Tâches, Irriguer, calendrier,
    // conseiller, plan) et, sur Irriguer, depuis chaque culture d'une planche :
    // en mémoire ses envois sans réponse restent rangés sous la seule adresse,
    // pour qu'un essai refait ailleurs reprenne la clé et reçoive la question ou
    // le refus du serveur. Sa portée n'ajoute que la survie au rechargement.
    const adresse = portee && chemin === '/api/recoltes' ? `${chemin}:${portee}` : chemin
    const envois = sansReponse.get(adresse) ?? []
    sansReponse.set(adresse, envois)
    for (let i = envois.length - 1; i >= 0; i--) {
      const e = envois[i]
      if (!e.enVol && e.expiration !== undefined && e.expiration <= Date.now()) envois.splice(i, 1)
    }
    // Sous la même adresse, deux planches ne se confondent pas : l'envoi d'une planche ne reprend que les
    // envois de sa portée, ou ceux qu'un écran sans portée a laissés. Sinon l'arrosage de la planche B
    // reprenait la clé de la planche A (faux refus), ou celui de A, après rechargement, la clé de B (100 L).
    // Un envoi laissé sans portée (plan du jardin, conseiller) n'est repris par une planche que s'il vise
    // une de ses cultures : sinon la planche A, ressaisie après rechargement, prenait la clé d'un envoi de
    // la planche B au lieu de la sienne, gardée sous sa portée (contre-revue du 2026-12-31).
    // Et c'est la planche, pas le contenu, qui fait le même arrosage : noté depuis le plan pour la planche
    // entière puis depuis Irriguer pour une de ses cultures, ou avec d'autres litres, il garde sa clé.
    // Sans portée non plus, la planche B ne reprend pas la clé de la planche A : elle recevait un refus,
    // qui libérait la clé de A, et A ressaisie comptait deux fois (contre-revue du 2027-01-01).
    const action = actionDe(init.body)
    const cultures = chemin === '/api/cultures/irriguer' ? culturesDe(init.body) : null
    const memeCible = (e: Envoi) => {
      const autres = cultures ? culturesDe(e.corps) : null
      return cultures && autres ? autres.some((id) => cultures.includes(id)) : e.corps === init.body
    }
    // Un envoi sans portée ne reprend pas non plus la clé d'un envoi gardé sous une portée, sauf s'il dit la
    // même chose : un avoir resté sans réponse, puis la création d'une facture à la même adresse, et la
    // facture partait avec la clé de l'avoir. Refusée à tort, elle libérait cette clé, et l'avoir ressaisi
    // après rechargement était émis une seconde fois (contre-relecture du 2027-01-01).
    const parents = (portee ? envois.filter((e) => e.portee === portee || (!e.portee && memeCible(e)))
      : cultures ? envois.filter(memeCible) : envois.filter((e) => !e.portee || e.corps === init.body))
      .filter((e) => actionDe(e.corps) === action)
    // Même contenu d'abord ; à défaut, le plus ancien resté sans réponse : corrigé
    // entre-temps, il ne doit pas non plus créer un second enregistrement.
    const libres = parents.filter((e) => !e.enVol)
    let envoi = libres.find((e) => e.corps === init.body) ?? libres[0]
    if (!envoi) {
      // La même pesée est déjà partie et attend sa réponse (écran quitté puis
      // rouvert pendant un envoi lent) : elle garde sa clé, sous une entrée à
      // part, et le serveur attend le premier envoi. Une clé neuve créait un
      // second lot (contre-revue du 2026-12-31).
      const enVol = portee ? parents.find((e) => e.enVol && e.corps === init.body) : undefined
      const cle = enVol ? { cle: enVol.cle, expiration: enVol.expiration, portee: enVol.portee }
        : portee && !parents.length ? { ...commencerPesee(portee), portee } : { cle: crypto.randomUUID() }
      envoi = { ...cle, corps: init.body, enVol: true }
      envois.push(envoi)
    }
    Object.assign(envoi, { corps: init.body, enVol: true })
    const headers = new Headers(init.headers)
    headers.set(ENTETE_CLE_CREATION, envoi.cle)
    let terminer = false
    try {
      const reponse = await brut(entree, { ...options, headers })
      // Un fetch peut réussir dès les en-têtes puis perdre le corps en route.
      // Seul le lot effectivement relu confirme la pesée.
      const lot = portee && reponse.ok ? await reponse.clone().json().catch(() => null) : null
      // Ce que la réponse doit porter pour valoir confirmation : le lot pesé, ou l'intervention d'arrosage créée.
      // Les routes d'élevage rendent leur fiche sous `data` : le mouvement de stock d'œufs (clé texte), la vente.
      const arrosage = chemin === '/api/cultures/irriguer'
      const confirmee = arrosage ? Number.isSafeInteger(lot?.interventionId)
        : chemin === '/api/elevage/stock-oeufs' ? typeof lot?.data?.id === 'string' && lot.data.id !== ''
        : chemin === '/api/elevage/ventes' || chemin === '/api/comptabilite/factures' ? Number.isSafeInteger(lot?.data?.id)
        // La sortie de la ruche rend l'opération qui regroupe ses mouvements.
        : chemin === '/api/elevage/stock-ruche' ? typeof lot?.operationId === 'string' && lot.operationId !== ''
        : Number.isSafeInteger(lot?.id)
      if (portee && reponse.ok && !confirmee) {
        throw new Error(`Confirmation ${arrosage ? 'de l’arrosage' : chemin === '/api/recoltes' ? 'de la pesée' : 'de l’enregistrement'} incomplète. Réessayez avec les mêmes valeurs.`)
      }
      const premier = reponse.headers.get(ENTETE_DEJA_CREE)
      if (premier && await encoreUne(new Date(premier))) {
        // La première compte aussi, même si la seconde rencontre une coupure.
        if (lot) avantSecondePesee?.(lot)
        terminer = true
      } else {
        // Une passerelle, une session expirée ou un envoi encore en cours
        // ne disent pas si la première tentative a créé le lot.
        terminer = reponse.status < 500 && !reponse.headers.has(ENTETE_CREATION_EN_COURS)
          && !(portee && [401, 403, 408, 429].includes(reponse.status))
        return reponse
      }
    } finally {
      envoi.enVol = false
      if (terminer) {
        envois.splice(envois.indexOf(envoi), 1)
        if (!envois.length) sansReponse.delete(adresse)
        // Sous la portée où la clé a été gardée : l'essai qui aboutit peut venir d'un autre écran.
        const gardee = envoi.portee ?? portee
        if (gardee) terminerPesee(gardee, envoi.cle)
      }
    }
    return envoyer(entree, init)
  }
  return envoyer
}
