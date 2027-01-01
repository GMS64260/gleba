import type { Page } from '@playwright/test'
import { appuyer, bouton, expect, iso, preuve, requete, type Ferme } from './ferme'

export async function parcelle(page: Page) {
  await appuyer(bouton(page, 'Ajouter'))
  await page.getByLabel('Nom de la parcelle').fill('Champ des radis')
  await appuyer(page.getByRole('checkbox', { name: 'Maraîchage' }))
  const carte = page.locator('.leaflet-container')
  await expect(carte).toBeVisible()
  await carte.evaluate(c => c.scrollIntoView({ block: 'center' }))
  // Le fond externe est coupé sur le banc. Leaflet calcule les coordonnées
  // des sommets cliqués et le serveur recalcule la surface du polygone.
  const zoom = carte.locator('.leaflet-control-zoom-in')
  await expect.poll(async () => {
    if (await zoom.getAttribute('aria-disabled') === 'true') return true
    if (!await carte.locator('.leaflet-zoom-anim').count()) await zoom.click({ modifiers: ['Shift'] })
    return false
  }, { intervals: [350], timeout: 8000 }).toBe(true)
  await appuyer(bouton(page, 'Dessiner le contour'))
  await expect(carte.locator('.leaflet-draw-tooltip')).toHaveCount(1)
  const sommets = carte.locator('.leaflet-editing-icon')
  const cadre = (await carte.boundingBox())!
  for (const [i, [x, y]] of [[95, 78], [214, 78], [214, 168], [95, 168]].entries()) {
    // Leaflet.Draw ignore les clics consécutifs de moins de 50 ms pour
    // filtrer les doubles événements tactiles. Reproduire le trajet du pointeur.
    await page.mouse.move(cadre.x + x, cadre.y + y, { steps: 8 })
    await carte.click({ position: { x, y } })
    await expect(sommets).toHaveCount(i + 1)
  }
  await page.mouse.move(cadre.x + 95, cadre.y + 78, { steps: 8 })
  await carte.click({ position: { x: 95, y: 78 } })
  await expect(bouton(page, 'Redessiner')).toBeVisible()
  await preuve(page, 'parcelle')
  const reponse = await requete(page, 'POST', '/api/parcelles', 201, () => appuyer(bouton(page, 'Créer')))
  const champ = await reponse.json()
  expect(champ.couches).toEqual(['MARAICHAGE'])
  // 119 × 90 pixels au zoom 19 à la latitude de la carte par défaut.
  expect(champ.surface).toBeCloseTo(0.045, 2)
  await expect(page.getByText('Champ des radis', { exact: true }).first()).toBeVisible()
  return champ.id as string
}

export async function planche(page: Page, parcelleGeoId: string) {
  await page.goto('/maraichage/planches/new', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText(/Champ des radis/).first()).toBeVisible()
  await page.getByLabel(/Nom de la planche/).fill('Radis 1')
  await page.getByLabel('Largeur (m)').fill('1')
  await page.getByLabel('Longueur (m)').fill('10')
  await preuve(page, 'planche')
  const reponse = await requete(page, 'POST', '/api/planches', 201, () => appuyer(bouton(page, 'Enregistrer')))
  const p = await reponse.json()
  expect(p).toMatchObject({ nom: 'Radis 1', parcelleGeoId, largeur: 1, longueur: 10, surface: 10 })
  return p.id as string
}

export async function semis(page: Page, ferme: Ferme, plancheId: string) {
  await page.goto('/maraichage/cultures/new', { waitUntil: 'domcontentloaded' })
  // Le serveur rend déjà le bouton. Attendre la liste chargée côté client
  // (planches et espèces ensemble) pour ne pas cliquer avant l'hydratation.
  await expect(page.locator(`select[name=plancheId] option[value="${plancheId}"]`)).toBeAttached()
  await appuyer(page.getByRole('combobox', { name: /Rechercher une espèce/ }))
  const recherche = page.getByPlaceholder('Rechercher une espèce…')
  await recherche.fill('Radis')
  await expect(page.getByRole('option', { name: 'Radis', exact: true })).toHaveAttribute('aria-selected', 'true')
  await recherche.press('ArrowDown')
  await expect(page.getByRole('option', { name: 'Radis Perso', exact: true })).toHaveAttribute('aria-selected', 'true')
  const [detail, itineraires] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === '/api/especes/' + ferme.especeId),
    page.waitForResponse(r => new URL(r.url()).pathname === '/api/itps' && new URL(r.url()).searchParams.get('especeId') === ferme.especeId),
    recherche.press('Enter'),
  ])
  await Promise.all([detail.finished(), itineraires.finished()])
  expect(detail.status()).toBe(200)
  expect(itineraires.status()).toBe(200)
  await expect(page.getByRole('combobox', { name: 'Espèce Radis Perso' })).toBeVisible()
  await page.locator('select[name=plancheId]').selectOption(plancheId)
  await page.getByLabel('Date semis').fill(iso(ferme.jour, -45))
  await expect(page.getByRole('checkbox', { name: /Semis déjà réalisé/ })).toBeChecked()
  await page.getByLabel('Début de récolte').fill(ferme.jour)
  await page.getByLabel('Longueur (m)').fill('10')
  await page.getByLabel('Nb rangs').fill('2')
  await page.getByLabel('Espacement (cm)').fill('20')
  await preuve(page, 'semis')
  const reponse = await requete(page, 'POST', '/api/cultures', 201, () => appuyer(bouton(page, 'Enregistrer')))
  const culture = await reponse.json()
  expect(culture).toMatchObject({
    especeId: ferme.especeId, plancheId, semisFait: true, longueur: 10, nbRangs: 2,
    quantite: 100, aIrriguer: true,
  })
  expect(culture.dateSemis.slice(0, 10)).toBe(iso(ferme.jour, -45))
  return culture.id as number
}

export async function arroser(page: Page, cultureId: number) {
  await expect(page.getByText('Il a plu 14 mm ces 2 derniers jours', { exact: true })).toBeVisible()
  const noter = bouton(page, /Noter l.arrosage de .*Radis/i)
  await noter.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await preuve(page, 'conseil')
  await expect(page.getByText('Tout OK', { exact: true })).toBeVisible()
  await expect(bouton(page, 'Tout arroser')).toHaveCount(0)
  await appuyer(noter)
  await page.locator('#arrosage-litres').fill('12,5')
  await page.locator('#arrosage-notes').fill('Eau de la cuve')
  await preuve(page, 'arrosage')
  const reponse = await requete(page, 'POST', '/api/cultures/irriguer', 200, () => appuyer(bouton(page, 'Enregistrer')))
  const arrosage = await reponse.json()
  expect(arrosage.cultureIds).toEqual([cultureId])
  await expect(page.getByText('Arrosage noté', { exact: true }).first()).toBeVisible()
  return arrosage.interventionId as number
}

export async function traiter(page: Page, ferme: Ferme, cultureId: number) {
  await page.goto('/interventions', { waitUntil: 'domcontentloaded' })
  await appuyer(bouton(page, 'Nouvelle intervention'))
  const dialogue = page.getByRole('dialog')
  await dialogue.locator('[name=type]').selectOption('traitement_phyto')
  await dialogue.locator('[name=date]').fill(iso(ferme.jour, -3))
  await dialogue.locator('[name=cultureId]').selectOption(String(cultureId))
  await dialogue.locator('[name=dureeMinutes]').fill('15')
  await dialogue.locator('[name=produitPhyto]').fill('Produit fictif')
  await dialogue.getByLabel('DAR (jours)').fill('3')
  await preuve(page, 'traitement')
  const reponse = await requete(page, 'POST', '/api/interventions', 201, () => appuyer(bouton(page, 'Créer')))
  expect(await reponse.json()).toMatchObject({
    type: 'traitement_phyto', produitPhyto: 'Produit fictif', dar: 3, fait: true, cultureId,
  })
}
