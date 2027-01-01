/** Inventaires de stock au coût : relevé, comptage, validation, nouvelle édition (évolution E64). */
import { Prisma } from '@prisma/client'
import { FicheModifieeAilleurs, INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { jourCivilStocke } from '@/lib/jour-civil'
import prisma from '@/lib/prisma'
import { deviseCouranteExploitation } from './devise-reglement'
import { comparerInventaires, ligneInventaireSchema, manquesInventaire, NOTES_GLEBA, proposerCout, fusionnerReleve, valeurAncienArrondi, valeurInventaire, valeurLigne, variationsEntre, type ComparaisonStocks, type FamilleStock, type InventaireValide, type LigneInventaire, type SaisieInventaire } from './inventaire-stocks'
import { MODULES_COMPTA, type ModuleCompta } from './modules'
import { ErreurReglement } from './monnaie'
import { computeStocksUnifies, type StockUnifieItem } from './stocks-unifies'

type Db = Prisma.TransactionClient | typeof prisma
const jourSql = (d: Date) => d.toISOString().slice(0, 10)
const versDate = (jour: string) => new Date(`${jour}T00:00:00.000Z`)
const aujourdhui = () => jourCivilStocke(new Date())!
/** Les lignes ont été vérifiées à l'écriture ; une ligne illisible ne doit pas passer pour un stock nul. */
/**
 * Lignes d'un inventaire. Validé ou remplacé, chacune porte sa valeur arrêtée : celle gardée à la validation,
 * ou l'arrondi de l'époque pour un inventaire validé avant qu'elle le soit. Un brouillon n'en porte jamais :
 * sa valeur se recalcule à chaque correction.
 */
const lireLignes = (j: Prisma.JsonValue, statut = 'brouillon'): LigneInventaire[] => {
  const lignes: LigneInventaire[] = ligneInventaireSchema.array().parse(j)
  if (statut === 'brouillon') return lignes
  const gardees = Array.isArray(j) ? j : []
  return lignes.map((l, rang) => {
    const gardee = (gardees[rang] as { valeurCentimes?: unknown } | null)?.valeurCentimes
    return { ...l, valeurCentimes: typeof gardee === 'number' && Number.isInteger(gardee) ? gardee : valeurAncienArrondi(l) }
  })
}

const APPROVISIONNEMENTS = ['Graines', 'Plants', 'Fertilisants', 'Aliments'], ANIMAUX = ['Animaux individuels', 'Lots animaux']
const famille = (categorie: string): FamilleStock => (APPROVISIONNEMENTS.includes(categorie) ? 'approvisionnement' : ANIMAUX.includes(categorie) ? 'animaux' : categorie === 'Cultures en cours' ? 'en_cours' : 'produit')

/** Une ligne de Comptabilité > Stocks, avec le coût que Gleba peut proposer. */
export function ligneDepuisStock(s: StockUnifieItem): LigneInventaire {
  const f = famille(s.categorie), quantite = Math.max(0, s.stock)
  const prix = s.valeur !== null && quantite > 0 ? s.valeur / quantite : null
  // Seul un coût saisi pour ce stock est un prix d'achat ; le prix d'une fiche (catalogue, variété) reste indicatif.
  const origine = prix === null ? null : f !== 'approvisionnement' ? 'vente' : s.valeurMethode === 'coût unitaire de la ferme' ? 'ferme' : 'catalogue'
  return {
    cle: s.id, categorie: s.categorie, famille: f, atelier: MODULES_COMPTA.includes(s.module as ModuleCompta) ? (s.module as ModuleCompta) : 'autre',
    nom: s.nom, unite: s.unite, releve: quantite, compte: null, ...proposerCout(prix, origine), accepte: false,
    // Un arbre planté est un bien durable ; une culture en terre ne se compte que si l'exploitant connaît ce qu'elle a coûté.
    // Un sachet pesé et compté a deux lignes dans Stocks, une seule valeur.
    ...(s.valeurMethode?.startsWith('comptée avec') ? { traitement: 'exclu' as const, note: NOTES_GLEBA.sachet }
      : s.categorie === 'Arbres' ? { traitement: 'durable' as const, note: NOTES_GLEBA.plantation }
      : f === 'en_cours' ? { traitement: 'exclu' as const, note: NOTES_GLEBA.en_cours, cout: null, methode: 'autre' as const }
      : { traitement: f === 'animaux' ? ('a_choisir' as const) : ('stock' as const), note: '' }),
  }
}
/** Médicaments en armoire : Comptabilité > Stocks ne les montre pas, une fin d'année les compte. */
async function releverMedicaments(userId: string): Promise<LigneInventaire[]> {
  const lots = await prisma.stockMedicamentElevage.findMany({ where: { userId, quantite: { gt: 0 } }, include: { produit: { select: { nom: true } } }, orderBy: [{ produit: { nom: 'asc' } }, { numeroLot: 'asc' }] })
  return lots.map((m) => ({ cle: `medicament-${m.id}`, categorie: 'Médicaments', famille: 'approvisionnement', atelier: 'elevage', nom: `${m.produit.nom}, lot ${m.numeroLot}`, unite: m.unite, releve: m.quantite, compte: null, cout: null, methode: 'achat', accepte: false, traitement: 'stock', note: '' }))
}
const relever = async (userId: string) => {
  const [stocks, medicaments] = await Promise.all([computeStocksUnifies(userId), releverMedicaments(userId)])
  return [...stocks.data.filter((s) => s.stock > 0).map(ligneDepuisStock), ...medicaments]
}

export interface ResumeInventaire { id: number; date: string; devise: string; statut: string; edition: number; valeur: number; lignes: number; auteur: string | null; valideLe: string | null; validePar: string | null; remplaceLe: string | null; motif: string | null }
export interface FicheInventaire extends ResumeInventaire { contenu: LigneInventaire[]; notes: string | null; version: number; releveLe: string; precedent: { id: number; date: string } | null; comparaison: ComparaisonStocks | null }

type Ligne = Prisma.InventaireStockGetPayload<object>
const resumer = (i: Ligne, contenu: LigneInventaire[]): ResumeInventaire => ({
  id: i.id, date: jourSql(i.date), devise: i.devise, statut: i.statut, edition: i.edition, valeur: valeurInventaire(contenu) / 100, lignes: contenu.length, auteur: i.auteur,
  valideLe: i.valideLe?.toISOString() ?? null, validePar: i.validePar, remplaceLe: i.remplaceLe?.toISOString() ?? null, motif: i.motif,
})
export const lireInventaires = async (userId: string): Promise<ResumeInventaire[]> =>
  (await prisma.inventaireStock.findMany({ where: { userId }, orderBy: [{ date: 'desc' }, { edition: 'desc' }] })).map((i) => resumer(i, lireLignes(i.lignes, i.statut)))

export const chargerInventairesValides = async (userId: string, db: Db = prisma): Promise<(InventaireValide & { devise: string })[]> =>
  (await db.inventaireStock.findMany({ where: { userId, statut: 'valide' }, orderBy: { date: 'asc' } })).map((i) => ({ id: i.id, date: jourSql(i.date), devise: i.devise, lignes: lireLignes(i.lignes, 'valide') }))

export async function lireInventaire(userId: string, id: number): Promise<FicheInventaire | null> {
  const i = await prisma.inventaireStock.findFirst({ where: { id, userId } })
  if (!i) return null
  const contenu = lireLignes(i.lignes, i.statut)
  // Deux monnaies ne se comparent pas.
  const avant = await prisma.inventaireStock.findFirst({ where: { userId, statut: 'valide', date: { lt: i.date } }, orderBy: { date: 'desc' } }), precedent = avant?.devise === i.devise ? avant : null
  return {
    ...resumer(i, contenu), contenu, notes: i.notes, version: i.version, releveLe: jourCivilStocke(i.releveLe)!,
    precedent: precedent && { id: precedent.id, date: jourSql(precedent.date) }, comparaison: precedent && comparerInventaires(lireLignes(precedent.lignes, 'valide'), contenu),
  }
}

const verrouiller = (tx: Prisma.TransactionClient, userId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('inventaire-stock:' || ${userId}, 0))`

/** Ouvre l'inventaire d'un jour. `vide` : stock d'ouverture que l'on saisit à la main, sans relever Gleba. */
export async function ouvrirInventaire(userId: string, auteur: string | null, jour: string, vide: boolean): Promise<number> {
  if (jour > aujourdhui()) throw new ErreurReglement('Un inventaire se compte au plus tard aujourd’hui.', 400)
  const lignes = vide ? [] : await relever(userId)
  return prisma.$transaction(async (tx) => {
    await verrouiller(tx, userId)
    const memeJour = await tx.inventaireStock.findFirst({ where: { userId, date: versDate(jour), statut: { in: ['brouillon', 'valide'] } }, select: { id: true, statut: true } })
    if (memeJour) throw new ErreurReglement(memeJour.statut === 'valide' ? 'L’inventaire de ce jour est déjà validé. Ouvrez-le pour le corriger.' : 'L’inventaire de ce jour est déjà commencé.', 409)
    const exploitation = await tx.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } })
    return (await tx.inventaireStock.create({ data: { userId, auteur, date: versDate(jour), devise: deviseCouranteExploitation(exploitation), lignes: lignes as unknown as Prisma.InputJsonValue } })).id
  })
}

async function brouillon(tx: Prisma.TransactionClient, userId: string, id: number, versionLue?: number): Promise<Ligne> {
  await verrouiller(tx, userId)
  const i = await tx.inventaireStock.findFirst({ where: { id, userId } })
  if (!i) throw new ErreurReglement('Inventaire introuvable. Rechargez la page.', 404)
  if (i.statut !== 'brouillon') throw new ErreurReglement('Cet inventaire est validé : il ne se modifie plus. Corrigez-le par une nouvelle édition.', 409)
  if (versionLue !== undefined && versionLue !== i.version) throw new FicheModifieeAilleurs('Cet inventaire', i.version)
  return i
}

export async function enregistrerInventaire(userId: string, auteur: string | null, id: number, saisie: SaisieInventaire, versionLue?: number): Promise<void> {
  if (saisie.valider) {
    const manques = manquesInventaire(saisie.lignes)
    if (manques.length) throw new ErreurReglement(`${manques.length === 1 ? 'Une ligne reste' : `${manques.length} lignes restent`} à compléter. « ${manques[0].nom} » : ${manques[0].quoi}`, 400)
  }
  await prisma.$transaction(async (tx) => {
    const i = await brouillon(tx, userId, id, versionLue)
    const data = { lignes: saisie.lignes as unknown as Prisma.InputJsonValue, notes: saisie.notes, ...INCREMENT_VERSION }
    if (!saisie.valider) return void await tx.inventaireStock.update({ where: { id }, data })
    // L'édition d'avant reste lisible, avec le motif de son remplacement ; elle ne compte plus.
    await tx.inventaireStock.updateMany({ where: { userId, date: i.date, statut: 'valide' }, data: { statut: 'remplace', remplaceLe: new Date() } })
    // Validé, l'inventaire garde la valeur de chaque ligne : elle ne dépendra plus d'une règle d'arrondi à venir.
    const arretees = saisie.lignes.map((l) => ({ ...l, valeurCentimes: valeurLigne(l) })) as unknown as Prisma.InputJsonValue
    await tx.inventaireStock.update({ where: { id }, data: { ...data, lignes: arretees, statut: 'valide', valideLe: new Date(), validePar: auteur } })
  })
}

/** Quantités de Gleba relues maintenant ; ce qui est compté reste. */
export async function relireInventaire(userId: string, id: number, versionLue?: number): Promise<void> {
  const releve = await relever(userId)
  await prisma.$transaction(async (tx) => {
    const i = await brouillon(tx, userId, id, versionLue)
    await tx.inventaireStock.update({ where: { id }, data: { lignes: fusionnerReleve(lireLignes(i.lignes), releve) as unknown as Prisma.InputJsonValue, releveLe: new Date(), ...INCREMENT_VERSION } })
  })
}

/** Nouvelle édition d'un inventaire validé : l'ancienne compte encore jusqu'à la validation de celle-ci. */
export async function corrigerInventaire(userId: string, auteur: string | null, id: number, motif: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
    await verrouiller(tx, userId)
    const i = await tx.inventaireStock.findFirst({ where: { id, userId } })
    if (!i) throw new ErreurReglement('Inventaire introuvable. Rechargez la page.', 404)
    if (i.statut !== 'valide') throw new ErreurReglement('Seul un inventaire validé se corrige par une nouvelle édition.', 409)
    if (await tx.inventaireStock.count({ where: { userId, date: i.date, statut: 'brouillon' } })) throw new ErreurReglement('Une correction de cet inventaire est déjà commencée.', 409)
    return (await tx.inventaireStock.create({ data: { userId, auteur, date: i.date, devise: i.devise, edition: i.edition + 1, motif, notes: i.notes, releveLe: i.releveLe, lignes: i.lignes as Prisma.InputJsonValue } })).id
  })
}

/**
 * `versionLue` : la version du comptage que l'écran montrait quand il a demandé
 * l'abandon. La question restée ouverte sur un poste, le comptage enregistré
 * entre-temps sur un autre était supprimé sans avoir été vu (fiche du 2026-12-31).
 */
export async function supprimerBrouillon(userId: string, id: number, versionLue?: number): Promise<void> {
  await prisma.$transaction(async (tx) => { await brouillon(tx, userId, id, versionLue); await tx.inventaireStock.delete({ where: { id } }) })
}

export interface StocksAuxComptes { valeur: number; date: string | null; variation: number; variations: ReturnType<typeof variationsEntre>; /** Premier inventaire de la ferme : il sert d'ouverture, sans variation. */ premier: boolean; devises: string[] }
/** Stock du dernier inventaire validé au `au`, et variation que portent les comptes du `du` au `au`, en centimes. */
export async function stocksAuxComptes(userId: string, du: string, au: string, db: Db = prisma): Promise<StocksAuxComptes> {
  const valides = await chargerInventairesValides(userId, db), dernier = valides.filter((v) => v.date <= au).at(-1)
  const variations = variationsEntre(valides, du, au)
  return { valeur: dernier ? valeurInventaire(dernier.lignes) : 0, date: dernier?.date ?? null, variations, variation: variations.reduce((s, v) => s + v.variation, 0), premier: !!dernier && dernier === valides[0], devises: [...new Set(valides.map((v) => v.devise))] }
}
