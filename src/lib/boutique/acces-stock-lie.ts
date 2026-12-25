/**
 * Atelier dont dépend chaque stock vendu par la boutique : les fruits viennent
 * du verger, le reste de l'élevage. Un membre ne relie et ne lit que les stocks
 * des ateliers qui lui sont ouverts.
 */
import { refusModuleChemin } from '@/lib/exploitation/garde-session'
import { TYPES_STOCK_LIE, type TypeStockLie } from './stock-lie'

type Session = Parameters<typeof refusModuleChemin>[0]
const cheminAtelier = (type: unknown) => (type === 'fruit' ? '/api/verger' : '/api/elevage')

/** Stocks que cette session peut lire. */
export const typesStockLieOuverts = (session: Session): TypeStockLie[] => TYPES_STOCK_LIE.filter((type) => !refusModuleChemin(session, cheminAtelier(type)))

/** 403 si le stock demandé vient d'un atelier fermé à cette session, `null` sinon. */
export const refusStockLie = (session: Session, stockLie: unknown) => refusModuleChemin(session, cheminAtelier((stockLie as { type?: unknown } | null)?.type))
