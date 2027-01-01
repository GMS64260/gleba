// Suites d'intégration à base dédiée : chacune refuse toute base qui ne porte pas
// son nom (garde de nom), si bien qu'aucune ne tournait en CI ni dans
// `scripts/tests-integration.mjs`. Ce lanceur crée pour chacune sa base jetable
// à partir d'un modèle migré une seule fois, lance la suite, puis supprime la base.
//
//   TEST_ADMIN_DATABASE_URL=postgresql://postgres:…@127.0.0.1:5432/postgres \
//     node scripts/tests-integration-dedies.mjs [filtre]
//
// L'URL d'administration ne sert qu'à créer et supprimer les bases listées
// ci-dessous ; elle doit désigner un PostgreSQL local. Aucune donnée réelle.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Prisma, PrismaClient } from '@prisma/client'
import { bilanPostgres } from './bilan-tests-postgres.mjs'

const MODELE = 'gleba_integration_modele'
const INTEGRATION = ['--config', 'vitest.integration.config.ts']
const qa = (nom) => ['--config', `scripts/qa/vitest-${nom}.config.mjs`]

/** base : nom exigé par la garde de la suite ; variables : celles que la suite lit en plus de DATABASE_URL. */
export const SUITES = [
  { nom: 'reglements', base: 'gleba_reglements_qa_banque_20261027_c1c1c1', variables: ['GLEBA_BANQUE_QA_DATABASE_URL'],
    vitest: [...INTEGRATION, 'src/lib/comptabilite/__tests__/reglements.integration.test.ts'] },
  { nom: 'elevage', base: 'gleba_reglements_qa_elevage_20261028_c1c1c1', variables: ['GLEBA_ELEVAGE_QA_DATABASE_URL'],
    vitest: qa('elevage-fiabilite') },
  { nom: 'capteurs', base: 'gleba_capteurs_regression', variables: ['CAPTEURS_TEST_DATABASE_URL'],
    vitest: [...INTEGRATION, 'src/lib/capteurs/postgres.integration.test.ts'] },
  { nom: 'verger-parcours', base: 'gleba_verger_qa_corrige_20261028_c1c1c1c1', variables: ['GLEBA_VERGER_QA_DATABASE_URL'],
    vitest: [...INTEGRATION, 'src/lib/verger/__tests__/parcours.integration.test.ts'] },
  { nom: 'verger-six-points', base: 'gleba_verger_qa_corrige_20261028_c2c2c2c2', variables: ['GLEBA_VERGER_QA_DATABASE_URL'],
    vitest: [...INTEGRATION, 'src/lib/verger/__tests__/six-points.integration.test.ts'] },
  { nom: 'verger-transformation', base: 'gleba_verger_qa_corrige_20261028_c3c3c3c3', variables: ['GLEBA_VERGER_QA_DATABASE_URL'],
    vitest: [...INTEGRATION, 'src/lib/verger/__tests__/transformation.integration.test.ts'] },
  { nom: 'verger-raccords', base: 'gleba_verger_qa_raccords_c1c1c1c1', variables: ['GLEBA_VERGER_RACCORDS_QA_DATABASE_URL'],
    vitest: qa('verger-raccords') },
  { nom: 'verger-commercial', base: 'gleba_verger_bl_qa_20261028_c1c1c1c1', variables: ['GLEBA_VERGER_BL_QA_DATABASE_URL'],
    vitest: [...INTEGRATION, 'src/lib/verger/__tests__/suivi-commercial.integration.test.ts'] },
  { nom: 'agroclimat', base: 'gleba_agroclimat_qa_ci', variables: ['GLEBA_AGROCLIMAT_QA_DATABASE_URL'],
    vitest: [...INTEGRATION, 'src/lib/agroclimat/import-safran.integration.test.ts'] },
  { nom: 'associations', base: 'gleba_jetable_associations_ci', variables: ['GLEBA_ASSOCIATIONS_QA_DATABASE_URL'],
    vitest: [...INTEGRATION, 'src/app/api/associations/migration-famille.postgres.test.ts', 'src/app/api/associations/migration-desactivation.postgres.test.ts'] },
  { nom: 'parcours-ferme', base: 'gleba_parcours_qa_c1c1c1c1', variables: ['GLEBA_PARCOURS_QA_DATABASE_URL'], vitest: qa('parcours-ferme') },
  { nom: 'parcours-maraichage', base: 'gleba_devis_qa_maraichage_c1c1c1c1', variables: ['GLEBA_COMMERCIAL_QA_DATABASE_URL'], vitest: qa('maraichage') },
  { nom: 'saisies', base: 'gleba_saisies_qa_c1c1c1c1', variables: ['GLEBA_SAISIES_QA_DATABASE_URL'], vitest: qa('saisies') },
]

function urlAdmin() {
  let url
  try { url = new URL(process.env.TEST_ADMIN_DATABASE_URL) } catch { /* le message ne reprend pas l'URL (identifiants) */ }
  if (!url || !['postgresql:', 'postgres:'].includes(url.protocol) || !['localhost', '127.0.0.1'].includes(url.hostname)) {
    console.error('TEST_ADMIN_DATABASE_URL doit désigner un PostgreSQL local (localhost ou 127.0.0.1).')
    process.exit(1)
  }
  url.hostname = '127.0.0.1' // exigé tel quel par la garde des capteurs
  return url
}

function lancer(args, env) {
  const r = spawnSync(process.execPath, args, { stdio: 'inherit', env: { ...process.env, ...env } })
  if (r.error) console.error(r.error.message)
  return r.status ?? 1
}

async function main() {
  const admin = urlAdmin()
  const urlDe = (base) => { const u = new URL(admin); u.pathname = '/' + base; return u.toString() }
  const filtre = process.argv[2]
  const rapports = process.env.GLEBA_RAPPORTS_PG
  if (rapports && filtre) throw new Error('Un bilan complet nécessite toutes les suites, sans filtre.')
  const suites = SUITES.filter((s) => !filtre || s.nom.includes(filtre))
  if (!suites.length) throw new Error('Aucune suite dédiée ne correspond au filtre.')
  for (const s of suites) {
    // Les configurations QA énumèrent leurs fichiers (deux pour l'élevage).
    // Si l'un disparaît, le fichier restant peut suffire à satisfaire Vitest.
    const config = s.vitest[1]
    const fichiers = config === 'vitest.integration.config.ts'
      ? s.vitest.slice(2)
      : (await import(pathToFileURL(config).href)).default.test.include
    if (!fichiers.length) throw new Error(`Suite ${s.nom} vide.`)
    for (const fichier of fichiers) {
      if (!existsSync(fichier)) throw new Error(`Suite ${s.nom} : ${fichier} introuvable.`)
    }
  }
  const db = new PrismaClient({ datasources: { db: { url: admin.toString() } } })
  // Les noms viennent tous de la liste ci-dessus : aucune base d'utilisateur ne peut être visée.
  const sql = (texte) => db.$executeRawUnsafe(texte)
  const echecs = []
  try {
    await sql(`DROP DATABASE IF EXISTS "${MODELE}"`)
    await sql(`CREATE DATABASE "${MODELE}"`)
    if (lancer(['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { DATABASE_URL: urlDe(MODELE) }) !== 0) {
      throw new Error('Migrations du modèle en échec.')
    }
    for (const s of suites) {
      const url = urlDe(s.base)
      await sql(`DROP DATABASE IF EXISTS "${s.base}"`)
      await sql(`CREATE DATABASE "${s.base}" TEMPLATE "${MODELE}"`)
      console.log(`\n=== ${s.nom} (base ${s.base}) ===`)
      const env = { DATABASE_URL: url, TZ: 'Europe/Paris', ...Object.fromEntries(s.variables.map((v) => [v, url])) }
      try {
        const options = ['--reporter=default', '--reporter=./scripts/qa/exiger-tests-executes.mjs']
        if (rapports) options.push('--reporter=json', '--outputFile.json=' + join(rapports, s.nom + '.json'))
        if (lancer(['node_modules/vitest/vitest.mjs', 'run', ...options, ...s.vitest], env) !== 0) echecs.push(s.nom)
      } finally {
        await sql(`DROP DATABASE IF EXISTS "${s.base}" WITH (FORCE)`)
      }
    }
  } finally {
    await sql(`DROP DATABASE IF EXISTS "${MODELE}"`).catch(() => {})
    await db.$disconnect()
  }
  if (echecs.length) { console.error(`\nSuites en échec : ${echecs.join(', ')}`); process.exit(1) }
  if (rapports) {
    const lire = (nom) => JSON.parse(readFileSync(join(rapports, nom + '.json'), 'utf8'))
    const dedies = Object.fromEntries(['lait', ...suites.map(s => s.nom)].map(nom => [nom, lire(nom)]))
    const contexte = Object.hasOwn(Prisma.VenteManuelleScalarFieldEnum ?? {}, 'contexteFiscal')
    const bilan = bilanPostgres(lire('commune'), dedies, contexte)
    console.log(`Base commune : ${bilan.commun} réussis ici, ${bilan.repris} sur une autre base, ${bilan.horsSchema} hors schéma.`)
  }
  console.log(`\n${suites.length} suite(s) à base dédiée : toutes vertes.`)
}

main().catch((e) => { console.error(e?.message || e); process.exit(1) })
