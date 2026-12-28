/**
 * Contrôle TypeScript complet, en plusieurs processus successifs.
 *
 * `tsc` garde en mémoire tout ce qu'il a déduit : le 2026-12-28, l'image de production a dépassé
 * ses 3 Go de tas et ne se construisait plus. Ici, chaque processus charge le même projet et ne
 * vérifie que sa part des fichiers, puis rend sa mémoire. L'ensemble vérifie chaque fichier du
 * projet une fois, comme `tsc --noEmit -p <projet>`, et s'arrête au premier lot en erreur.
 *
 * Usage : node scripts/verifier-types-par-lots.mjs [projet] [nombre de lots]
 */
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

/**
 * Part d'un lot : une tranche de fichiers voisins. Un écran et ses composants partagent leurs types ;
 * les éparpiller ferait déduire presque tout le projet à chaque lot (2,4 Go pour un tiers des fichiers).
 */
export const partDuLot = (fichiers, lot, lots) => fichiers.slice(Math.floor((lot * fichiers.length) / lots), Math.floor(((lot + 1) * fichiers.length) / lots))

/** Erreurs du projet pour un lot. Celles qui ne tiennent à aucun fichier sont lues par chaque lot. */
export function verifierLot(projet, lot, lots) {
  const chemin = resolve(projet)
  const lu = ts.readConfigFile(chemin, ts.sys.readFile)
  if (lu.error) return { erreurs: [lu.error], verifies: [], total: 0 }
  const config = ts.parseJsonConfigFileContent(lu.config, ts.sys, dirname(chemin), { noEmit: true, incremental: false, composite: false }, chemin)
  const programme = ts.createProgram({ rootNames: config.fileNames, options: config.options, projectReferences: config.projectReferences, configFileParsingDiagnostics: config.errors })
  // Mêmes fichiers que `tsc` : les racines et tout ce qu'elles importent. `skipLibCheck` écarte les
  // déclarations : les retirer d'ici donne des tranches égales sans rien vérifier de moins.
  const fichiers = programme.getSourceFiles().filter((f) => !(config.options.skipLibCheck && f.isDeclarationFile)).sort((a, b) => (a.fileName < b.fileName ? -1 : 1))
  const verifies = partDuLot(fichiers, lot, lots)
  const erreurs = [...programme.getConfigFileParsingDiagnostics(), ...programme.getOptionsDiagnostics()]
  for (const f of verifies) erreurs.push(...programme.getSyntacticDiagnostics(f), ...programme.getSemanticDiagnostics(f))
  erreurs.push(...programme.getGlobalDiagnostics())
  return { erreurs: erreurs.filter((d) => d.category === ts.DiagnosticCategory.Error), verifies: verifies.map((f) => f.fileName), total: fichiers.length }
}

const [, script, projet = 'tsconfig.json', lots = '3', lot] = process.argv
if (script && resolve(script) === fileURLToPath(import.meta.url)) {
  const n = Number(lots)
  if (!Number.isInteger(n) || n < 1) throw new Error(`Nombre de lots invalide : ${lots}`)
  if (lot === undefined) {
    for (let i = 0; i < n; i++) {
      const { status, signal } = spawnSync(process.execPath, [...process.execArgv, script, projet, lots, String(i)], { stdio: 'inherit' })
      if (status !== 0) { console.error(`Lot ${i + 1}/${n} en échec${signal ? ` (${signal})` : ''}`); process.exit(status || 1) }
    }
  } else {
    const debut = Date.now(), { erreurs, verifies, total } = verifierLot(projet, Number(lot), n)
    if (erreurs.length) console.error(ts.formatDiagnostics([...ts.sortAndDeduplicateDiagnostics(erreurs)], { getCanonicalFileName: (f) => f, getCurrentDirectory: () => process.cwd(), getNewLine: () => '\n' }))
    console.log(`Types, lot ${Number(lot) + 1}/${n} : ${verifies.length} fichiers sur ${total}, ${erreurs.length} erreur(s), ${Math.round((Date.now() - debut) / 1000)} s, tas ${Math.round(process.memoryUsage().heapUsed / 1048576)} Mo`)
    process.exit(erreurs.length ? 2 : 0)
  }
}
