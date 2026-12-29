import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

/** Un « Voir » qui mène à une page inconnue ne casse ni le typage ni l'écran : il se contrôle ici. */
it('chaque « Voir » de la trésorerie ouvre une page qui existe, et son onglet (FB-J27UBA)', () => {
  const liens = [...readFileSync('src/lib/comptabilite/tresorerie.server.ts', 'utf8').matchAll(/lien: '(\/[^']+)'/g)].map((m) => m[1])
  expect(liens).toContain('/comptabilite/rapports?tab=tva')
  for (const lien of liens) {
    const [chemin, requete] = lien.split('?'), page = `src/app${chemin}/page.tsx`
    expect(existsSync(page), lien).toBe(true)
    const onglet = new URLSearchParams(requete).get('tab')
    if (onglet) {
      const source = readFileSync(page, 'utf8')
      expect(source, lien).toContain('.get("tab")')
      expect(source, lien).toContain(`<TabsContent value="${onglet}"`)
    }
  }
})
