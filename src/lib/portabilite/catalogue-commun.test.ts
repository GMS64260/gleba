import { Prisma } from '@prisma/client'
import { describe, expect, it, vi } from 'vitest'
import { describeManifest } from '@/lib/account-transfer'
import { CATALOGUES_COMMUNS, rattacherCatalogueCommun } from './catalogue-commun'

describe('catalogue commun d’une table du compte', () => {
  it('aucune donnée du compte ne dépend d’une ligne que la restauration ne sait pas retrouver', () => {
    const { byClass } = describeManifest()
    const classe = new Map(Object.entries(byClass).flatMap(([c, noms]) => noms.map((nom) => [nom, c] as const)))
    const modeles = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]))
    const facultatif = (nom: string, champ: string) => modeles.get(nom)!.fields.some((f) => f.name === champ && !f.isRequired)
    const introuvables = [...modeles.values()].filter((m) => ['owned', 'child'].includes(classe.get(m.name)!)).flatMap((m) => m.fields.flatMap((f) => {
      const cles = (f.relationFromFields ?? []).filter((c) => c !== 'userId')
      if (f.kind !== 'object' || !cles.length || f.type === 'User' || cles.some((c) => facultatif(m.name, c))) return []
      const sansProprietaire = classe.get(f.type) === 'owned' && facultatif(f.type, 'userId') && !CATALOGUES_COMMUNS.has(f.type)
      return classe.get(f.type) === 'excluded' || sansProprietaire ? [`${m.name}.${f.name} → ${f.type}`] : []
    }))
    expect(introuvables).toEqual([])
  })

  it('ne lit que les tables déclarées', async () => {
    const lire = vi.fn(async () => [{ id: 'commune' }]), carte = new Map<unknown, unknown>()
    await rattacherCatalogueCommun({ name: 'Animal', pkField: 'id' }, lire, carte)
    expect([lire.mock.calls.length, carte.size]).toEqual([0, 0])
    await rattacherCatalogueCommun({ name: 'MaladieElevage', pkField: 'id' }, lire, carte)
    expect(lire).toHaveBeenCalledWith({ where: { userId: null }, select: { id: true } })
    expect([...carte]).toEqual([['commune', 'commune']])
  })
})
