/**
 * Effectif d'un lot d'après son compteur, sans regarder ses comptages : c'est
 * `effectif.ts` que les écrans lisent, qui repart du dernier comptage.
 *
 * Le compteur stocké `quantiteActuelle` dérive (les abattages/mortalités ne le
 * décrémentent pas toujours — cf. bug cmpmr3837 : lot Lapins affiché 14 au lieu
 * de 2). On reconstitue donc l'effectif à partir des mouvements traçables :
 * `initial + naissances explicitement rattachées − abattages − sorties des
 * fiches nominatives − fiches parties du lot + fiches venues en plus
 * ± mouvements d'effectif datés`
 * sert de plafond prudent, et l'effectif = anonymes
 * présents (`quantiteActuelle`) + animaux nominatifs présents rattachés au
 * lot, borné par ce plafond. Les naissances
 * individualisées en fiches (qui décrémentent `quantiteActuelle` et créent des
 * `Animal`) sont ainsi réintégrées au lieu d'être perdues (ticket cmrz0mt8c).
 */
import prisma from '@/lib/prisma'
import type { Prisma } from '@prisma/client'
import { estAjoutee } from './effectif-au-jour'

export interface LotEffectifInput {
  id: number
  quantiteInitiale: number
  quantiteActuelle: number
}

export interface LotEffectifResult {
  naissancesVivantes: number
  abattagesTotal: number
  /** Effectif reconstitué — source de vérité pour l'affichage. */
  effectifCalcule: number
  /** Fiches nominatives actives rattachées au lot (incluses dans effectifCalcule). */
  nominatifsActifs: number
  /**
   * Part collective (têtes anonymes) : effectif reconstitué moins les fiches
   * actives rattachées, jamais négative. C'est elle qu'un abattage de lot
   * entame ; une fiche s'abat par son propre parcours (2026-10-20).
   */
  effectifCollectif: number
  /** Fiches nominatives sorties (mortes, vendues, abattues) rattachées au lot. */
  sortiesNominatives: number
  /** Entrées moins sorties notées en nombre (`MouvementEffectifLot`). */
  mouvementsEffectif: number
  /** Têtes sorties sans date : ce que le journal compte de plus que l'effectif. */
  sansDate: number
}

/**
 * Reconstitue l'effectif de chaque lot fourni. Retourne une Map indexée par
 * `lot.id`. Aucune requête n'est émise si la liste est vide.
 */
export async function effectifsDuCompteur(
  userId: string,
  lots: LotEffectifInput[],
  db: Prisma.TransactionClient = prisma,
): Promise<Map<number, LotEffectifResult>> {
  const result = new Map<number, LotEffectifResult>()
  const lotIds = lots.map((l) => l.id)
  if (lotIds.length === 0) return result

  const naissancesParLot = new Map<number, number>()
  const abattagesParLot = new Map<number, number>()
  const nominatifsParLot = new Map<number, number>()
  const sortiesParLot = new Map<number, number>()
  const abattagesNominatifsParLot = new Map<number, number>()
  const departsParLot = new Map<number, number>()

  // Une naissance ne crédite jamais implicitement le lot de la mère. Seul le
  // lot des petits explicitement choisi sur la mise bas est comptabilisé.
  const naissances = await db.naissanceAnimale.findMany({
    where: { userId, lotId: { in: lotIds } },
    select: { lotId: true, nombreVivants: true },
  })
  for (const n of naissances) {
    const lotId = n.lotId
    if (!lotId) continue
    naissancesParLot.set(lotId, (naissancesParLot.get(lotId) ?? 0) + n.nombreVivants)
  }

  const abattages = await db.abattage.groupBy({
    by: ['lotId'],
    where: { userId, lotId: { in: lotIds }, annule: false },
    _sum: { quantite: true },
  })
  for (const a of abattages) {
    if (a.lotId == null) continue
    abattagesParLot.set(a.lotId, a._sum.quantite ?? 0)
  }

  // Abattages déjà rattachés à une fiche nominative : ils sont comptés dans la
  // somme ci-dessus, il ne faut donc pas les retrancher une seconde fois au
  // titre de la sortie de la fiche (cf. `sortiesParLot` plus bas).
  const abattagesNominatifs = await db.abattage.groupBy({
    by: ['lotId'],
    where: { userId, lotId: { in: lotIds }, annule: false, animalId: { not: null } },
    _count: { _all: true },
  })
  for (const a of abattagesNominatifs) {
    if (a.lotId == null) continue
    abattagesNominatifsParLot.set(a.lotId, a._count._all)
  }

  // Bug QA caprin 2026-07-24 (ticket cmrz0mt8c) — quand une naissance de lot est
  // « individualisée » en fiches, la route fiches décrémente `quantiteActuelle`
  // (les petits quittent le comptage anonyme) et crée autant d'`Animal`
  // nominatifs rattachés au lot. Sans les réintégrer, l'effectif reconstitué
  // figeait à `quantiteActuelle` (6 initial + 3 naissances → 6 au lieu de 9) et
  // les petits « disparaissaient » du comptage. On somme donc les animaux
  // nominatifs présents (actifs) au comptage anonyme.
  const nominatifs = await db.animal.groupBy({
    by: ['lotId'],
    where: { userId, lotId: { in: lotIds }, statut: 'actif' },
    _count: { _all: true },
  })
  for (const n of nominatifs) {
    if (n.lotId == null) continue
    nominatifsParLot.set(n.lotId, n._count._all)
  }

  // QA cmswxat0n — le décès d'une fiche nominative rattachée à un lot ne
  // décrémentait RIEN : `quantiteActuelle` (comptage anonyme) ne bouge pas à la
  // mort d'un individu, et le plafond tracé ignorait les sorties nominatives.
  // Le lot restait donc à 4 têtes après la mort de la 4ᵉ, et le dashboard
  // comptait un animal actif de trop. Une fiche rattachée NOMME une tête du lot
  // (c'est le sens du plafond prudent) : sa sortie définitive — morte, vendue,
  // abattue — doit sortir cette tête du lot.
  const sorties = await db.animal.groupBy({
    by: ['lotId'],
    where: { userId, lotId: { in: lotIds }, statut: { not: 'actif' } },
    _count: { _all: true },
  })
  for (const s of sorties) {
    if (s.lotId == null) continue
    sortiesParLot.set(s.lotId, s._count._all)
  }

  // Signalement du 2026-12-11 : une fiche qui QUITTE le lot (passée dans un
  // autre lot ou détachée) n'était comptée nulle part. Elle n'est plus parmi
  // les fiches rattachées, et ni le compteur ni le plafond ne baissaient : le
  // lot quitté gardait ses têtes (9 affichées, toutes parties) et sa clôture
  // était refusée. Même règle que pour la fiche morte : une fiche rattachée
  // nomme une tête du lot, son départ emporte cette tête. On lit l'historique
  // des affectations : chaque départ retire une tête, chaque retour la rend, et
  // une fiche venue en plus (`enPlus`) en ajoute une.
  const passages = new Map<string, { lotId: number; animalId: number; closes: number; ajouts: number; clos: boolean; rang: number }>()
  for (const a of await db.historiqueLotAnimal.findMany({
    where: { userId, lotId: { in: lotIds } }, orderBy: { dateDebut: 'asc' },
    select: { lotId: true, animalId: true, dateFin: true, enPlus: true },
  })) {
    const p = passages.get(`${a.lotId}:${a.animalId}`) ?? { lotId: a.lotId, animalId: a.animalId, closes: 0, ajouts: 0, clos: false, rang: 0 }
    p.clos = a.dateFin !== null
    p.closes += p.clos ? 1 : 0
    p.ajouts += estAjoutee(a, p.rang++) ? 1 : 0
    passages.set(`${a.lotId}:${a.animalId}`, p)
  }
  const mouvementees = [...passages.values()].filter((p) => p.closes > 0 || p.ajouts > 0)
  if (mouvementees.length > 0) {
    const fiches = await db.animal.findMany({
      where: { userId, id: { in: [...new Set(mouvementees.map((a) => a.animalId))] } },
      select: { id: true, lotId: true },
    })
    // Une fiche supprimée n'est pas dans cette liste : elle ne compte pas.
    const lotCourant = new Map(fiches.map((f) => [f.id, f.lotId]))
    // Une fiche abattue sur le lot puis retirée de ce lot est déjà dans la
    // somme des abattages du lot : son départ ne retire pas une seconde tête.
    const abattuesSurLeLot = new Set(
      (
        await db.abattage.findMany({
          where: { userId, lotId: { in: lotIds }, annule: false, animalId: { in: [...lotCourant.keys()] } },
          select: { lotId: true, animalId: true },
        })
      ).map((a) => `${a.lotId}:${a.animalId}`),
    )
    for (const p of mouvementees) {
      if (!lotCourant.has(p.animalId)) continue
      // Présente malgré un dernier passage clos : elle est là, il ne l'a pas sortie.
      const ici = lotCourant.get(p.animalId) === p.lotId
      const dernierCompteAilleurs = p.clos && (ici || abattuesSurLeLot.has(`${p.lotId}:${p.animalId}`))
      departsParLot.set(p.lotId, (departsParLot.get(p.lotId) ?? 0) + p.closes - (dernierCompteAilleurs ? 1 : 0) - p.ajouts)
    }
  }

  // Achat, vente ou mort d'un lot suivi en nombre : le compteur a bougé avec,
  // le plafond aussi. Un comptage n'y porte aucune tête.
  const mouvementsParLot = new Map((await db.mouvementEffectifLot.groupBy({
    by: ['lotId'], where: { userId, lotId: { in: lotIds }, annuleLe: null }, _sum: { quantite: true },
  })).map((m) => [m.lotId, m._sum.quantite ?? 0]))

  for (const l of lots) {
    const mouvementsL = mouvementsParLot.get(l.id) ?? 0
    const naissancesL = naissancesParLot.get(l.id) ?? 0
    const departsL = departsParLot.get(l.id) ?? 0
    const abattagesL = abattagesParLot.get(l.id) ?? 0
    const nominatifsL = nominatifsParLot.get(l.id) ?? 0
    // Sorties nominatives non déjà retranchées par la somme des abattages du lot.
    const sortiesL = Math.max(
      0,
      (sortiesParLot.get(l.id) ?? 0) - (abattagesNominatifsParLot.get(l.id) ?? 0),
    )
    // Le total tracé (initial + naissances − abattages − sorties nominatives)
    // reste le plafond prudent : il borne les dérives du compteur stocké. Mais
    // les fiches nominatives actives rattachées au lot sont des présences
    // RÉELLES : une affectation manuelle au-delà du plafond (ticket cmsogdr7i :
    // « 4 effectif actuel » face à 5 nominatifs) doit se voir. Les nominatifs
    // planchonnent donc le résultat :
    // effectif = max(nominatifs actifs, min(anonymes + nominatifs, plafond)).
    const plafond = Math.max(0, l.quantiteInitiale + naissancesL - abattagesL - sortiesL - departsL + mouvementsL)
    const effectifCalcule = Math.max(nominatifsL, Math.min(l.quantiteActuelle + nominatifsL, plafond))
    result.set(l.id, {
      naissancesVivantes: naissancesL,
      abattagesTotal: abattagesL,
      effectifCalcule,
      nominatifsActifs: nominatifsL,
      effectifCollectif: Math.max(0, effectifCalcule - nominatifsL),
      sortiesNominatives: sortiesL,
      mouvementsEffectif: mouvementsL,
      sansDate: Math.max(0, plafond - effectifCalcule),
    })
  }
  return result
}
