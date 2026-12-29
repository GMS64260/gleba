/**
 * Une route ne dit jamais « € » en dur : une ferme en francs Pacifique lisait des euros
 * dans ses refus et sur ses contrats de réservation (2026-12-29). Passer par
 * `formatMontantDevise` avec la devise de l'exploitation, ou ne pas nommer la monnaie.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const RACINE = 'src/app/api'
/** Déclaration de TVA métropolitaine, toujours en euros, et prix de l'abonnement à Gleba. */
const EN_EUROS = /^src\/app\/api\/(comptabilite\/tva|abonnement)\//
const COMMENTAIRE = /^\s*(\/\/|\*|\/\*)|\/\/[^'"`]*€/

it('aucune route n’écrit « € » en dur', () => {
  const fichiers = (readdirSync(RACINE, { recursive: true }) as string[]).map((f) => join(RACINE, f)).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
  expect(fichiers.length).toBeGreaterThan(200)
  const fautes = fichiers.filter((f) => !EN_EUROS.test(f)).flatMap((f) =>
    readFileSync(f, 'utf8').split('\n').flatMap((ligne, i) => (ligne.includes('€') && !COMMENTAIRE.test(ligne) ? [`${f}:${i + 1} ${ligne.trim().slice(0, 100)}`] : [])))
  expect(fautes).toEqual([])
})
