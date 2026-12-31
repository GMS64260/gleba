// @ts-check
/** @typedef {import('@playwright/test/reporter').Reporter} Reporter */

/**
 * Chaque scénario sélectionné doit réussir au premier passage.
 * @implements {Reporter}
 */
export default class Verification {
  /** @type {import('@playwright/test/reporter').Suite | undefined} */
  suite

  /** @param {unknown} _config
   *  @param {import('@playwright/test/reporter').Suite} suite */
  onBegin(_config, suite) { this.suite = suite }

  /** @param {import('@playwright/test/reporter').FullResult} resultat
   *  @returns {Promise<{ status: 'failed' } | undefined>} */
  async onEnd(resultat) {
    if (resultat.status !== 'passed') return
    const cas = this.suite?.allTests() ?? []
    const manquants = cas.filter(c => c.expectedStatus !== 'passed' || c.results.length !== 1 || c.results[0].status !== 'passed')
    if (!cas.length || manquants.length) {
      console.error('Parcours absents, ignorés, rejoués ou en échec', manquants.map(c => c.title))
      return { status: 'failed' }
    }
  }
}
