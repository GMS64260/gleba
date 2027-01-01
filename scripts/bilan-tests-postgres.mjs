// Une garde de nom de base peut rendre une suite entièrement verte sans
// exécuter un seul cas. Recouper les résultats du même passage de CI.
import { relative, sep } from 'node:path'

const reservations = 'src/app/api/elevage/reservations/route.integration.test.ts'

function* cas(rapport, banc) {
  if (!rapport?.success || !rapport.testResults?.length) throw new Error(`Rapport ${banc} vide ou en échec.`)
  for (const resultat of rapport.testResults) {
    const fichier = relative(process.cwd(), resultat.name).split(sep).join('/')
    if (!resultat.assertionResults?.length) throw new Error(`${banc} — ${fichier} sans test.`)
    for (const test of resultat.assertionResults) {
      if (!test.fullName || !test.title) throw new Error(`${banc} — test sans nom dans ${fichier}.`)
      yield { fichier, test, cle: JSON.stringify([fichier, test.fullName]) }
    }
  }
}

export function bilanPostgres(commun, dedies, contexteFiscalDisponible) {
  // Seul le schéma complet conserve le régime de TVA d'une vente. Chacun
  // des deux changements de régime est admis une fois sur le schéma public.
  const horsSchema = new Set(contexteFiscalDisponible ? [] : [
    'vendue en reel-normal, annulée en franchise-293b',
    'vendue en franchise-293b, annulée en reel-normal',
  ])
  const preuves = new Map()
  for (const [banc, rapport] of Object.entries(dedies)) {
    const occurrences = new Map()
    for (const { fichier, test, cle } of cas(rapport, banc)) {
      if (test.status !== 'passed') throw new Error(`${banc} — ${fichier} — ${test.fullName} non réussi.`)
      // it.each peut produire le même titre pour plusieurs jeux de données.
      // Rejouer deux fois le même banc ne couvre pas un second jeu absent.
      const nombre = (occurrences.get(cle) ?? 0) + 1
      occurrences.set(cle, nombre)
      preuves.set(cle, Math.max(nombre, preuves.get(cle) ?? 0))
    }
  }

  const manquants = []
  const bilan = { commun: 0, repris: 0, horsSchema: 0 }
  for (const { fichier, test, cle } of cas(commun, 'commun')) {
    if (test.status === 'passed') {
      bilan.commun++
      continue
    }
    const nombre = preuves.get(cle) ?? 0
    if (test.status === 'skipped' && nombre > 0) {
      preuves.set(cle, nombre - 1)
      bilan.repris++
    } else if (test.status === 'skipped' && fichier === reservations &&
      test.title.includes('l’annulation reprend le régime de la vente') && horsSchema.delete(test.title.split(' : ')[0])) {
      bilan.horsSchema++
    } else {
      manquants.push(`${fichier} — ${test.fullName} (${test.status})`)
    }
  }
  if (manquants.length) throw new Error(`Tests PostgreSQL sans résultat valide\n${manquants.join('\n')}`)
  return bilan
}
