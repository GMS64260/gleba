import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { NextRequest } from 'next/server'
import { describe, expect, it } from 'vitest'
import { CORPS_MAX, refusCorpsCoupe } from './corps-coupe'

const envoi = (taille?: number) => new NextRequest('http://localhost/api/import', { method: 'POST', headers: taille === undefined ? {} : { 'content-length': String(taille) } })

describe('envoi que Next couperait à 10 Mo', () => {
  it('dit la taille reçue et la limite, avant de lire un corps tronqué', async () => {
    const refus = refusCorpsCoupe(envoi(21 * 1024 * 1024), '10 Mo')
    expect(refus?.status).toBe(413)
    expect((await refus!.json()).error).toBe('Fichier trop volumineux : 21 Mo (max 10 Mo).')
  })
  it('laisse passer ce qui arrive entier, ou sans taille annoncée', () => {
    expect([CORPS_MAX, 12, undefined].map((t) => refusCorpsCoupe(envoi(t), '10 Mo'))).toEqual([null, null, null])
  })
  it('chaque route qui lit un formulaire borne sa taille avant de le lire', () => {
    const racine = join(process.cwd(), 'src/app/api')
    const routes = readdirSync(racine, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('route.ts'))
    const sans = routes.filter((f) => {
      const source = readFileSync(join(racine, f), 'utf8'), lecture = source.search(/request\.formData\(\)/)
      return lecture >= 0 && !/refusCorpsCoupe\(|content-length|lireFormulaireAvis/.test(source.slice(0, lecture))
    })
    expect(sans).toEqual([])
  })
})
