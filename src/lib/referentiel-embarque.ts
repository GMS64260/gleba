/**
 * Masquage des lignes de référentiel communautaire EMBARQUÉES dans un objet
 * métier (culture, récolte, animal, irrigation, planche, rotation…).
 *
 * Les routes métier incluent la ligne complète d'une espèce, d'une variété,
 * d'un ITP, d'une espèce animale, d'une race ou d'un porte-greffe. Ces lignes
 * portent l'id de leur auteur : pour une entrée partagée par un autre compte,
 * c'est l'id d'un tiers qui sortait dans la réponse (revue 2026-10-20, suite
 * du sweep `e1bd648`). Même règle que `masquerEntree` : null (Gleba), l'id du
 * compte courant (perso), sinon le marqueur « communaute », que
 * `origineReferentiel` lit sans changement.
 *
 * S'applique à la projection, juste avant `NextResponse.json`, sur la réponse
 * entière : les relations imbriquées (`culture.variete`,
 * `rotation.details[].itp.espece`, `cultures[].espece`) sont traitées de la
 * même façon. Les clés sont celles des relations Prisma vers un modèle à
 * `partageCommunaute`. Tout le reste (colonnes, dates, objets du compte comme
 * la planche ou le lot) est rendu tel quel : le `userId` de la culture, de la
 * planche ou de l'animal reste celui du compte, il n'est pas touché.
 */

import { masquerFournisseurPrive } from '@/lib/comptabilite/fournisseur-public'
import { estVisibleReferentiel, masquerEntree } from '@/lib/referentiel-communaute'

const ESPECE = [
  'id', 'nom', 'userId', 'type', 'couleur', 'familleId', 'famille', 'modeSemis', 'typeCultureSemis', 'vivace', 'etalement',
  'besoinEau', 'irrigation', 'rendement', 'uniteRendement', 'origineRendement',
]
const VARIETE = ['id', 'nom', 'userId', 'especeId', 'espece', 'isPlaceholder']
const ITP = [
  'id', 'nom', 'userId', 'especeId', 'espece', 'modeDemarrage', 'typePlanche', 'semainePlantation', 'dureeCulture', 'dureeRecolte',
  'espacement', 'espacementRangs',
]
const ESPECE_ANIMALE = [
  'id', 'nom', 'userId', 'type', 'filiere', 'couleur', 'production', 'productions', 'dureeGestation', 'dureeCouvaison', 'poidsAdulte',
]
const RACE_ANIMALE = ['id', 'nom', 'userId', 'especeAnimaleId', 'especeAnimale']
const PORTE_GREFFE = ['id', 'nom', 'userId']

/**
 * Noms de relation Prisma vers un référentiel, et ce qui sort d'une fiche que
 * son auteur a retirée du partage : de quoi la nommer et travailler avec
 * (couleur, unité, espacements, durées), pas ses notes, ses prix ni le reste
 * de son contenu (revue du 2026-12-22). Un champ lu par un écran s'ajoute ici.
 */
const CHAMPS_FICHE_RETIREE: Readonly<Record<string, readonly string[]>> = {
  espece: ESPECE,
  especeRef: ESPECE,
  especes: ESPECE,
  variete: VARIETE,
  varietes: VARIETE,
  itp: ITP,
  itps: ITP,
  especeAnimale: ESPECE_ANIMALE,
  raceAnimale: RACE_ANIMALE,
  races: RACE_ANIMALE,
  porteGreffe: PORTE_GREFFE,
  porteGreffeRef: PORTE_GREFFE,
}

function estObjetSimple(v: unknown): v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null) return false
  const proto = Object.getPrototypeOf(v)
  return proto === Object.prototype || proto === null
}

/**
 * Sans `partageCommunaute` (sélection partielle, fiche déjà réduite), la
 * visibilité ne se juge pas ici : seul l'auteur est masqué.
 */
function masquerFiche(fiche: Record<string, unknown>, champs: readonly string[], currentUserId: string): Record<string, unknown> {
  // Une variété partagée n'emporte pas le fournisseur privé de son auteur.
  const masquee = masquerFournisseurPrive(masquerEntree(fiche, currentUserId), currentUserId)
  if (!('partageCommunaute' in fiche) || estVisibleReferentiel(fiche, currentUserId)) return masquee
  return Object.fromEntries(Object.entries(masquee).filter(([champ]) => champs.includes(champ)))
}

function masquerSousCle(valeur: unknown, champs: readonly string[], currentUserId: string): unknown {
  if (Array.isArray(valeur)) {
    return valeur.map((e) => (estObjetSimple(e) ? masquerFiche(e, champs, currentUserId) : e))
  }
  return estObjetSimple(valeur) ? masquerFiche(valeur, champs, currentUserId) : valeur
}

/**
 * Copie de `valeur` dont aucune ligne de référentiel embarquée ne nomme un
 * autre compte, ni ne rend le contenu d'une fiche retirée du partage. Les
 * sous-arbres sans référentiel sont rendus par référence.
 */
export function masquerReferentielsEmbarques<T>(valeur: T, currentUserId: string): T {
  if (Array.isArray(valeur)) {
    let copie: unknown[] | null = null
    valeur.forEach((element, i) => {
      const masque = masquerReferentielsEmbarques(element, currentUserId)
      if (masque !== element) {
        if (!copie) copie = [...valeur]
        copie[i] = masque
      }
    })
    return (copie ?? valeur) as T
  }
  if (!estObjetSimple(valeur)) return valeur
  let copie: Record<string, unknown> | null = null
  for (const [cle, element] of Object.entries(valeur)) {
    if (!estObjetSimple(element) && !Array.isArray(element)) continue
    let masque: unknown = masquerReferentielsEmbarques(element, currentUserId)
    if (Object.hasOwn(CHAMPS_FICHE_RETIREE, cle)) masque = masquerSousCle(masque, CHAMPS_FICHE_RETIREE[cle], currentUserId)
    if (masque !== element) {
      if (!copie) copie = { ...valeur }
      copie[cle] = masque
    }
  }
  return (copie ?? valeur) as T
}
