/**
 * Catalogue des champignons en 3D : lecture du JSON servi avec les modèles, attaches,
 * poses et assemblages. Module pur, sans React ni Three, repris tel quel de la fabrique
 * des modèles ; rien n'y vient des données d'un compte.
 */
export const stades = {
  nu: 'Support seul',
  boutons: 'Premiers boutons',
  jeune: 'Jeune bouquet',
  croissance: 'En croissance',
  maturite: 'À maturité',
  recolte: 'Après cueillette',
} as const

export type Stade = keyof typeof stades
export type Implantation = 'haut' | 'avant'
export type Point = [x: number, y: number, z: number]
export type Ligne = [pres: string, diametre: number, hauteur: number, loin: string]
export type Pose = { position: Point, angle: number, roulis: number, echelle: number }
type Ancrages = [pres: Point, loin: Point]
interface Fiche<S extends Stade> {
  espece: string
  nom: string
  stades: Record<S, Ligne>
  ancrages: Record<S, Ancrages>
}
export interface Forme extends Fiche<Exclude<Stade, 'nu'>> {
  groupe: 'champignon'
  description: string
  taxon: string
  synonymes: string[]
  implantation: Implantation
  supports: string[]
}
export interface Support extends Fiche<'nu'> {
  groupe: 'support-champignon'
  emplacements: Partial<Record<Implantation | 'plateau', Pose[]>>
}
export interface Collection {
  formes: Map<string, Forme>
  supports: Map<string, Support>
  noms: Map<string, string | null>
}

const fichierGLB = /^[0-9a-f]{24}\.glb$/
const identifiant = /^[a-z][a-z0-9-]*$/
const mot = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .split(/[^a-z0-9]+/).filter(Boolean).map(m => m.length > 4 ? m.replace(/s$/, '') : m).join(' ')
const texte = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0
const point = (p: unknown): p is Point =>
  Array.isArray(p) && p.length === 3 && p.every(x => Number.isFinite(x) && Math.abs(x) < 10)
const positif = (n: unknown) => typeof n === 'number' && n > 0 && n < 10

function valide(test: unknown, cle: string): asserts test {
  if (!test) throw new Error('Catalogue 3D de champignons invalide pour ' + cle)
}

/** Rejette les chemins, les nombres non finis et les assemblages incomplets avant tout chargement de GLB. */
export function lireCatalogue(source: unknown): Collection {
  valide(source && typeof source === 'object' && !Array.isArray(source), 'la collection')
  const formes = new Map<string, Forme>()
  const supports = new Map<string, Support>()
  const noms = new Map<string, string | null>()
  for (const [id, valeur] of Object.entries(source)) {
    const f = valeur as Forme | Support
    valide(identifiant.test(id) && f?.espece === id && texte(f.nom), id)
    const support = f.groupe === 'support-champignon'
    const attendus = Object.keys(stades).filter(s => support === (s === 'nu'))
    valide(f.stades && f.ancrages && Object.keys(f.stades).length === attendus.length, id)
    for (const s of attendus) {
      const ligne = (f.stades as Record<string, Ligne>)[s]
      const attaches = (f.ancrages as Record<string, Ancrages>)[s]
      valide(Array.isArray(ligne) && ligne.length === 4 && texte(ligne[0]) && texte(ligne[3]) &&
        fichierGLB.test(ligne[0]) && fichierGLB.test(ligne[3]) && positif(ligne[1]) && positif(ligne[2]) &&
        Array.isArray(attaches) && attaches.length === 2 && point(attaches[0]) && point(attaches[1]), id)
    }
    if (support) {
      valide(id.startsWith('support-') && identifiant.test(id.slice(8)) && f.emplacements, id)
      const lignes = Object.entries(f.emplacements)
      valide(lignes.length > 0, id)
      for (const [face, poses] of lignes) {
        valide(['haut', 'avant', 'plateau'].includes(face) && Array.isArray(poses) &&
          poses.length > 0 && poses.length <= 24, id)
        for (const pose of poses) {
          valide(point(pose?.position) && Number.isFinite(pose.angle) && Number.isFinite(pose.roulis) && positif(pose.echelle), id)
        }
      }
      supports.set(id.slice(8), f)
    } else {
      valide(f.groupe === 'champignon' && ['haut', 'avant'].includes(f.implantation) &&
        texte(f.taxon) && texte(f.description) && Array.isArray(f.synonymes) && f.synonymes.every(texte) &&
        Array.isArray(f.supports) && f.supports.length > 0 && f.supports.every(texte), id)
      formes.set(id, f)
      for (const nom of [id, f.nom, f.taxon, ...f.synonymes]) {
        const cle = mot(nom)
        // Un même taxon peut désigner les deux couleurs d'une forme. Laisser le choix au module.
        noms.set(cle, noms.has(cle) && noms.get(cle) !== id ? null : id)
      }
    }
  }
  valide(formes.size && supports.size, 'les formes et supports')
  for (const f of formes.values()) {
    for (const cle of f.supports) valide(supports.get(cle)?.emplacements[f.implantation]?.length, cle)
  }
  return { formes, supports, noms }
}

export function chercher(c: Collection, nom: string) {
  const id = c.formes.has(nom) ? nom : c.noms.get(mot(nom))
  return id ? c.formes.get(id) : undefined
}

export type Piece = Pose & { fichier: string, espece: string, stade: Stade, support: boolean, loin: boolean }
export type Lot = { espece: string, support: string, stade: Stade }
const origine: Pose = { position: [0, 0, 0], angle: 0, roulis: 0, echelle: 1 }

function deplacer(p: Point, pose: Pose): Point {
  const [u,v,z] = p
  const x = u*Math.cos(pose.roulis) - v*Math.sin(pose.roulis)
  const y = v*Math.cos(pose.roulis) + u*Math.sin(pose.roulis)
  const [a,b,c] = pose.position
  const k = pose.echelle, cos = Math.cos(pose.angle), sin = Math.sin(pose.angle)
  return [a+k*(x*cos+z*sin), b+k*y, c+k*(z*cos-x*sin)]
}

function composer(parent: Pose, enfant: Pose): Pose {
  if (parent.roulis) throw new Error('Un support doit rester horizontal')
  return { position: deplacer(enfant.position, parent), angle: parent.angle+enfant.angle,
    roulis: enfant.roulis, echelle: parent.echelle*enfant.echelle }
}

/** Position mondiale du conteneur du GLB. Conserver la translation et l'échelle internes du nœud glTF. */
function piece<S extends Stade>(fiche: Fiche<S>, stade: S, pose: Pose, loin: boolean): Piece {
  const [x,y,z] = fiche.ancrages[stade][loin ? 1 : 0]
  return { ...pose, position: deplacer([-x,-y,-z], pose), stade, loin, support: stade === 'nu',
    espece: fiche.espece, fichier: fiche.stades[stade][loin ? 3 : 0] }
}

export function bouquet(c: Collection, espece: string, stade: Exclude<Stade,'nu'>, loin = false): Piece {
  const f = chercher(c, espece)
  if (!f || !Object.hasOwn(f.stades, stade)) throw new Error('Forme ou stade inconnu')
  return piece(f, stade, origine, loin)
}

export function accessoire(c: Collection, support: string, loin = false): Piece {
  const s = c.supports.get(support)
  if (!s) throw new Error('Support inconnu')
  return piece(s, 'nu', origine, loin)
}

/** Le support et les bouquets peuvent changer de détail séparément sans déplacement de l'attache. */
export function assembler(c: Collection, lot: Lot, loin = false, loinSupport = loin, base = origine): Piece[] {
  const f = chercher(c, lot.espece), s = c.supports.get(lot.support)
  if (!s || !f?.supports.includes(lot.support)) throw new Error('Support incompatible avec cette forme')
  const resultat = [piece(s, 'nu', base, loinSupport)]
  const stade = lot.stade
  if (stade === 'nu') return resultat
  if (!Object.hasOwn(f.stades, stade)) throw new Error('Stade inconnu')
  for (const pose of s.emplacements[f.implantation]!) resultat.push(piece(f, stade, composer(base, pose), loin))
  return resultat
}

/** Les emplacements vont de bas en haut puis de gauche à droite. Un emplacement vide conserve son rang. */
export function etagere(c: Collection, lots: (Lot | null)[], loin = false): Piece[] {
  const niveaux = c.supports.get('etagere')?.emplacements.plateau
  if (!niveaux || lots.length > niveaux.length) throw new Error('Étagère absente ou pleine')
  const resultat = [accessoire(c, 'etagere', loin)]
  lots.forEach((lot, i) => {
    if (lot) resultat.push(...assembler(c, lot, loin, loin, niveaux[i]))
  })
  return resultat
}

export function adresseModele(dossier: string, fichier: string): string {
  if (!fichierGLB.test(fichier)) throw new Error('Nom GLB invalide')
  return dossier.replace(/\/?$/, '/') + fichier
}

/** Chaque ouverture reçoit six objets indépendants pour que l'éditeur puisse les modifier. */
export function exemples(): Lot[] {
  return [
    { espece: 'paris-brun', support: 'caissette', stade: 'maturite' },
    { espece: 'pleurote-jaune', support: 'paille', stade: 'croissance' },
    { espece: 'enoki', support: 'flacon', stade: 'maturite' },
    { espece: 'shiitake', support: 'buche', stade: 'maturite' },
    { espece: 'pleurote-rose', support: 'sac', stade: 'maturite' },
    { espece: 'hydne-herisson', support: 'buche', stade: 'maturite' },
  ]
}
