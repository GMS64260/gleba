import { randomBytes } from 'node:crypto'
import type { PrismaClient } from '@prisma/client'
import { hash } from 'bcryptjs'

export type Ferme = { userId: string; email: string; mot: string; especeId: string; jour: string }

export function date(jour: string, decalage: number) {
  const d = new Date(jour + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + decalage)
  return d
}

export const iso = (jour: string, decalage: number) => date(jour, decalage).toISOString().slice(0, 10)

export async function creerFerme(db: PrismaClient): Promise<Ferme> {
  const email = 'radis-' + randomBytes(6).toString('hex') + '@example.invalid'
  const mot = randomBytes(16).toString('hex')
  const { id: userId } = await db.user.create({ data: {
    email, password: await hash(mot, 10), name: 'Ferme témoin', emailVerified: true, active: true,
  } })
  await db.userPreference.create({ data: { userId, key: 'onboarding_completed', value: 'true' } })
  await db.exploitation.create({ data: {
    userId, raisonSociale: 'Ferme fictive', formeJuridique: 'EI', regimeFiscal: 'micro-BA',
    emailContact: email, adresseSiege: '1 voie témoin', codePostal: '64000', ville: 'Essai',
    regimeTva: 'reel-normal', siren: '000000000',
  } })
  const { id: especeId } = await db.espece.create({ data: {
    userId, nom: 'Radis', uniteRendement: 'kg_m2', rendement: 2,
    modeSemis: 'graine_directe', besoinEau: 4, doseSemis: 2, uniteDose: 'g_m2',
  } })
  const jour = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })
  return { userId, email, mot, especeId, jour }
}

/** Point de départ des essais courts. La campagne longue crée planche et culture à l'écran. */
export async function radisPrets(db: PrismaClient, { userId, especeId, jour }: Ferme) {
  const { id: plancheId } = await db.planche.create({ data: {
    userId, nom: 'Planche 1', type: 'Plein champ', largeur: 1, longueur: 10, surface: 10,
  } })
  const { id } = await db.culture.create({ data: {
    userId, especeId, plancheId, annee: date(jour, 0).getUTCFullYear(),
    dateSemis: date(jour, -52), datePlantation: date(jour, -40), dateRecolte: date(jour, -1),
    semisFait: true, plantationFaite: true, longueur: 10, nbRangs: 2, espacement: 20, quantite: 100,
  } })
  return id
}

export function pommier(db: PrismaClient, { userId }: Ferme) {
  return db.arbre.create({ data: {
    userId, nom: 'Pommier témoin', type: 'fruitier', espece: 'Pommier', posX: 0, posY: 0,
  } })
}

export async function homonymes(db: PrismaClient, { userId }: Ferme) {
  const nom = 'Camille Témoin'
  await db.client.create({ data: { userId, nom, adresse: '1 rue du test', ville: 'Agen', codePostal: '47000' } })
  return db.client.create({ data: { userId, nom, adresse: '2 rue du test', ville: 'Pau', codePostal: '64000' } })
}
