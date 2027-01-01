// Seconde passe des témoins dont le résultat dépend du fuseau du processus.
// TZ est transmis AVANT le démarrage de Vitest et de ses processus enfants.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const racine = fileURLToPath(new URL('../', import.meta.url))
const fuseau = process.argv[2] ?? 'UTC'
if (!['UTC', 'Europe/Paris'].includes(fuseau)) {
  throw new Error(`Fuseau non prévu pour cette passe : ${fuseau}`)
}

const publiques = [
  'src/lib/jour-civil.test.ts',
  'src/lib/jardin/frise.test.ts',
  'src/components/commercial/formulaire-document.test.ts',
  'src/lib/dates/jours-civils.test.ts',
  'src/lib/__tests__/irrigation-recording.test.ts',
  'src/app/api/elevage/animaux/[id]/route.test.ts',
  'src/app/api/elevage/ventes/route.fiabilite.test.ts',
  'src/app/api/elevage/tournee/route.test.ts',
  'src/app/maraichage/recoltes/saisie/page.test.ts',
  'src/app/maraichage/recoltes/vente-homonymes.test.ts',
  'src/app/comptabilite/export/page.test.ts',
  'src/app/comptabilite/factures/page.test.ts',
]
const privees = [
  'src/lib/chat/reponses-directes.test.ts',
  'src/lib/caisse/archive-format.test.ts',
  'src/lib/caisse/receptions-comptables.test.ts',
]
const existe = fichier => existsSync(new URL(`../${fichier}`, import.meta.url))
for (const fichier of publiques) {
  if (!existe(fichier)) throw new Error(`Suite publique introuvable : ${fichier}`)
}
const presentes = [...publiques, ...privees.filter(existe)]
console.info(`Passe TZ=${fuseau} : ${presentes.length} suites`)

const resultat = spawnSync(process.execPath, [
  fileURLToPath(new URL('../node_modules/vitest/vitest.mjs', import.meta.url)),
  // Plusieurs tests changent ensuite process.env.TZ. Node ne répercute
  // ces changements sur Date que dans le thread principal d'un processus.
  'run', ...presentes, '--pool=forks', '--maxWorkers=1',
  '--reporter=default', '--reporter=./scripts/qa/exiger-tests-executes.mjs',
], {
  cwd: racine,
  env: { ...process.env, TZ: fuseau },
  stdio: 'inherit',
})
if (resultat.error) throw resultat.error
process.exit(resultat.status ?? 1)
