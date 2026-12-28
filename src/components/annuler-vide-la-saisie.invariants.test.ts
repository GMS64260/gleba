/**
 * Fiche du 2026-12-27 : « Annuler » d'une naissance fermait la fenêtre sans
 * vider le formulaire. « Nouvelle naissance » recopiait la portée consultée, et
 * la validait une seconde fois. Huit autres écrans avaient le même bouton.
 *
 * Quand la fermeture par la croix vide la saisie, le bouton qui ferme la même
 * fenêtre la vide aussi : `onOpenChange` ne passe pas par lui.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it('un bouton Annuler vide la saisie comme la croix', () => {
  const fautifs: string[] = []
  for (const fichier of readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx')).map((f) => join('src', f))) {
    const source = readFileSync(fichier, 'utf8')
    for (const m of source.matchAll(/onOpenChange=\{\((\w+)(?::\s*boolean)?\)\s*=>\s*\{([^}]*)\}/g)) {
      const pose = new RegExp(`(set\\w+)\\(${m[1]}\\)`).exec(m[2])?.[1]
      if (!pose || !new RegExp(`if\\s*\\(!${m[1]}\\b`).test(m[2])) continue
      source.split('\n').forEach((ligne, i) => {
        if (new RegExp(`onClick=\\{\\(\\)\\s*=>\\s*${pose}\\(false\\)\\}`).test(ligne)) fautifs.push(`${fichier}:${i + 1}`)
      })
    }
  }
  expect([...new Set(fautifs)]).toEqual([])
})
