import { describe, expect, it } from 'vitest'
import { configSchema } from 'next/dist/server/config-schema'
import nextConfig from '../../next.config.mjs'

// Next retire des réglages expérimentaux d'une version à l'autre et se contente alors d'un
// avertissement dans le journal de construction. La borne mémoire du compilateur était ainsi
// ignorée depuis une mise à jour, jusqu'à ce que l'image ne se construise plus.
describe('next.config.mjs', () => {
  it('ne porte aucun réglage que la version installée de Next ignorerait', () => {
    const inconnus = (configSchema.safeParse(nextConfig).error?.issues ?? []).map(
      (i: { path: (string | number)[]; message: string }) => `${i.path.join('.') || 'racine'} : ${i.message}`,
    )
    expect(inconnus).toEqual([])
  })

  it("n'accumule pas en mémoire un cache de construction que l'image ne relit jamais", () => {
    expect(nextConfig.experimental?.turbopackFileSystemCacheForBuild).toBe(false)
  })
})
