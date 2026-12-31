import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export function verifierProjet(racine) {
  for (const dir of [racine, join(racine, 'prisma')]) {
    const fichiers = readdirSync(dir)
    if (fichiers.some(nom => /^\.env($|\.)/.test(nom) && nom !== '.env.example')) {
      throw new Error('Choisissez une copie de travail sans fichier .env pour ces essais.')
    }
  }
  if (!existsSync(join(racine, 'node_modules/.prisma/client/index.js'))) {
    throw new Error('Générez le client Prisma de cette copie avant de lancer les parcours.')
  }
}

/** Appelée avant toute écriture, y compris si quelqu'un lance Playwright directement. */
export function verifierBanc(env) {
  const id = env.GLEBA_PARCOURS_ID
  if (!/^[a-f0-9]{16}$/.test(id ?? '')) throw new Error('Passez par le lanceur de parcours.')
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(env.GLEBA_PARCOURS_URL ?? '')) throw new Error('Serveur local de parcours requis.')
  let base
  try { base = new URL(env.DATABASE_URL) } catch { throw new Error('URL de base de test invalide.') }
  if (base.protocol !== 'postgresql:' || base.hostname !== '127.0.0.1' || !Number(base.port) ||
      base.pathname !== '/gleba_parcours_qa_' + id || base.username !== 'postgres' ||
      base.search !== '?connection_limit=5' || base.hash || !/^[0-9a-f]{48}$/.test(base.password)) {
    throw new Error('Le banc exige sa propre base PostgreSQL jetable sur la boucle locale.')
  }
  const url = new URL(env.GLEBA_PARCOURS_URL)
  if (!url.port || url.port === base.port) throw new Error('Ports distincts requis pour le navigateur et la base.')
  return url
}

/** Un nouveau fichier de campagne doit être joué par « tous » ou signalé. */
export function groupesParcours(fichiers) {
  const suites = fichiers.filter(nom => nom.endsWith('.spec.ts'))
  if (!suites.length) throw new Error('Aucun parcours disponible.')
  return suites.sort().map(nom => {
    const groupe = nom.slice(0, -'.spec.ts'.length)
    if (!/^[a-z][a-z0-9_-]*$/.test(groupe) || ['tous', 'manuel'].includes(groupe)) {
      throw new Error('Nom de parcours non pris en charge ' + nom)
    }
    return groupe
  })
}
