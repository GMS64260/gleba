/**
 * Emprunts (évolution E66) : lecture, saisie, paiement des échéances. Calculs et
 * contrôles de saisie : `emprunts.ts`.
 *
 * Une échéance tient en trois parts. Le capital réduit la dette et se règle à
 * part (`cibles-emprunt.ts`) ; les intérêts et l'assurance sont deux dépenses,
 * écrites le jour où l'échéance tombe. Un seul prélèvement règle les trois.
 */
import { createHash } from 'node:crypto'
import { Prisma, type EcheanceEmprunt, type Emprunt } from '@prisma/client'
import prisma from '@/lib/prisma'
import { FicheModifieeAilleurs, INCREMENT_VERSION } from '@/lib/api/version-fiche'
import { formatJourPiece } from '@/lib/facture-regles'
import { jourCivilStocke } from '@/lib/jour-civil'
import { invalidateKpi } from '@/lib/kpi'
import { lirePartsAteliers, type PartsAteliers } from './amortissements'
import { pieceEmprunt } from './cibles-emprunt'
import { cleEcheanceEmprunt, cleEmprunt, cleSourceReglement } from './cle-reglement'
import { detacherVersementsAnnules, refusSansJustification } from './suivi-reglement-source'
import { deviseCouranteExploitation } from './devise-reglement'
import { totalEcheance, type EmpruntDemande } from './emprunts'
import { chargerSoldesReglements } from './lecture-reglements'
import { refusDejaEnregistre, refuserEnvoiAnnule } from './envoi-repris'
import { enCentimes, entierCentimes, ErreurReglement } from './monnaie'
import { ajouterReglementTx, annulerReglementTx, verifierAllocationBancaire, type LienBancaire } from './reglements'
import { ATELIERS_REPARTIS } from './repartition-charges'
import { verrouillerReglements } from './verrou-reglements'

type Tx = Prisma.TransactionClient
type EcheanceDe = EcheanceEmprunt & { emprunt: Emprunt }
const jourSql = (d: Date) => d.toISOString().slice(0, 10)
const versDate = (jour: string) => new Date(`${jour}T00:00:00.000Z`)
const jourLu = (jour: string) => jour.split('-').reverse().join('/')
const aujourdhui = () => jourCivilStocke(new Date())!

/** Les deux charges d'une échéance : elles suivent le circuit ordinaire des dépenses. */
export const CHARGES_EMPRUNT = [
  { champ: 'interets', sourceType: 'emprunt_interets', categorie: 'interets', libelle: 'Intérêts' },
  { champ: 'assurance', sourceType: 'emprunt_assurance', categorie: 'assurance', libelle: 'Assurance' },
] as const
const PARTS = ['capital', 'interets', 'assurance'] as const
type Part = (typeof PARTS)[number]
const cleCharge = (sourceType: string, echeanceId: number) => cleSourceReglement('depense', sourceType, echeanceId)
const clesEcheance = (id: number): Record<Part, string> => ({ capital: cleEcheanceEmprunt(id), interets: cleCharge('emprunt_interets', id), assurance: cleCharge('emprunt_assurance', id) })
const montants = (e: EcheanceEmprunt): Record<Part, number> => ({ capital: entierCentimes(e.capitalCentimes), interets: entierCentimes(e.interetsCentimes), assurance: entierCentimes(e.assuranceCentimes) })

interface Versement { id: string; date: string; montant: number; mode: string; part: Part; rapproche: boolean }
interface EtatEcheance { regle: Record<Part, number>; reste: Record<Part, number>; versements: Versement[]; payeLe: string | null; soldee: boolean }

/** L'échéance que l'écran montrait n'est plus celle que le serveur lit : montant, date ou paiements ont changé. */
export class EcheanceChangee extends ErreurReglement {}

/**
 * Ce qu'une ligne d'échéance montre, et que son paiement ou l'annulation de son paiement confirme :
 * sa date, ses trois parts, ce qu'il en reste à payer et les versements qui la paient.
 *
 * L'échéance n'a pas de version, et payer ou annuler ne fait pas avancer celle du prêt. Le téléphone
 * confirmait 106,50 € et Gleba soldait les 113,50 € corrigés entre-temps au bureau ; l'annulation du
 * prélèvement du 10 avril, confirmée sur un ancien écran, retirait le virement du 12 qui le remplaçait
 * (fiches du 2026-12-31). La lecture sert cette empreinte (`vu`), l'écran la rend telle quelle, et le
 * serveur la recalcule sous le verrou des règlements.
 */
function vueEcheance(e: EcheanceEmprunt, etat: EtatEcheance): string {
  const du = montants(e)
  return createHash('sha256').update(JSON.stringify([
    e.id, jourSql(e.date), PARTS.map((part) => [du[part], etat.reste[part]]),
    etat.versements.map((v) => `${v.id}:${v.rapproche ? 1 : 0}`).sort(),
  ])).digest('hex').slice(0, 32)
}
const refusEcheanceChangee = (e: EcheanceEmprunt) =>
  new EcheanceChangee(`L’échéance du ${jourSql(e.date).split('-').reverse().join('/')} a changé depuis son affichage : son montant, sa date ou son paiement. Rien n’est enregistré. Relisez-la avant de recommencer.`)

/** Ce qui est payé de chaque échéance, part par part. */
async function lireEtats(db: Tx, userId: string, echeances: readonly EcheanceEmprunt[]): Promise<Map<number, EtatEcheance>> {
  if (!echeances.length) return new Map()
  const ids = echeances.map((e) => e.id)
  const [cibles, charges] = await Promise.all([
    db.cibleReglement.findMany({
      where: { userId, cle: { in: ids.flatMap((id) => Object.values(clesEcheance(id))) } },
      include: { dossier: { include: { reglements: { where: { userId, annuleLe: null }, orderBy: [{ date: 'asc' }, { id: 'asc' }] } } } },
    }),
    db.depenseManuelle.findMany({ where: { userId, auto: true, sourceType: { in: CHARGES_EMPRUNT.map((c) => c.sourceType) }, sourceId: { in: ids } }, select: { sourceType: true, sourceId: true, paye: true, date: true, montant: true } }),
  ])
  const parCle = new Map(cibles.map((c) => [c.cle, c.dossier.reglements]))
  const chargeDe = new Map(charges.map((c) => [cleCharge(c.sourceType!, c.sourceId!), c]))
  return new Map(echeances.map((e) => {
    const cles = clesEcheance(e.id), du = montants(e), regle = { capital: 0, interets: 0, assurance: 0 }, reste = { ...regle }, versements: Versement[] = []
    let pointee: string | null = null
    for (const part of PARTS) {
      const lus = parCle.get(cles[part]), charge = chargeDe.get(cles[part])
      for (const r of lus ?? []) versements.push({ id: r.id, date: jourCivilStocke(r.date)!, montant: entierCentimes(r.montantCentimes), mode: r.modeReglement, part, rapproche: r.operationBancaireId !== null })
      // Une charge marquée payée dans Transactions, sans versement détaillé, l'est aussi ici.
      const marquee = lus === undefined && charge?.paye === true
      if (marquee && du[part] > 0) pointee = jourCivilStocke(charge.date)
      regle[part] = marquee ? du[part] : (lus ?? []).reduce((s, r) => s + entierCentimes(r.montantCentimes), 0)
      reste[part] = Math.max(0, du[part] - regle[part])
    }
    const soldee = totalEcheance(reste) === 0
    const jours = [...versements.map((v) => v.date), ...(pointee ? [pointee] : [])].sort()
    return [e.id, { regle, reste, versements, soldee, payeLe: soldee ? jours.at(-1) ?? null : null }]
  }))
}

/** Atelier d'une charge : le sien quand le prêt n'en sert qu'un, sinon les frais généraux et une clé de partage. */
const moduleDuPret = (parts: PartsAteliers) => (parts.length === 1 ? parts[0].atelier : 'autre')

/**
 * Écrit, corrige ou retire les dépenses d'intérêts et d'assurance. Une échéance à
 * venir n'en a pas encore : elle ne pèse sur aucun compte avant son jour, sauf
 * si elle est payée d'avance (`payees`).
 */
async function synchroniserCharges(db: Tx, userId: string, echeances: readonly EcheanceDe[], payees: ReadonlySet<number> = new Set()): Promise<void> {
  if (!echeances.length) return
  const jour = aujourdhui(), etats = await lireEtats(db, userId, echeances)
  const existantes = new Map((await db.depenseManuelle.findMany({ where: { userId, auto: true, sourceType: { in: CHARGES_EMPRUNT.map((c) => c.sourceType) }, sourceId: { in: echeances.map((e) => e.id) } }, include: { repartitions: { where: { remplaceeLe: null } } } }))
    .map((d) => [cleCharge(d.sourceType!, d.sourceId!), d]))
  for (const e of echeances) for (const c of CHARGES_EMPRUNT) {
    const montant = montants(e)[c.champ], cle = cleCharge(c.sourceType, e.id), existante = existantes.get(cle), etat = etats.get(e.id)!
    const voulue = montant > 0 && (jourSql(e.date) <= jour || payees.has(e.id) || etat.versements.length > 0)
    if (!voulue) {
      if (existante && !etat.versements.some((v) => v.part === c.champ)) {
        await detacherVersementsAnnules(db, userId, cleSourceReglement('depense', c.sourceType, e.id))
        await db.depenseManuelle.delete({ where: { id: existante.id } })
      }
      continue
    }
    const parts = lirePartsAteliers(e.emprunt.ateliers), euros = montant / 100
    const data = {
      date: e.date, categorie: c.categorie, description: `${c.libelle} · ${e.emprunt.libelle}, échéance du ${jourLu(jourSql(e.date))}`, tauxTVA: 0, montantHT: euros, montantTVA: 0, montant: euros,
      module: moduleDuPret(parts), fournisseurNom: e.emprunt.preteur, dateEcheance: e.date,
    }
    const depense = existante
      ? await db.depenseManuelle.update({ where: { id: existante.id }, data })
      : await db.depenseManuelle.create({ data: { ...data, userId, auto: true, comptable: true, paye: false, modeReglement: 'Prélèvement', numeroPiece: pieceEmprunt(e.empruntId), sourceType: c.sourceType, sourceId: e.id } })
    const cles = parts.length > 1 ? parts.flatMap((p) => ((ATELIERS_REPARTIS as readonly string[]).includes(p.atelier) ? [{ atelier: p.atelier, valeur: p.part }] : [])) : []
    if (JSON.stringify(existante?.repartitions[0]?.parts ?? []) === JSON.stringify(cles)) continue
    await db.repartitionCharge.deleteMany({ where: { userId, depenseId: depense.id } })
    const annee = jourSql(e.date).slice(0, 4)
    if (cles.length) await db.repartitionCharge.create({ data: { userId, depenseId: depense.id, base: 'pourcentage', parts: cles, du: versDate(`${annee}-01-01`), au: versDate(`${annee}-12-31`) } })
  }
}

/** Chaque jour : les échéances arrivées à leur date prennent leurs charges, payées ou non. */
export async function ecrireChargesEchues(): Promise<number> {
  const dues = await prisma.$queryRaw<{ id: number; user_id: string }[]>`
    SELECT e.id, e.user_id FROM echeances_emprunt e
    WHERE e.date <= ${versDate(aujourdhui())}::date AND (
      (e.interets_centimes > 0 AND NOT EXISTS (SELECT 1 FROM depenses_manuelles d WHERE d.user_id = e.user_id AND d.source_type = 'emprunt_interets' AND d.source_id = e.id))
      OR (e.assurance_centimes > 0 AND NOT EXISTS (SELECT 1 FROM depenses_manuelles d WHERE d.user_id = e.user_id AND d.source_type = 'emprunt_assurance' AND d.source_id = e.id)))
    ORDER BY e.id LIMIT 5000`
  const parCompte = new Map<string, number[]>()
  for (const d of dues) parCompte.set(d.user_id, [...(parCompte.get(d.user_id) ?? []), d.id])
  for (const [userId, ids] of parCompte) try {
    await prisma.$transaction(async (db) => {
      await verrouillerReglements(db, userId)
      await synchroniserCharges(db, userId, await db.echeanceEmprunt.findMany({ where: { userId, id: { in: ids } }, include: { emprunt: true } }))
    }, { timeout: 30_000 })
    invalidateKpi(userId)
  } catch (e) {
    // Un compte en échec ne prive pas les autres de leurs échéances ; le prochain passage le reprend.
    console.warn('[emprunts] Échéances d’un compte différées :', e instanceof Error ? e.name : 'inconnue')
  }
  return dues.length
}

export type EtatLigne = 'payee' | 'partielle' | 'retard' | 'a_venir'
export interface LigneEcheance { id: number; date: string; capital: number; interets: number; assurance: number; total: number; reste: number; etat: EtatLigne; payeLe: string | null; mode: string | null; rapprochee: boolean; restantDu: number; /** Empreinte de la ligne servie (`vueEcheance`), à rendre avec son paiement ou son annulation. */ vu: string }
export interface FicheEmprunt {
  id: number; libelle: string; preteur: string | null; capital: number; dateDeblocage: string; tauxAnnuel: number | null; reprise: { au: string; restant: number } | null
  bien: { id: number; libelle: string } | null; ateliers: PartsAteliers; notes: string | null; version: number; devise: string
  /** Ce qui reste à rendre : le capital, sans les intérêts à venir. */
  restantDu: number
  verse: { recu: number; attendu: number } | null
  prochaine: { id: number; date: string; total: number } | null; enRetard: number
  coutRestant: number
  echeances: LigneEcheance[]
}

export async function lireEmprunts(userId: string, jour = aujourdhui()): Promise<{ emprunts: FicheEmprunt[]; biens: { id: number; libelle: string }[]; devise: string; totaux: { restantDu: number; prochain: number; enRetard: number; autreDevise: number } }> {
  const [lus, biens, exploitation] = await Promise.all([
    prisma.emprunt.findMany({ where: { userId }, include: { echeances: { orderBy: [{ date: 'asc' }, { id: 'asc' }] }, immobilisation: { select: { id: true, libelle: true } } }, orderBy: [{ dateDeblocage: 'desc' }, { id: 'desc' }] }),
    prisma.immobilisation.findMany({ where: { userId, cedeLe: null }, select: { id: true, libelle: true }, orderBy: { dateAcquisition: 'desc' } }),
    prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }),
  ])
  const [etats, versements] = await Promise.all([lireEtats(prisma, userId, lus.flatMap((e) => e.echeances)), chargerSoldesReglements(userId, lus.map((e) => cleEmprunt(e.id)))])
  const emprunts = lus.map((e): FicheEmprunt => {
    const du = entierCentimes(e.repriseRestantCentimes ?? e.capitalCentimes)
    let restant = du
    const echeances = e.echeances.map((l): LigneEcheance => {
      const m = montants(l), etat = etats.get(l.id)!, date = jourSql(l.date), reste = totalEcheance(etat.reste), regle = totalEcheance(etat.regle)
      restant -= m.capital
      return {
        id: l.id, date, capital: m.capital / 100, interets: m.interets / 100, assurance: m.assurance / 100, total: totalEcheance(m) / 100, reste: reste / 100, restantDu: restant / 100,
        etat: etat.soldee ? 'payee' : regle > 0 ? 'partielle' : date < jour ? 'retard' : 'a_venir', payeLe: etat.payeLe, mode: etat.versements.at(-1)?.mode ?? null, rapprochee: etat.versements.length > 0 && etat.versements.every((v) => v.rapproche),
        vu: vueEcheance(l, etat),
      }
    })
    const ouvertes = echeances.filter((l) => l.etat !== 'payee'), rendu = e.echeances.reduce((s, l) => s + etats.get(l.id)!.regle.capital, 0)
    return {
      id: e.id, libelle: e.libelle, preteur: e.preteur, capital: entierCentimes(e.capitalCentimes) / 100, dateDeblocage: jourSql(e.dateDeblocage), tauxAnnuel: e.tauxAnnuel,
      reprise: e.repriseAu ? { au: jourSql(e.repriseAu), restant: entierCentimes(e.repriseRestantCentimes ?? BigInt(0)) / 100 } : null,
      bien: e.immobilisation, ateliers: lirePartsAteliers(e.ateliers), notes: e.notes, version: e.version, devise: e.devise,
      restantDu: jourSql(e.repriseAu ?? e.dateDeblocage) > jour ? 0 : (du - rendu) / 100,
      verse: e.repriseAu ? null : { recu: (versements.get(cleEmprunt(e.id))?.regleCentimes ?? 0) / 100, attendu: entierCentimes(e.capitalCentimes) / 100 },
      prochaine: ouvertes[0] ? { id: ouvertes[0].id, date: ouvertes[0].date, total: ouvertes[0].reste } : null, enRetard: ouvertes.filter((l) => l.date < jour).length,
      coutRestant: ouvertes.reduce((s, l) => s + enCentimes(l.interets) + enCentimes(l.assurance), 0) / 100, echeances,
    }
  })
  // Trente jours, retards compris : ce que la banque va prélever.
  const devise = deviseCouranteExploitation(exploitation), memeDevise = emprunts.filter((e) => e.devise === devise)
  const horizon = jourSql(new Date(Date.parse(jour) + 30 * 86_400_000)), proches = memeDevise.flatMap((e) => e.echeances).filter((l) => l.etat !== 'payee' && l.date <= horizon)
  const somme = (l: { reste: number }[]) => l.reduce((s, x) => s + enCentimes(x.reste), 0) / 100
  return { emprunts, biens, devise, totaux: { autreDevise: emprunts.length - memeDevise.length, restantDu: memeDevise.reduce((s, e) => s + enCentimes(e.restantDu), 0) / 100, prochain: somme(proches), enRetard: somme(proches.filter((l) => l.date < jour)) } }
}

/** Capital que chaque prêt doit encore à la fin de ce jour, pour le bilan : ce qui est réglé à cette date fait foi. */
export async function capitalRestantAu(userId: string, fin: Date, db: Tx = prisma): Promise<{ id: number; libelle: string; devise: string; restant: number; enRetard: number; /** Premier jour suivi dans Gleba. */ depuis: string; /** Versement attendu et pas encore noté. */ aRecevoir: number }[]> {
  const jour = jourCivilStocke(fin)!
  const lus = await db.emprunt.findMany({ where: { userId, OR: [{ repriseAu: null, dateDeblocage: { lte: versDate(jour) } }, { repriseAu: { lte: versDate(jour) } }] }, include: { echeances: true } })
  const soldes = await chargerSoldesReglements(userId, lus.flatMap((e) => [cleEmprunt(e.id), ...e.echeances.map((l) => cleEcheanceEmprunt(l.id))]), db, fin)
  return lus.map((e) => ({
    id: e.id, libelle: e.libelle, devise: e.devise, depuis: jourSql(e.repriseAu ?? e.dateDeblocage), aRecevoir: e.repriseAu ? 0 : Math.max(0, entierCentimes(e.capitalCentimes) - (soldes.get(cleEmprunt(e.id))?.regleCentimes ?? 0)),
    restant: entierCentimes(e.repriseRestantCentimes ?? e.capitalCentimes) - e.echeances.reduce((s, l) => s + (soldes.get(cleEcheanceEmprunt(l.id))?.regleCentimes ?? 0), 0),
    enRetard: e.echeances.filter((l) => jourSql(l.date) < jour && (soldes.get(cleEcheanceEmprunt(l.id))?.regleCentimes ?? 0) < entierCentimes(l.capitalCentimes)).length,
  }))
}

async function verrouillerEmprunt(tx: Tx, userId: string, id: number, versionLue?: number) {
  await tx.$queryRaw`SELECT id FROM emprunts WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
  const e = await tx.emprunt.findFirst({ where: { id, userId }, include: { echeances: true } })
  if (!e) throw new ErreurReglement('Cet emprunt n’existe plus. Rechargez la page.', 404)
  if (versionLue !== undefined && versionLue !== e.version) throw new FicheModifieeAilleurs(e.libelle, e.version)
  return e
}

/** Premier mouvement de capital encore actif du prêt : son versement, ou le remboursement d'une échéance. */
async function premierMouvementCapital(tx: Tx, userId: string, e: Emprunt & { echeances: EcheanceEmprunt[] }): Promise<{ date: string; echeance: string | null } | null> {
  const jourDe = new Map<string, string | null>([[cleEmprunt(e.id), null], ...e.echeances.map((l) => [cleEcheanceEmprunt(l.id), jourSql(l.date)] as const)])
  const cibles = await tx.cibleReglement.findMany({
    where: { userId, cle: { in: [...jourDe.keys()] } },
    select: { cle: true, dossier: { select: { reglements: { where: { userId, annuleLe: null, montantCentimes: { gt: 0 } }, orderBy: [{ date: 'asc' }, { id: 'asc' }], take: 1, select: { date: true } } } } },
  })
  const mouvements = cibles.flatMap((c) => c.dossier.reglements.map((r) => ({ date: jourCivilStocke(r.date)!, echeance: jourDe.get(c.cle) ?? null })))
  return mouvements.sort((a, b) => a.date.localeCompare(b.date) || Number(a.echeance !== null) - Number(b.echeance !== null))[0] ?? null
}

export async function enregistrerEmprunt(userId: string, auteur: string | null, id: number | null, d: EmpruntDemande, versionLue?: number): Promise<number> {
  const enregistre = await prisma.$transaction(async (tx) => {
    await verrouillerReglements(tx, userId)
    const ancien = id === null ? null : await verrouillerEmprunt(tx, userId, id, versionLue)
    if (d.immobilisationId !== null && !(await tx.immobilisation.count({ where: { id: d.immobilisationId, userId } }))) throw new ErreurReglement('Ce bien n’existe plus. Rechargez la page.', 409)
    const connues = new Map((ancien?.echeances ?? []).map((e) => [e.id, e])), gardees = new Set(d.echeances.flatMap((e) => (e.id === null ? [] : [e.id])))
    if ([...gardees].some((x) => !connues.has(x)) || gardees.size !== d.echeances.filter((e) => e.id !== null).length) throw new ErreurReglement('L’échéancier a changé entre-temps. Rechargez la page.', 409)
    const etats = await lireEtats(tx, userId, ancien?.echeances ?? [])
    const entamee = (x: number) => totalEcheance(etats.get(x)!.regle) > 0
    for (const e of connues.values()) if (entamee(e.id)) {
      const n = d.echeances.find((x) => x.id === e.id), m = montants(e)
      if (!n || n.date !== jourSql(e.date) || enCentimes(n.capital) !== m.capital || enCentimes(n.interets) !== m.interets || enCentimes(n.assurance) !== m.assurance)
        throw new ErreurReglement(`L’échéance du ${jourLu(jourSql(e.date))} est déjà payée. Annulez d’abord son paiement pour la changer.`, 409)
    }
    if (ancien) {
      const recu = (await chargerSoldesReglements(userId, [cleEmprunt(ancien.id)], tx)).get(cleEmprunt(ancien.id))?.regleCentimes ?? 0
      if (recu > (d.reprise ? 0 : enCentimes(d.capital))) throw new ErreurReglement('Le versement déjà noté dépasse ce capital. Annulez d’abord ce versement.', 409)
      // Décaler le début du prêt après un mouvement de capital déjà noté effaçait la dette du bilan d'une
      // année dont le journal gardait l'encaissement (fiche du 2027-01-02). Un prêt déjà contradictoire
      // se corrige encore sur le reste, et sur sa date dans le bon sens.
      const debut = d.reprise?.au ?? d.dateDeblocage
      if (debut !== jourSql(ancien.repriseAu ?? ancien.dateDeblocage)) {
        const premier = await premierMouvementCapital(tx, userId, ancien)
        if (premier && debut > premier.date) throw new ErreurReglement(premier.echeance
          ? `L’échéance du ${jourLu(premier.echeance)} a été payée le ${jourLu(premier.date)} : ${d.reprise ? 'la reprise du prêt ne peut pas être datée d’après' : 'le prêt ne peut pas être versé après'}. Gardez une date jusqu’au ${jourLu(premier.date)}, ou annulez d’abord ce paiement.`
          : `Le versement de ce prêt est noté reçu le ${jourLu(premier.date)} : il ne peut pas être versé après. Gardez une date jusqu’au ${jourLu(premier.date)}, ou annulez d’abord ce versement sur la fiche du prêt, puis notez-le à sa vraie date.`, 409)
      }
    }
    const exploitation = await tx.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } })
    const data = {
      libelle: d.libelle, preteur: d.preteur || null, capitalCentimes: BigInt(enCentimes(d.capital)), dateDeblocage: versDate(d.dateDeblocage), tauxAnnuel: d.tauxAnnuel, immobilisationId: d.immobilisationId, ateliers: d.ateliers, notes: d.notes || null,
      repriseAu: d.reprise ? versDate(d.reprise.au) : null, repriseRestantCentimes: d.reprise ? BigInt(enCentimes(d.reprise.restant)) : null,
    }
    const emprunt = ancien ? await tx.emprunt.update({ where: { id: ancien.id }, data: { ...data, ...INCREMENT_VERSION } }) : await tx.emprunt.create({ data: { ...data, userId, auteur, devise: deviseCouranteExploitation(exploitation) } })
    const retirees = [...connues.keys()].filter((x) => !gardees.has(x))
    if (retirees.length) {
      for (const x of retirees) for (const cle of [cleEcheanceEmprunt(x), ...CHARGES_EMPRUNT.map((c) => cleSourceReglement('depense', c.sourceType, x))]) await detacherVersementsAnnules(tx, userId, cle)
      await tx.depenseManuelle.deleteMany({ where: { userId, auto: true, sourceType: { in: CHARGES_EMPRUNT.map((c) => c.sourceType) }, sourceId: { in: retirees } } })
      await tx.echeanceEmprunt.deleteMany({ where: { userId, id: { in: retirees } } })
    }
    for (const e of d.echeances) {
      const ligne = { date: versDate(e.date), capitalCentimes: BigInt(enCentimes(e.capital)), interetsCentimes: BigInt(enCentimes(e.interets)), assuranceCentimes: BigInt(enCentimes(e.assurance)) }
      if (e.id === null) continue
      const m = montants(connues.get(e.id)!)
      if (jourSql(connues.get(e.id)!.date) !== e.date || m.capital !== enCentimes(e.capital) || m.interets !== enCentimes(e.interets) || m.assurance !== enCentimes(e.assurance)) await tx.echeanceEmprunt.update({ where: { id: e.id }, data: ligne })
    }
    const nouvelles = d.echeances.filter((e) => e.id === null)
    if (nouvelles.length) await tx.echeanceEmprunt.createMany({ data: nouvelles.map((e) => ({ userId, empruntId: emprunt.id, date: versDate(e.date), capitalCentimes: BigInt(enCentimes(e.capital)), interetsCentimes: BigInt(enCentimes(e.interets)), assuranceCentimes: BigInt(enCentimes(e.assurance)) })) })
    await synchroniserCharges(tx, userId, await tx.echeanceEmprunt.findMany({ where: { userId, empruntId: emprunt.id }, include: { emprunt: true } }))
    return emprunt.id
  }, { timeout: 30_000 })
  invalidateKpi(userId)
  return enregistre
}

/**
 * `versionLue` : celle du prêt que la question de suppression montrait. Corrigé depuis sur un autre
 * poste (montant, échéancier), il n'est pas supprimé : la question ouverte avant la correction
 * effaçait le prêt corrigé et son nouvel échéancier (fiche du 2026-12-31).
 */
export async function supprimerEmprunt(userId: string, id: number, versionLue?: number): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await verrouillerReglements(tx, userId)
    const e = await verrouillerEmprunt(tx, userId, id, versionLue), etats = await lireEtats(tx, userId, e.echeances)
    const verse = (await chargerSoldesReglements(userId, [cleEmprunt(id)], tx)).get(cleEmprunt(id))?.regleCentimes ?? 0
    if (verse !== 0 || [...etats.values()].some((x) => totalEcheance(x.regle) > 0)) throw new ErreurReglement('Cet emprunt a déjà des paiements. Annulez-les d’abord, ou gardez-le : terminé, il ne pèse plus rien.', 409)
    // Paiements tous annulés, dont un une autre année : ils ne restent pas seuls au journal (prêt et charges).
    const cles = [cleEmprunt(id), ...e.echeances.flatMap((x) => [cleEcheanceEmprunt(x.id), ...CHARGES_EMPRUNT.map((c) => cleSourceReglement('depense', c.sourceType, x.id))])]
    for (const { cle } of await tx.cibleReglement.findMany({ where: { userId, cle: { in: cles } }, select: { cle: true } })) {
      const garde = await detacherVersementsAnnules(tx, userId, cle)
      if (garde) throw new ErreurReglement(refusSansJustification('cet emprunt', garde))
    }
    await tx.depenseManuelle.deleteMany({ where: { userId, auto: true, sourceType: { in: CHARGES_EMPRUNT.map((c) => c.sourceType) }, sourceId: { in: e.echeances.map((x) => x.id) } } })
    await tx.emprunt.delete({ where: { id } })
  })
  invalidateKpi(userId)
}

export interface PaiementEcheance { date: Date; modeReglement: 'Espèces' | 'Chèque' | 'Virement' | 'CB' | 'Prélèvement'; reference?: string; cleIdempotence: string; /** Montant du mouvement bancaire : il doit être celui de l'échéance. */ montant?: number; /** Empreinte de l'échéance que l'écran montrait (`LigneEcheance.vu`). */ vu?: string }

/** Paie l'échéance entière : capital, intérêts et assurance, sur le même mouvement bancaire. */
export async function payerEcheanceTx(db: Tx, userId: string, acteurId: string, echeanceId: number, p: PaiementEcheance, lien?: LienBancaire) {
  await db.$queryRaw`SELECT id FROM echeances_emprunt WHERE id = ${echeanceId} AND user_id = ${userId} FOR UPDATE`
  const e = await db.echeanceEmprunt.findFirst({ where: { id: echeanceId, userId }, include: { emprunt: true } })
  if (!e) throw new ErreurReglement('Cette échéance n’existe plus. Rechargez la page.', 404)
  const cles = PARTS.map((x) => `${p.cleIdempotence}:${x}`)
  const deja = await db.reglement.findFirst({ where: { userId, cleIdempotence: { in: cles }, annuleLe: null } })
  if (deja) {
    // Renvoyé avec un autre jour, un autre mode ou pour une autre échéance, le paiement se disait noté alors que seul le premier existait.
    const autre = !(await lireEtats(db, userId, [e])).get(e.id)!.versements.some((v) => v.id === deja.id)
    if (autre || deja.date.getTime() !== p.date.getTime() || deja.modeReglement !== p.modeReglement || deja.reference !== (p.reference || null) || (lien && deja.operationBancaireId !== lien.operationId))
      throw refusDejaEnregistre(`${autre ? 'une autre échéance' : 'échéance'} payée le ${formatJourPiece(deja.date)}, par ${deja.modeReglement.toLowerCase()}`)
    return deja
  }
  await refuserEnvoiAnnule(db, userId, cles)
  await synchroniserCharges(db, userId, [e], new Set([e.id]))
  const etat = (await lireEtats(db, userId, [e])).get(e.id)!, reste = totalEcheance(etat.reste)
  if (p.vu !== undefined && p.vu !== vueEcheance(e, etat)) throw refusEcheanceChangee(e)
  const dit = (n: number) => (n / 100).toFixed(2).replace('.', ',')
  if (reste === 0) {
    // Notée payée avant l'arrivée du relevé : le mouvement se relie à ces versements, sans en créer d'autres.
    const total = etat.versements.reduce((s, v) => s + v.montant, 0)
    if (!lien || !etat.versements.length || etat.versements.some((v) => v.rapproche || v.mode === 'Espèces')) throw new ErreurReglement('Cette échéance est déjà payée. Rechargez la page.')
    if (p.montant !== undefined && enCentimes(p.montant) !== total) throw new ErreurReglement(`Cette échéance est notée payée ${dit(total)}, et vous rapprochez ${dit(enCentimes(p.montant))}. Annulez son paiement dans Comptabilité > Emprunts, puis recommencez.`)
    for (const v of etat.versements) {
      await verifierAllocationBancaire(db, userId, lien, 'decaissement', v.montant, e.emprunt.devise, v.id)
      await db.reglement.update({ where: { id: v.id, userId }, data: { operationBancaireId: lien.operationId, partieBancaire: lien.partie } })
    }
    return db.reglement.findFirstOrThrow({ where: { id: etat.versements[0].id, userId } })
  }
  if (p.montant !== undefined && enCentimes(p.montant) !== reste)
    throw new ErreurReglement(`Il reste ${dit(reste)} à payer sur cette échéance, et vous rapprochez ${dit(enCentimes(p.montant))}. Corrigez l’échéancier dans Comptabilité > Emprunts, puis recommencez.`)
  let dernier: Awaited<ReturnType<typeof ajouterReglementTx>> | null = null
  for (const part of PARTS) if (etat.reste[part] > 0) {
    const charge = CHARGES_EMPRUNT.find((c) => c.champ === part)
    const depense = charge && (await db.depenseManuelle.findFirst({ where: { userId, auto: true, sourceType: charge.sourceType, sourceId: e.id }, select: { id: true } }))
    dernier = await ajouterReglementTx(db, userId, acteurId, {
      ...(depense ? { type: 'DepenseManuelle', id: depense.id } : { type: 'EcheanceEmprunt', id: e.id }),
      montant: (etat.reste[part] / 100).toFixed(2), date: p.date, modeReglement: p.modeReglement, reference: p.reference, cleIdempotence: `${p.cleIdempotence}:${part}`,
    }, lien)
  }
  return dernier!
}

export async function payerEcheance(userId: string, acteurId: string, echeanceId: number, p: PaiementEcheance): Promise<void> {
  await prisma.$transaction(async (db) => {
    await verrouillerReglements(db, userId)
    await payerEcheanceTx(db, userId, acteurId, echeanceId, p)
  })
  invalidateKpi(userId)
}

/** Annule tout ce qui a payé l'échéance ; elle redevient due. `vu` : l'empreinte de l'échéance que la question montrait. */
export async function annulerPaiementEcheance(userId: string, acteurId: string, echeanceId: number, motif: string, nature: 'erreur' | 'rejet', vu?: string): Promise<void> {
  await prisma.$transaction(async (db) => {
    await verrouillerReglements(db, userId)
    const e = await db.echeanceEmprunt.findFirst({ where: { id: echeanceId, userId }, include: { emprunt: true } })
    if (!e) throw new ErreurReglement('Cette échéance n’existe plus. Rechargez la page.', 404)
    const etat = (await lireEtats(db, userId, [e])).get(e.id)!
    // Le paiement visé est celui que l'écran montrait : annulé puis remplacé depuis, le nouveau reste.
    if (vu !== undefined && vu !== vueEcheance(e, etat)) throw refusEcheanceChangee(e)
    if (totalEcheance(etat.regle) === 0) throw new ErreurReglement('Cette échéance n’est pas payée. Rechargez la page.')
    for (const v of [...etat.versements].reverse()) await annulerReglementTx(db, userId, acteurId, v.id, motif, nature)
    // Charge marquée payée sans versement : elle redevient due avec le reste.
    await db.depenseManuelle.updateMany({ where: { userId, auto: true, paye: true, sourceType: { in: CHARGES_EMPRUNT.map((c) => c.sourceType) }, sourceId: e.id }, data: { paye: false } })
    await synchroniserCharges(db, userId, [e])
  })
  invalidateKpi(userId)
}

/** Ce que la banque peut régler : les versements attendus et les échéances ouvertes, jusqu'à deux mois à venir. */
export async function ciblesEmprunt(userId: string, q: string) {
  const limite = new Date(Date.parse(aujourdhui()) + 62 * 86_400_000), cherche = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const lus = await prisma.emprunt.findMany({ where: { userId }, include: { echeances: { where: { date: { lte: limite } }, orderBy: { date: 'asc' } } } })
  const garde = (e: Emprunt) => !cherche || [e.libelle, e.preteur, pieceEmprunt(e.id), 'emprunt', 'pret'].some((t) => t?.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(cherche))
  const retenus = lus.filter(garde)
  const [etats, versements] = await Promise.all([lireEtats(prisma, userId, retenus.flatMap((e) => e.echeances)), chargerSoldesReglements(userId, retenus.map((e) => cleEmprunt(e.id)))])
  // Les échéances ouvertes d'abord : celles déjà notées payées n'attendent qu'une confirmation.
  return retenus.flatMap((e) => {
    const capital = entierCentimes(e.capitalCentimes), recu = versements.get(cleEmprunt(e.id))?.regleCentimes ?? 0
    return [
      ...(e.repriseAu || recu >= capital ? [] : [{ type: 'Emprunt' as const, id: e.id, libelle: `Prêt · ${e.libelle}, versement`, sens: 'encaissement', devise: e.devise, total: capital, regle: recu }]),
      ...e.echeances.flatMap((l) => {
        const etat = etats.get(l.id)!
        // Payée à la main avant le relevé : elle reste proposée pour que la banque la confirme.
        const aConfirmer = etat.soldee && etat.versements.length > 0 && etat.versements.every((v) => !v.rapproche && v.mode !== 'Espèces')
        if (etat.soldee && !aConfirmer) return []
        const verse = etat.versements.reduce((s, v) => s + v.montant, 0)
        return [{ type: 'EcheanceEmprunt' as const, id: l.id, libelle: `Prêt · ${e.libelle}, échéance du ${jourLu(jourSql(l.date))}${aConfirmer ? ', notée payée' : ''}`, sens: 'decaissement', devise: e.devise, total: aConfirmer ? verse : totalEcheance(montants(l)), regle: aConfirmer ? 0 : totalEcheance(etat.regle), aConfirmer }]
      }),
    ]
  }).sort((a, b) => Number('aConfirmer' in a && a.aConfirmer) - Number('aConfirmer' in b && b.aConfirmer))
}
