// @ts-check
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** @typedef {import('@playwright/test/reporter').Reporter} Reporter */

/**
 * Chaque scénario sélectionné doit réussir au premier passage.
 * @implements {Reporter}
 */
export default class Verification {
  /** @param {{ dossier?: string, groupe?: string, moteur?: string }} options */
  constructor(options = {}) { this.options = options }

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

    // Un bilan par groupe terminé, sans mot de passe, URL de base ni trace de session.
    const { dossier, groupe, moteur } = this.options
    if (!dossier) return
    try {
      if (!groupe || !/^[a-z][a-z0-9_-]*$/.test(groupe)) throw new Error('Groupe absent')
      const parcours = cas.map(c => ({ id: c.id, titre: c.title, dureeMs: c.results[0].duration }))
      await writeFile(join(dossier, groupe + '.json'), JSON.stringify({ groupe, moteur, parcours }, null, 2) + '\n',
        { flag: 'wx', mode: 0o600 })
    } catch {
      console.error('Impossible de conserver le bilan des parcours.')
      return { status: 'failed' }
    }
  }
}
