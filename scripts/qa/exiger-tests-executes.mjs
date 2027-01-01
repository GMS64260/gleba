// Sur les bancs dédiés, une garde mal configurée peut ignorer tous les tests
// d'un fichier et laisser Vitest terminer en succès. Le banc commun, lui,
// découvre volontairement des fichiers réservés à d'autres bases.
export default class ExigerTestsExecutes {
  onTestRunEnd(modules) {
    for (const fichier of modules) {
      const tests = [...fichier.children.allTests()]
      const ignores = tests.filter(test => test.result().state === 'skipped')
      if (!tests.length || ignores.length) {
        console.error(`${fichier.moduleId} : ${ignores.length} test(s) ignoré(s) sur ${tests.length}. Vérifier la configuration du banc.`)
        process.exitCode = 1
      }
    }
  }
}
