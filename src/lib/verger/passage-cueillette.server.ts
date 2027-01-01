/** Lecture en base du passage de cueillette ; règles et textes : `passage-cueillette.ts`. */
import type { Prisma } from '@prisma/client'
import { filtreArbresVivants } from './arbres-vivants'
import { hrefLotArbres } from './cible'
import { effectifAu } from './mouvements-lot'
import { jugerTraitementsFruits, jugerTraitementsSansLieu } from './dar'
import { refusRecolteAvantPlantation } from './date-recolte-arbre'
import { ETATS_CUEILLETTE, lireTraitement, resumer, type GroupeCueillette, type PassageCueillette } from './passage-cueillette'
import { repereCourt } from './repere'
import { TYPES_ARBRE_FRUITIERS } from './types-arbre'

type Db = Pick<Prisma.TransactionClient, 'arbre' | 'lotArbres' | 'observationSante' | 'intervention' | 'operationArbre'>

export async function chargerPassageCueillette(db: Db, userId: string, jour: string): Promise<PassageCueillette> {
  const date = new Date(`${jour}T12:00:00`)
  // Présents CE jour-là : la tournée du 11 septembre listait des arbres plantés
  // le 15 novembre, dont la récolte est refusée à cette date (revue du
  // 2026-12-31). Même règle que la saisie d'une récolte ; sans date de
  // plantation connue, rien n'est écarté. Un lot clos depuis reste listé pour
  // les jours où il était en place.
  const plante = (datePlantation: Date | null) => !refusRecolteAvantPlantation(jour, datePlantation)
  // Tournée d'un jour passé : ce qui était là ce jour-là, pas ce qui reste aujourd'hui.
  const passe = jour < new Date().toISOString().slice(0, 10)
  // Un arbre retiré depuis (le 20 octobre) figurait encore dans la tournée du
  // 11 septembre : sa récolte de ce jour-là est d'ailleurs acceptée.
  const presents: Prisma.ArbreWhereInput = passe
    ? { OR: [filtreArbresVivants(userId), { userId, dateSuppression: { gte: new Date(`${jour}T00:00:00.000Z`) } }] }
    : filtreArbresVivants(userId)
  const [tousArbres, tousLots] = await Promise.all([
    db.arbre.findMany({
      where: { AND: [presents, { type: { in: [...TYPES_ARBRE_FRUITIERS] } }] },
      select: { id: true, nom: true, espece: true, variete: true, rang: true, place: true, parcelleGeoId: true, datePlantation: true, parcelleGeo: { select: { nom: true } } },
      orderBy: [{ rang: 'asc' }, { place: 'asc' }, { nom: 'asc' }, { id: 'asc' }],
    }),
    db.lotArbres.findMany({
      where: { userId, OR: [{ closLe: null }, { closLe: { gte: new Date(`${jour}T00:00:00.000Z`) } }] },
      select: { id: true, nom: true, espece: true, variete: true, effectif: true, parcelleGeoId: true, datePlantation: true, parcelleGeo: { select: { nom: true } }, mouvements: { select: { type: true, quantite: true, date: true } } },
      orderBy: [{ nom: 'asc' }, { id: 'asc' }],
    }),
  ])
  const arbres = tousArbres.filter((a) => plante(a.datePlantation))
  // L'effectif de ce jour-là, pas celui d'aujourd'hui (un rang vidé par une
  // perte en octobre se cueillait encore en septembre). Les arbres passés en
  // fiches depuis sont listés un par un : ils ne comptent pas une seconde fois
  // avec leur lot.
  const lots = tousLots.filter((l) => plante(l.datePlantation))
    .map(({ mouvements, ...l }) => ({ ...l, effectif: passe ? effectifAu(l.effectif, mouvements.filter((m) => m.type !== 'individualisation'), jour) : l.effectif }))
    .filter((l) => l.effectif > 0)
  // Un arbre et un lot peuvent porter le même numéro : les lots sont jugés sous un numéro négatif.
  const [juges, perdus] = await Promise.all([jugerTraitementsFruits(db, userId, [
    ...arbres.map((a) => ({ id: a.id, arbreId: a.id, lotArbresId: null, parcelleId: a.parcelleGeoId, date })),
    ...lots.map((l) => ({ id: -l.id, arbreId: null, lotArbresId: l.id, parcelleId: l.parcelleGeoId, date })),
  ], { voisins: true }), jugerTraitementsSansLieu(db, userId, date)])
  const lire = (id: number, effectif: number | null) => resumer((juges.get(id) ?? []).flatMap((t) => lireTraitement(t, effectif) ?? []))

  const parcelles = new Map<string, PassageCueillette['parcelles'][number]>()
  const parcelle = (id: string | null, nom?: string) => {
    const cle = id ?? ''
    if (!parcelles.has(cle)) parcelles.set(cle, { id, nom: nom ?? 'Sans parcelle', groupes: [] })
    return parcelles.get(cle)!
  }
  const total: PassageCueillette['total'] = { laisser: 0, verifier: 0, sans_delai: 0 }
  for (const l of lots) {
    const vu = lire(-l.id, l.effectif)
    total[vu.etat] += l.effectif
    parcelle(l.parcelleGeoId, l.parcelleGeo.nom).groupes.push({ cle: `lot-${l.id}`, nom: l.nom, espece: l.espece, variete: l.variete, arbres: [], effectif: l.effectif, href: hrefLotArbres(l.id), ...vu })
  }
  // Les arbres de même variété, soumis aux mêmes traitements, se cueillent ou s'attendent ensemble.
  const groupes = new Map<string, GroupeCueillette>()
  for (const a of arbres) {
    const vu = lire(a.id, null)
    total[vu.etat]++
    const cle = JSON.stringify([a.parcelleGeoId, a.espece, a.variete, vu.traitements])
    let groupe = groupes.get(cle)
    if (!groupe) {
      groupe = { cle: `arbre-${a.id}`, nom: [a.espece, a.variete].filter(Boolean).join(' ') || 'Espèce non renseignée', espece: a.espece, variete: a.variete, arbres: [], effectif: 0, href: null, ...vu }
      groupes.set(cle, groupe)
      parcelle(a.parcelleGeoId, a.parcelleGeo?.nom).groupes.push(groupe)
    }
    groupe.arbres.push({ id: a.id, nom: a.nom, repere: repereCourt(a) })
    groupe.effectif++
  }
  const rang = (g: GroupeCueillette) => ETATS_CUEILLETTE.indexOf(g.etat)
  for (const p of parcelles.values()) p.groupes.sort((a, b) => rang(a) - rang(b) || a.nom.localeCompare(b.nom, 'fr'))
  const sansLieu = perdus.flatMap((t) => { const lu = lireTraitement(t, null); return lu ? [{ ...lu, portee: t.localisation ? `Lieu noté : ${t.localisation}.` : null }] : [] })
  return { jour, total, sansLieu, parcelles: [...parcelles.values()].sort((a, b) => Number(!a.id) - Number(!b.id) || a.nom.localeCompare(b.nom, 'fr')) }
}
