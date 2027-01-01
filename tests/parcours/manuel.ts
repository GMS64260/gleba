import { writeFileSync } from 'node:fs'
import { PrismaClient } from '@prisma/client'
import { creerFerme, homonymes, pommier, radisPrets, type Ferme } from './donnees'
import { verifierBanc } from './garde.mjs'

async function preparer() {
  const url = verifierBanc(process.env)
  const fichier = process.env.GLEBA_PARCOURS_ACCES
  if (!fichier) throw new Error('Dossier temporaire du banc requis.')
  const db = new PrismaClient()
  try {
    const depart = await creerFerme(db)
    const recolte = await creerFerme(db)
    await radisPrets(db, recolte)
    await pommier(db, recolte)
    await homonymes(db, recolte)
    const compte = (f: Ferme) => [f.email, f.mot, ''].join('\n')
    writeFileSync(fichier, [
      url.origin + '/login', '',
      'Campagne à créer dès la parcelle', compte(depart),
      'Radis prêts à récolter, pommier et deux clients homonymes', compte(recolte),
    ].join('\n'), { mode: 0o600, flag: 'wx' })
  } finally {
    await db.$disconnect()
  }
}

preparer().catch(erreur => {
  console.error('Échec de la création des comptes fictifs.', erreur.code ?? '')
  process.exitCode = 1
})
