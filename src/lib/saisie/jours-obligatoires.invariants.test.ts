import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'

/**
 * Un champ « jour » prérempli à aujourd'hui date un événement. Vidé, il partait
 * absent et le serveur mettait aujourd'hui (fiche du 2026-12-27) : il est
 * obligatoire, sauf si son absence a un sens.
 */
const FACULTATIFS: Record<string, string> = {
  'components/elevage/ReproductionTab.tsx:dateAccouplement': 'calculateur : rien ne s’enregistre',
  'components/elevage/AlimentationTab.tsx:formData.datePrevue': 'rappel facultatif, vide = pas de rappel',
  'app/comptabilite/factures/page.tsx:factureData.echeance': 'facultative : la facture n’en porte pas',
}
const balises = (source: string) => {
  const trouvees: { texte: string; debut: number }[] = []
  for (const m of source.matchAll(/<(?:Input|input)\b/g)) {
    let i = m.index + m[0].length, profondeur = 0
    for (; i < source.length; i++) {
      if (source[i] === '{') profondeur++
      else if (source[i] === '}') profondeur--
      else if (source[i] === '>' && !profondeur && source[i - 1] !== '=') break
    }
    trouvees.push({ texte: source.slice(m.index, i + 1), debut: m.index })
  }
  return trouvees
}

it('chaque jour prérempli à aujourd’hui est obligatoire', () => {
  const racine = path.join(process.cwd(), 'src')
  const oublies: string[] = []
  for (const f of readdirSync(racine, { recursive: true }) as string[]) {
    if (!f.endsWith('.tsx') || f.includes('.test.')) continue
    const source = readFileSync(path.join(racine, f), 'utf8')
    for (const { texte } of balises(source)) {
      if (!texte.includes('type="date"') || /\brequired\b/.test(texte)) continue
      const valeur = /value=\{([\w.]+)\}/.exec(texte)?.[1]
      if (!valeur) continue
      const champ = valeur.split('.').at(-1)!
      // `date: todayLocalISO()` dans l'état du formulaire, ou `useState(todayLocalISO())`.
      const prerempli = valeur.includes('.')
        ? new RegExp(`\\b${champ}: (todayLocalISO|jourLocalISO|aujourdhuiPiece)\\(`).test(source)
        : new RegExp(`\\[${champ}, \\w+\\] = (React\\.)?useState(<string>)?\\((\\(\\) => )?(todayLocalISO|jourLocalISO)\\(`).test(source)
      if (prerempli && !FACULTATIFS[`${f}:${valeur}`]) oublies.push(`${f}:${valeur}`)
    }
  }
  expect(oublies).toEqual([])
})
