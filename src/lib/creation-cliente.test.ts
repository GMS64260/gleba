// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GESTES_PAR_ADRESSE, avecCleDeCreation, ENTETE_CLE_CREATION, garderSousPortee } from './creation-cliente'

afterEach(() => window.localStorage.clear())

/**
 * Contre-revue du 2026-12-31 : pendant un envoi lent, quitter la saisie puis la
 * rouvrir et repeser la même cagette tirait une clé neuve, donc un second lot.
 */
describe('clé d’une pesée encore sans réponse', () => {
  const cree = () => Response.json({ id: 7, unite: 'kg' }, { status: 201 })
  const banc = () => {
    const cles: string[] = []
    let terminer!: (reponse: Response) => void
    const premier = new Promise<Response>((resolve) => { terminer = resolve })
    const brut = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      cles.push(new Headers(init?.headers).get(ENTETE_CLE_CREATION)!)
      return cles.length === 1 ? premier : cree()
    })
    return { cles, terminer, envoyer: avecCleDeCreation(brut as typeof fetch) }
  }
  const pesee = (quantite: number) => ({ method: 'POST', body: JSON.stringify({ cultureId: 5, quantite }), porteePesee: 'portee-fictive' }) as RequestInit

  it('la même pesée renvoyée pendant l’envoi garde sa clé : le serveur n’en crée qu’une', async () => {
    const { cles, terminer, envoyer } = banc()
    const lente = envoyer('/api/recoltes', pesee(2.5))
    const reprise = envoyer('/api/recoltes', pesee(2.5))
    await vi.waitFor(() => expect(cles).toHaveLength(2))
    expect(cles[1]).toBe(cles[0])
    terminer(cree())
    expect((await lente).status).toBe(201)
    expect((await reprise).status).toBe(201)
  })

  it('une autre pesée pendant cet envoi reste une autre saisie', async () => {
    const { cles, terminer, envoyer } = banc()
    const lente = envoyer('/api/recoltes', pesee(2.5))
    const autre = envoyer('/api/recoltes', pesee(4))
    await vi.waitFor(() => expect(cles).toHaveLength(2))
    expect(cles[1]).not.toBe(cles[0])
    terminer(cree())
    await Promise.all([lente, autre])
  })
})

/**
 * Fiche du 2026-12-31 (irrigation) : 50 L notés, réponse perdue, page rechargée,
 * mêmes 50 L ressaisis. Sans clé retrouvée, le registre comptait 100 L.
 */
describe('clé d’un arrosage resté sans réponse', () => {
  const arrosage = (litres: number, portee?: string, cultureIds = [8]) => ({
    method: 'POST', body: JSON.stringify({ cultureIds, marquerArrosage: true, litres, notes: 'Sous abri' }), ...(portee ? { porteeArrosage: portee } : {}),
  }) as RequestInit
  const note = () => Response.json({ success: true, interventionId: 41, version: 0 })
  const perdue = async (): Promise<Response> => { throw new TypeError('Failed to fetch') }
  /** Une page : son réseau, et les clés qu'elle a envoyées. */
  const page = (cles: string[], inits: RequestInit[] = []) => {
    let repondre = note as () => Promise<Response> | Response
    const envoyer = avecCleDeCreation(vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      cles.push(new Headers(init?.headers).get(ENTETE_CLE_CREATION)!)
      inits.push(init!)
      return repondre()
    }) as typeof fetch)
    return { envoyer, reseau: (suite: typeof repondre) => { repondre = suite } }
  }
  beforeEach(() => window.localStorage.clear())

  it('la page rechargée reprend la clé du premier envoi, et ne la laisse pas partir sur le réseau', async () => {
    const cles: string[] = [], inits: RequestInit[] = []
    // Premier envoi : le serveur enregistre, la réponse se perd.
    const avant = page(cles, inits)
    avant.reseau(perdue)
    await expect(avant.envoyer('/api/cultures/irriguer', arrosage(50, 'portee-planche-c2'))).rejects.toThrow()
    // Rechargement : une nouvelle page, le même navigateur.
    const apres = page(cles, inits)
    expect((await apres.envoyer('/api/cultures/irriguer', arrosage(50, 'portee-planche-c2'))).status).toBe(200)
    expect(cles).toHaveLength(2)
    expect(cles[1]).toBe(cles[0])
    expect(inits[0]).not.toHaveProperty('porteeArrosage')
    // Réponse reçue : l'arrosage suivant est une autre saisie.
    await apres.envoyer('/api/cultures/irriguer', arrosage(50, 'portee-planche-c2'))
    expect(cles[2]).not.toBe(cles[0])
    expect(window.localStorage.length).toBe(0)
  })

  // Contre-relecture : rangé par portée, l'envoi d'Irriguer n'était plus repris depuis Tâches, ni depuis
  // l'autre culture de la même planche. Les mêmes 50 L partaient avec une clé neuve : 100 L.
  it('sans recharger, l’essai refait depuis un autre écran ou une autre ligne reprend la clé', async () => {
    const cles: string[] = []
    const ecran = page(cles)
    ecran.reseau(perdue)
    await expect(ecran.envoyer('/api/cultures/irriguer', arrosage(50, 'portee-planche-c2', [7]))).rejects.toThrow()
    ecran.reseau(note)
    // Tâches : sans portée, toute la planche.
    await ecran.envoyer('/api/cultures/irriguer', arrosage(50, undefined, [7, 8]))
    expect(cles[1]).toBe(cles[0])
    // La réponse reçue libère aussi la clé gardée dans le navigateur par le premier écran.
    expect(window.localStorage.length).toBe(0)
  })

  it('après rechargement, la ligne d’une autre culture de la même planche reprend la clé ; une autre planche non', async () => {
    const cles: string[] = []
    const avant = page(cles)
    avant.reseau(perdue)
    await expect(avant.envoyer('/api/cultures/irriguer', arrosage(50, 'portee-planche-c2', [7]))).rejects.toThrow()
    const apres = page(cles)
    await apres.envoyer('/api/cultures/irriguer', arrosage(30, 'portee-planche-b1', [3]))
    expect(cles[1]).not.toBe(cles[0])
    await apres.envoyer('/api/cultures/irriguer', arrosage(50, 'portee-planche-c2', [8]))
    expect(cles[2]).toBe(cles[0])
  })

  // Seconde contre-relecture : deux planches sous la même adresse se confondaient.
  it('deux planches : rechargée, la planche A reprend sa propre clé même si l’envoi de B n’est pas parti', async () => {
    const cles: string[] = []
    const avant = page(cles)
    avant.reseau(perdue)
    await expect(avant.envoyer('/api/cultures/irriguer', arrosage(50, 'portee-planche-a', [7]))).rejects.toThrow()
    const apres = page(cles)
    apres.reseau(perdue)
    await expect(apres.envoyer('/api/cultures/irriguer', arrosage(30, 'portee-planche-b', [3]))).rejects.toThrow()
    apres.reseau(note)
    await apres.envoyer('/api/cultures/irriguer', arrosage(50, 'portee-planche-a', [7]))
    expect(cles[2]).toBe(cles[0])
    expect(cles[1]).not.toBe(cles[0])
  })

  it('deux planches, sans recharger : l’arrosage de B ne reprend pas la clé de A', async () => {
    const cles: string[] = []
    const ecran = page(cles)
    ecran.reseau(perdue)
    await expect(ecran.envoyer('/api/cultures/irriguer', arrosage(50, 'portee-planche-a', [7]))).rejects.toThrow()
    ecran.reseau(note)
    await ecran.envoyer('/api/cultures/irriguer', arrosage(30, 'portee-planche-b', [3]))
    expect(cles[1]).not.toBe(cles[0])
    // L'envoi de A reste à reprendre, sous sa clé.
    await ecran.envoyer('/api/cultures/irriguer', arrosage(50, 'portee-planche-a', [7]))
    expect(cles[2]).toBe(cles[0])
  })

  // Contre-relecture du 2026-12-31 : la planche A, rechargée, prenait la clé d'un envoi laissé sans portée pour B.
  it('deux planches : un envoi sans portée d’un autre contenu ne prête pas sa clé à la planche A', async () => {
    const cles: string[] = []
    const irriguer = page(cles)
    irriguer.reseau(perdue)
    await expect(irriguer.envoyer('/api/cultures/irriguer', arrosage(50, 'planche-a', [8]))).rejects.toThrow()
    // Page rechargée ; depuis le plan (sans portée), la planche B part et se perd aussi.
    const apres = page(cles)
    apres.reseau(perdue)
    await expect(apres.envoyer('/api/cultures/irriguer', arrosage(20, undefined, [9]))).rejects.toThrow()
    apres.reseau(note)
    await apres.envoyer('/api/cultures/irriguer', arrosage(50, 'planche-a', [8]))
    expect(cles[2]).toBe(cles[0])
    expect(cles[1]).not.toBe(cles[0])
  })

  // Contre-revue du 2027-01-01 : la planche fait le même arrosage, pas le contenu de l'envoi.
  it('noté depuis le plan pour la planche entière, puis depuis Irriguer pour une de ses cultures : même clé', async () => {
    const cles: string[] = []
    const ecran = page(cles)
    ecran.reseau(perdue)
    await expect(ecran.envoyer('/api/cultures/irriguer', arrosage(50, undefined, [7, 8]))).rejects.toThrow()
    ecran.reseau(note)
    await ecran.envoyer('/api/cultures/irriguer', arrosage(50, 'portee-planche-a', [7]))
    expect(cles[1]).toBe(cles[0])
  })

  it('corrigé de 50 à 60 L sur un autre écran avant de réessayer : toujours la même clé', async () => {
    const cles: string[] = []
    const ecran = page(cles)
    ecran.reseau(perdue)
    await expect(ecran.envoyer('/api/cultures/irriguer', arrosage(50, undefined, [7, 8]))).rejects.toThrow()
    ecran.reseau(note)
    await ecran.envoyer('/api/cultures/irriguer', arrosage(60, 'portee-planche-a', [7, 8]))
    expect(cles[1]).toBe(cles[0])
  })

  it('deux planches depuis le plan, sans portée : B part avec sa propre clé, et A ressaisie reprend la sienne', async () => {
    const cles: string[] = []
    const plan = page(cles)
    plan.reseau(perdue)
    await expect(plan.envoyer('/api/cultures/irriguer', arrosage(50, undefined, [7, 8]))).rejects.toThrow()
    plan.reseau(note)
    await plan.envoyer('/api/cultures/irriguer', arrosage(20, undefined, [9]))
    expect(cles[1]).not.toBe(cles[0])
    await plan.envoyer('/api/cultures/irriguer', arrosage(50, undefined, [7, 8]))
    expect(cles[2]).toBe(cles[0])
  })

  it('une réponse sans l’intervention créée ne vaut pas confirmation', async () => {
    const ecran = page([])
    ecran.reseau(() => Response.json({ success: true }))
    await expect(ecran.envoyer('/api/cultures/irriguer', arrosage(50, 'portee-planche-c2'))).rejects.toThrow(/arrosage incomplète/)
  })

  it('sans portée (conseiller, plan), rien ne reste dans le navigateur', async () => {
    await page([]).envoyer('/api/cultures/irriguer', arrosage(50))
    expect(window.localStorage.length).toBe(0)
  })
})

/**
 * Fiche du 2026-12-31 (stocks) : une perte de 2,5 kg enregistrée, sa réponse perdue, le navigateur
 * rechargé, la même perte ressaisie : sans clé retrouvée, le stock était débité deux fois.
 */
describe('clé d’une sortie de stock restée sans réponse, sous la portée reçue avec la lecture', () => {
  const sortie = (quantite: number) => ({ method: 'POST', body: JSON.stringify({ especeId: 'carotte', quantite, unite: 'kg', destinationId: 'Pertes' }) }) as RequestInit
  const enregistree = () => Response.json({ id: 9, lots: [] }, { status: 201 })
  const page = (cles: string[]) => {
    let repondre: () => Promise<Response> | Response = enregistree
    const envoyer = avecCleDeCreation(vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== 'POST') return new Response(null, { status: 503 })
      cles.push(new Headers(init?.headers).get(ENTETE_CLE_CREATION)!)
      return repondre()
    }) as typeof fetch)
    return { envoyer, reseau: (suite: typeof repondre) => { repondre = suite } }
  }
  beforeEach(() => { window.localStorage.clear(); garderSousPortee('/api/consommations', 'portee-sortie-fictive') })
  afterEach(() => garderSousPortee('/api/consommations', null))

  it('la page rechargée reprend la clé ; la réponse reçue, la sortie suivante est une autre saisie', async () => {
    const cles: string[] = []
    const avant = page(cles)
    avant.reseau(async () => { throw new TypeError('Failed to fetch') })
    await expect(avant.envoyer('/api/consommations', sortie(2.5))).rejects.toThrow()
    const apres = page(cles)
    expect((await apres.envoyer('/api/consommations', sortie(2.5))).status).toBe(201)
    expect(cles[1]).toBe(cles[0])
    await apres.envoyer('/api/consommations', sortie(2.5))
    expect(cles[2]).not.toBe(cles[0])
    expect(window.localStorage.length).toBe(0)
  })

  it('sans portée connue (lecture en échec), la reprise ne vaut que dans la page ouverte', async () => {
    garderSousPortee('/api/consommations', null)
    const cles: string[] = []
    const avant = page(cles)
    avant.reseau(async () => { throw new TypeError('Failed to fetch') })
    await expect(avant.envoyer('/api/consommations', sortie(2.5))).rejects.toThrow()
    expect(window.localStorage.length).toBe(0)
    avant.reseau(enregistree)
    await avant.envoyer('/api/consommations', sortie(2.5))
    expect(cles[1]).toBe(cles[0])
  })

  it('une réponse sans la sortie créée ne vaut pas confirmation', async () => {
    const ecran = page([])
    ecran.reseau(() => Response.json({ ok: true }, { status: 201 }))
    await expect(ecran.envoyer('/api/consommations', sortie(2.5))).rejects.toThrow(/Confirmation de l’enregistrement incomplète/)
  })
})

// Fiches du 2026-12-31 (élevage) : une casse de trois œufs et une vente de six, réponse perdue puis page
// rechargée, étaient comptées deux fois. Ces routes rendent leur fiche sous `data`.
describe('élevage : sortie d’œufs et vente gardées sous la portée reçue avec la lecture', () => {
  const cas = [
    { adresse: '/api/elevage/stock-oeufs', corps: { productionId: 4, type: 'casse', quantite: 3, date: '2026-12-31', notes: null }, cree: { data: { id: 'cmmouvementfictif0001', quantite: 3 } }, autre: { data: { id: 12 } } },
    { adresse: '/api/elevage/ventes', corps: { date: '2026-12-23', type: 'oeufs', quantite: 6, unite: 'unite', prixUnitaire: 0.35 }, cree: { data: { id: 31, prixTotal: 2.1 } }, autre: { data: { id: 'texte' } } },
    { adresse: '/api/elevage/stock-ruche', corps: { date: '2026-12-31', produit: 'miel', quantite: 0.125, unite: 'kg', type: 'destruction', productionId: 2, notes: 'Pot fêlé' }, cree: { success: true, operationId: 'operation-fictive-0001' }, autre: { success: true } },
  ]
  const page = (cles: string[]) => {
    let repondre: () => Promise<Response> | Response = () => Response.json({})
    const envoyer = avecCleDeCreation(vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      cles.push(new Headers(init?.headers).get(ENTETE_CLE_CREATION)!)
      return repondre()
    }) as typeof fetch)
    return { envoyer, reseau: (suite: typeof repondre) => { repondre = suite } }
  }
  beforeEach(() => { window.localStorage.clear() })
  afterEach(() => { for (const c of cas) garderSousPortee(c.adresse, null) })

  it.each(cas)('$adresse : la page rechargée reprend la clé, et la réponse reçue la libère', async ({ adresse, corps, cree }) => {
    garderSousPortee(adresse, 'portee-elevage-fictive')
    const envoi = { method: 'POST', body: JSON.stringify(corps) } as RequestInit
    const cles: string[] = []
    const avant = page(cles)
    avant.reseau(async () => { throw new TypeError('Failed to fetch') })
    await expect(avant.envoyer(adresse, envoi)).rejects.toThrow()
    const apres = page(cles)
    apres.reseau(() => Response.json(cree, { status: 201 }))
    expect((await apres.envoyer(adresse, envoi)).status).toBe(201)
    expect(cles[1]).toBe(cles[0])
    await apres.envoyer(adresse, envoi)
    expect(cles[2]).not.toBe(cles[0])
    expect(window.localStorage.length).toBe(0)
  })

  it.each(cas)('$adresse : une réponse sans la fiche créée ne vaut pas confirmation', async ({ adresse, corps, autre }) => {
    garderSousPortee(adresse, 'portee-elevage-fictive')
    const ecran = page([])
    ecran.reseau(() => Response.json(autre, { status: 201 }))
    await expect(ecran.envoyer(adresse, { method: 'POST', body: JSON.stringify(corps) })).rejects.toThrow(/Confirmation de l’enregistrement incomplète/)
  })
})

// Fiche du 2026-12-31 : une remise de 1,10 €, réponse perdue puis ressaisie après rechargement, émettait deux
// avoirs. L'avoir part à l'adresse des factures : sa clé se garde sous une portée donnée à l'envoi, par facture.
describe('portée donnée à l’envoi (avoir d’une facture)', () => {
  const ADRESSE = '/api/comptabilite/factures'
  const avoir = (factureOrigineId: number, portee?: string) => ({ method: 'POST', body: JSON.stringify({ type: 'avoir', factureOrigineId, totalTTC: 1.1 }), ...(portee ? { porteeEnvoi: portee } : {}) }) as RequestInit
  const page = (cles: string[]) => {
    let repondre: () => Promise<Response> | Response = () => Response.json({ data: { id: 31, numero: 'AV-FICTIF-1' } }, { status: 201 })
    const reseau = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== 'POST') return new Response(null, { status: 503 })
      cles.push(new Headers(init.headers).get(ENTETE_CLE_CREATION)!)
      return repondre()
    })
    return { envoyer: avecCleDeCreation(reseau as typeof fetch), reseau, suite: (s: typeof repondre) => { repondre = s } }
  }
  beforeEach(() => window.localStorage.clear())

  it('la page rechargée reprend la clé de l’avoir de cette facture, pas celle d’une autre, et l’option ne part pas au réseau', async () => {
    const cles: string[] = []
    const avant = page(cles)
    avant.suite(async () => { throw new TypeError('Failed to fetch') })
    await expect(avant.envoyer(ADRESSE, avoir(7, 'base-fictive:7'))).rejects.toThrow()
    expect('porteeEnvoi' in (avant.reseau.mock.calls[0][1] as object)).toBe(false)
    const apres = page(cles)
    // Un avoir sur une autre facture tire sa propre clé.
    expect((await apres.envoyer(ADRESSE, avoir(8, 'base-fictive:8'))).status).toBe(201)
    expect(cles[1]).not.toBe(cles[0])
    // Le même avoir, sur la même facture, reprend la sienne ; la réponse reçue la libère.
    expect((await apres.envoyer(ADRESSE, avoir(7, 'base-fictive:7'))).status).toBe(201)
    expect(cles[2]).toBe(cles[0])
    expect(window.localStorage.length).toBe(0)
  })

  // Contre-relecture du 2027-01-01 : la facture créée ensuite partait avec la clé de l'avoir, était refusée à
  // tort, et ce refus effaçait la clé gardée : l'avoir ressaisi après rechargement était émis deux fois.
  it('une facture créée pendant que l’avoir attend sa réponse tire sa propre clé et laisse celle de l’avoir gardée', async () => {
    const cles: string[] = []
    const avant = page(cles)
    avant.suite(async () => { throw new TypeError('Failed to fetch') })
    await expect(avant.envoyer(ADRESSE, avoir(7, 'base-fictive:7'))).rejects.toThrow()
    avant.suite(() => Response.json({ data: { id: 40, numero: 'F-FICTIVE-1' } }, { status: 201 }))
    expect((await avant.envoyer(ADRESSE, { method: 'POST', body: JSON.stringify({ type: 'facture', totalTTC: 12 }) })).status).toBe(201)
    expect(cles[1]).not.toBe(cles[0])
    expect(window.localStorage.length).toBe(1)
    // Après rechargement, l'avoir retrouve sa clé.
    const apres = page(cles)
    expect((await apres.envoyer(ADRESSE, avoir(7, 'base-fictive:7'))).status).toBe(201)
    expect(cles[2]).toBe(cles[0])
  })

  it('sans la pièce créée dans la réponse, rien ne vaut confirmation ; sans portée, une facture se crée comme avant', async () => {
    const ecran = page([])
    ecran.suite(() => Response.json({ success: true }, { status: 201 }))
    await expect(ecran.envoyer(ADRESSE, avoir(7, 'base-fictive:7'))).rejects.toThrow(/Confirmation de l’enregistrement incomplète/)
    expect((await ecran.envoyer(ADRESSE, { method: 'POST', body: JSON.stringify({ type: 'facture' }) })).status).toBe(201)
  })
})

// Fiche du 2026-12-31 (semis compté deux fois) : une culture se crée depuis trois écrans qui ne lisent pas
// les mêmes listes. La portée part en en-tête des lectures, et l'envoi la relève sans rien recopier.
describe('portée reçue en en-tête d’une lecture', () => {
  const PORTEE = 'a'.repeat(64)
  const semis = { method: 'POST', body: JSON.stringify({ especeId: 'radis', plancheId: 'p1', nbRangs: 2 }) } as RequestInit
  const page = (cles: string[], entete: string | null) => {
    let repondre: () => Promise<Response> | Response = () => Response.json({ id: 31 }, { status: 201 })
    const envoyer = avecCleDeCreation(vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== 'POST') return Response.json({ data: [] }, entete === null ? {} : { headers: { 'x-portees-creation': entete } })
      cles.push(new Headers(init.headers).get(ENTETE_CLE_CREATION)!)
      return repondre()
    }) as typeof fetch)
    return { envoyer, reseau: (suite: typeof repondre) => { repondre = suite } }
  }
  beforeEach(() => { window.localStorage.clear(); garderSousPortee('/api/cultures', null) })
  afterEach(() => garderSousPortee('/api/cultures', null))

  it('la lecture des planches suffit : réponse perdue, page rechargée, le même semis reprend sa clé', async () => {
    const cles: string[] = []
    const avant = page(cles, `/api/cultures=${PORTEE}`)
    await avant.envoyer('/api/planches?pageSize=500')
    avant.reseau(async () => { throw new TypeError('Failed to fetch') })
    await expect(avant.envoyer('/api/cultures', semis)).rejects.toThrow()
    expect(window.localStorage.length).toBe(1)
    const apres = page(cles, `/api/cultures=${PORTEE}`)
    await apres.envoyer('/api/especes?pageSize=500')
    expect((await apres.envoyer('/api/cultures', semis)).status).toBe(201)
    expect(cles[1]).toBe(cles[0])
    expect(window.localStorage.length).toBe(0)
  })

  it('un en-tête absent ou mal formé ne pose rien : la reprise ne vaut alors que dans la page ouverte', async () => {
    for (const entete of [null, 'sans forme', '/api/cultures=trop-court', `https://ailleurs.example/api/cultures=${PORTEE}`]) {
      window.localStorage.clear()
      const ecran = page([], entete)
      await ecran.envoyer('/api/planches?pageSize=500')
      ecran.reseau(async () => { throw new TypeError('Failed to fetch') })
      await expect(ecran.envoyer('/api/cultures', semis)).rejects.toThrow()
      expect(window.localStorage.length, String(entete)).toBe(0)
    }
  })
})

/**
 * Recette du 2027-01-01 (QA-69, QA-72, QA-91) : le formulaire se valide avant que la liste, qui donnait la
 * portée, ne soit arrivée. La clé restait en mémoire seule, et la saisie refaite après rechargement doublait.
 */
describe('saisie validée avant l’arrivée de la liste', () => {
  const PORTEE = 'c'.repeat(64)
  const PORTEES = '/api/portees-creation'
  const achat = (montant = 23.47) => ({ method: 'POST', body: JSON.stringify({ description: 'Carburant', montant }) }) as RequestInit
  /** Une page neuve : rien en mémoire, seul le navigateur garde quelque chose. */
  const page = (cles: string[], lecture: (signal?: AbortSignal | null) => Promise<Response> | Response) => {
    for (const adresse of Object.keys(GESTES_PAR_ADRESSE)) garderSousPortee(adresse, null)
    let repondre: () => Promise<Response> | Response = () => Response.json({ id: 7 }, { status: 201 })
    const lectures: string[] = []
    const envoyer = avecCleDeCreation(vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== 'POST') { lectures.push(String(url)); return lecture(init?.signal) }
      cles.push(new Headers(init.headers).get(ENTETE_CLE_CREATION)!)
      return repondre()
    }) as typeof fetch)
    return { envoyer, lectures, reseau: (suite: typeof repondre) => { repondre = suite } }
  }
  const coupure = async () => { throw new TypeError('Failed to fetch') }
  const servies = () => Response.json({ ok: true }, { headers: { 'x-portees-creation': Object.keys(GESTES_PAR_ADRESSE).map((a) => `${a}=${PORTEE}`).join(';') } })
  beforeEach(() => window.localStorage.clear())
  afterEach(() => { vi.useRealTimers(); for (const adresse of Object.keys(GESTES_PAR_ADRESSE)) garderSousPortee(adresse, null) })

  it('envoi annulé depuis au bureau : le refus libère la clé, l’appui suivant enregistre avec une neuve', async () => {
    const cles: string[] = []
    const avant = page(cles, servies)
    avant.reseau(coupure)
    await expect(avant.envoyer('/api/comptabilite/depenses-manuelles', achat())).rejects.toThrow()
    const apres = page(cles, servies)
    apres.reseau(() => Response.json({ error: 'Annulé depuis', code: 'ENVOI_ANNULE' }, { status: 409 }))
    expect((await apres.envoyer('/api/comptabilite/depenses-manuelles', achat())).status).toBe(409)
    expect([cles[1] === cles[0], window.localStorage.length]).toEqual([true, 0])
    apres.reseau(() => Response.json({ id: 8 }, { status: 201 }))
    expect((await apres.envoyer('/api/comptabilite/depenses-manuelles', achat())).status).toBe(201)
    expect(cles[2]).not.toBe(cles[0])
  })

  it.each(Object.keys(GESTES_PAR_ADRESSE))('%s : l’envoi demande sa portée, et la page rechargée reprend la clé', async (adresse) => {
    const cles: string[] = []
    const avant = page(cles, servies)
    avant.reseau(coupure)
    await expect(avant.envoyer(adresse, achat())).rejects.toThrow()
    expect(avant.lectures).toEqual([PORTEES])
    expect(window.localStorage.length).toBe(1)
    const apres = page(cles, servies)
    apres.reseau(coupure)
    await expect(apres.envoyer(adresse, achat())).rejects.toThrow()
    expect(cles[1]).toBe(cles[0])
  })

  it('deux validations coup sur coup : une seule lecture, une seule clé', async () => {
    const cles: string[] = []
    const ecran = page(cles, servies)
    await Promise.all([ecran.envoyer('/api/comptabilite/depenses-manuelles', achat()), ecran.envoyer('/api/comptabilite/depenses-manuelles', achat())])
    expect(ecran.lectures).toEqual([PORTEES])
    expect(new Set(cles).size).toBe(1)
  })

  it('une lecture refusée, coupée ou muette n’empêche pas d’enregistrer', async () => {
    for (const lecture of [() => new Response(null, { status: 401 }), coupure]) {
      const ecran = page([], lecture)
      expect((await ecran.envoyer('/api/comptabilite/depenses-manuelles', achat())).status).toBe(201)
    }
    vi.useFakeTimers()
    const cles: string[] = []
    const ecran = page(cles, (signal) => new Promise((_ok, non) => signal!.addEventListener('abort', () => non(signal!.reason))))
    const envoi = ecran.envoyer('/api/comptabilite/depenses-manuelles', achat())
    await vi.advanceTimersByTimeAsync(4_900)
    expect(cles).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(200)
    expect((await envoi).status).toBe(201)
    expect(window.localStorage.length).toBe(0)
  })

  it('portée déjà reçue avec la liste, ou adresse sans portée : aucune lecture de plus', async () => {
    const ecran = page([], servies)
    garderSousPortee('/api/interventions', PORTEE)
    await ecran.envoyer('/api/interventions', achat())
    await ecran.envoyer('/api/comptabilite/fournisseurs', achat())
    expect(ecran.lectures).toEqual([])
  })
})

/**
 * Contre-relecture du 2026-12-31 (banque) : une même adresse sert plusieurs actions. « Ajouter » resté
 * sans réponse, l'import suivant partait avec sa clé, sa réponse la libérait, et « Ajouter » repressé
 * créait un second compte sans question.
 */
describe('adresse à plusieurs actions : la clé d’une action ne sert pas à une autre', () => {
  const corps = (o: object) => ({ method: 'POST', body: JSON.stringify(o) }) as RequestInit
  it('« Ajouter » sans réponse garde sa clé malgré un import fait entre-temps', async () => {
    const cles: string[] = []
    let repondre: () => Promise<Response> | Response = async () => { throw new TypeError('Failed to fetch') }
    const envoyer = avecCleDeCreation(vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      cles.push(new Headers(init?.headers).get(ENTETE_CLE_CREATION)!)
      return repondre()
    }) as typeof fetch)
    await expect(envoyer('/api/comptabilite/banque', corps({ action: 'compte', nom: 'Compte fictif', devise: 'EUR' }))).rejects.toThrow()
    repondre = () => Response.json({ data: { importees: 2 } })
    await envoyer('/api/comptabilite/banque', corps({ action: 'import', compteId: 'c1', texte: 'Date;Libellé;Montant' }))
    expect(cles[1]).not.toBe(cles[0])
    // Un envoi de fichier (sans action lisible) ne la prend pas non plus.
    await envoyer('/api/comptabilite/banque', { method: 'POST', body: new FormData() })
    expect(cles[2]).not.toBe(cles[0])
    await envoyer('/api/comptabilite/banque', corps({ action: 'compte', nom: 'Compte fictif', devise: 'EUR' }))
    expect(cles[3]).toBe(cles[0])
  })

  it('sans action dans le corps, la saisie corrigée reprend toujours la clé restée sans réponse', async () => {
    const cles: string[] = []
    let repondre: () => Promise<Response> | Response = async () => { throw new TypeError('Failed to fetch') }
    const envoyer = avecCleDeCreation(vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      cles.push(new Headers(init?.headers).get(ENTETE_CLE_CREATION)!)
      return repondre()
    }) as typeof fetch)
    await expect(envoyer('/api/clients', corps({ nom: 'Client fictif' }))).rejects.toThrow()
    repondre = () => Response.json({ id: 1 }, { status: 201 })
    await envoyer('/api/clients', corps({ nom: 'Client fictif corrigé' }))
    expect(cles[1]).toBe(cles[0])
  })
})

