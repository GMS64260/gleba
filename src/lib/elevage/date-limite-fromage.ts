import { estMinuitUtc, jourCivilStocke } from '@/lib/jour-civil'

const fr = (jour: string) => jour.split('-').reverse().join('/')
const memeInstant = (a: Date | null | undefined, b: Date | null | undefined) => (a?.getTime() ?? null) === (b?.getTime() ?? null)

type ChampDateLimite = 'dlc' | 'dluo'

function refus(
  lot: { dateFabrication: Date; dlc: Date | null; dluo: Date | null },
  modifications: { dlc?: Date | null; dluo?: Date | null },
  conseil: string,
): { error: string; champ: ChampDateLimite } | null {
  const fabrication = jourCivilStocke(lot.dateFabrication)
  if (!fabrication) return null
  for (const champ of ['dlc', 'dluo'] as const) {
    const nouvelle = modifications[champ]
    if (nouvelle === undefined || nouvelle === null || memeInstant(nouvelle, lot[champ])) continue
    const limite = jourCivilStocke(nouvelle)
    if (limite && limite < fabrication) {
      return { error: `${champ.toUpperCase()} du ${fr(limite)} : cette date précède la fabrication du ${fr(fabrication)}. ${conseil}`, champ }
    }
  }
  return null
}

/**
 * Refus d'une date limite (DLC ou DLUO) antérieure à la fabrication du lot,
 * à la modification (équipe debug, D247 : la création le refusait déjà, pas
 * `PATCH /api/elevage/affinage`). Seule une date qui CHANGE est contrôlée :
 * un lot ancien déjà incohérent reste modifiable sur ses autres champs.
 */
export function refusDateLimiteFromage(
  lot: { dateFabrication: Date; dlc: Date | null; dluo: Date | null },
  modifications: { dlc?: Date | null; dluo?: Date | null },
): { error: string; champ: ChampDateLimite } | null {
  return refus(lot, modifications, 'Corrigez la date.')
}

/**
 * Refus, à la fabrication, d'une DLC ou d'une DLUO antérieure au jour de
 * fabrication (D247 ; revue du 2026-12-19 : la DLC n'était pas saisissable).
 * La DLC est contrôlée en premier.
 */
export function refusDatesLimitesFabrication(
  dateFabrication: Date,
  dates: { dlc?: Date | null; dluo?: Date | null },
): { error: string; champ: ChampDateLimite } | null {
  return refus({ dateFabrication, dlc: null, dluo: null }, dates, "Corrigez l'une des deux dates.")
}

// ---------------------------------------------------------------------------
// Aides d'écran. Un lot porte une DLC (fromage frais, « à consommer
// jusqu'au ») ou une DLUO (fromage affiné, « à consommer de préférence avant
// le ») : l'éleveur déclare la nature, elle ne se devine jamais du nom du
// fromage. Ces aides servent à l'affichage et à la saisie, jamais à refuser
// une vente : chaque canal lit `dlc` et `dluo` selon sa propre règle.
// ---------------------------------------------------------------------------

export type TypeDateLimite = ChampDateLimite
type DatesLimites = { dlc?: Date | string | null; dluo?: Date | string | null }

/**
 * Jour civil d'une date limite stockée, lu à Paris quel que soit le fuseau
 * du navigateur : une date saisie est à minuit UTC (le jour saisi), une date
 * avec heure (jeu de démo, 08:00 UTC) se lit à Paris.
 */
function jourDateLimite(date: Date | string | null | undefined): string | null {
  if (date == null || date === '') return null
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) return jourCivilStocke(date)
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return null
  return estMinuitUtc(d) ? d.toISOString().slice(0, 10) : d.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })
}

/** Date limite à afficher : la DLC prime, comme sur l'étiquette et dans la cave. */
export function dateLimiteDuLot(lot: DatesLimites): { type: TypeDateLimite; jour: string } | null {
  const dlc = jourDateLimite(lot.dlc)
  if (dlc) return { type: 'dlc', jour: dlc }
  const dluo = jourDateLimite(lot.dluo)
  return dluo ? { type: 'dluo', jour: dluo } : null
}

/** « DLC 24/12/2026 », « DLUO 15/03/2027 » ou `null`. */
export function libelleDateLimite(lot: DatesLimites): string | null {
  const limite = dateLimiteDuLot(lot)
  return limite ? `${limite.type.toUpperCase()} ${fr(limite.jour)}` : null
}

/**
 * DLUO portée en plus d'une DLC (lot ancien ou saisi par l'API) : la cave
 * n'affiche que la DLC, et une correction la retire. À signaler avant.
 */
export function dluoMasquee(lot: DatesLimites): string | null {
  return jourDateLimite(lot.dlc) ? jourDateLimite(lot.dluo) : null
}

/**
 * Colonnes à envoyer pour une date limite saisie : la colonne de l'autre
 * nature vaut `null`, et un jour vide retire les deux. `null` pour une saisie
 * incomplète (un jour sans nature) : rien ne doit partir.
 */
export function champsDateLimite(type: TypeDateLimite | '', jour: string): { dlc: string | null; dluo: string | null } | null {
  if (!jour) return { dlc: null, dluo: null }
  if (!type) return null
  return { dlc: type === 'dlc' ? jour : null, dluo: type === 'dluo' ? jour : null }
}

/**
 * Correction en cave : les colonnes à envoyer, ou `null` quand rien ne
 * change (même nature, même jour civil, sans seconde date ; jour vide sur un
 * lot sans date) ou quand la saisie est incomplète. N'envoyer que le
 * changement évite de réécrire une date à l'heure près : un lot au marché
 * refuserait l'enregistrement.
 */
export function correctionDateLimite(lot: DatesLimites, type: TypeDateLimite | '', jour: string): { dlc: string | null; dluo: string | null } | null {
  const actuelle = dateLimiteDuLot(lot)
  if (!jour) return actuelle ? { dlc: null, dluo: null } : null
  if (actuelle && !dluoMasquee(lot) && actuelle.type === type && actuelle.jour === jour) return null
  return champsDateLimite(type, jour)
}

/** Erreur de saisie à afficher sous le champ, ou `null`. */
export function erreurSaisieDateLimite(type: TypeDateLimite | '', jour: string, jourFabrication: string | null): string | null {
  if (!jour) return null
  if (!type) return 'Précisez s’il s’agit d’une DLC ou d’une DLUO.'
  if (jourFabrication && jour < jourFabrication) return 'La date limite précède la date de fabrication.'
  return null
}

/** Jour « AAAA-MM-JJ » en « JJ/MM/AAAA ». */
export const jourFrancais = fr
