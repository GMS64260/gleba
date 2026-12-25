import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Une source de COPY absente du dépôt casse `docker build` depuis un clone
// (issue #166). La CI ne construit pas l'image : ce test tient lieu de garde.
const racine = process.cwd()
const copies = readFileSync(join(racine, 'Dockerfile'), 'utf8')
  .replace(/\\\r?\n/g, ' ')
  .split(/\r?\n/)
  .map((ligne) => ligne.trim())
  .filter((ligne) => /^COPY\s/i.test(ligne))

describe('Dockerfile : sources des COPY', () => {
  it('lit au moins les COPY attendus', () => {
    expect(copies.length).toBeGreaterThan(10)
  })

  it('ne copie que des chemins du dépôt, hors produits du build et motifs facultatifs', () => {
    const absents: string[] = []
    for (const ligne of copies) {
      const mots = ligne.split(/\s+/).slice(1)
      const depuisEtape = mots.some((mot) => mot.startsWith('--from='))
      for (const source of mots.filter((mot) => !mot.startsWith('--')).slice(0, -1)) {
        const chemin = depuisEtape ? source.replace(/^\/app\//, '') : source
        // node_modules et .next naissent du build ; un motif sans correspondance est ignoré par BuildKit.
        if (/^(node_modules|\.next)(\/|$)/.test(chemin) || /[*?[]/.test(chemin)) continue
        if (!existsSync(join(racine, chemin))) absents.push(chemin)
      }
    }
    expect(absents).toEqual([])
  })
})
