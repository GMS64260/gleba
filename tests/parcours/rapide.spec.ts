import { test, ouvrir, radisPrets } from './ferme'
import { saisie, repriseApresRechargement } from './pesee'
import { stock, vendreEtAnnuler } from './vente'

test('du téléphone au bureau, une récolte après coupure, vente partielle, FEC et annulation', async ({ db, ferme, ecran }) => {
  const cultureId = await radisPrets(db, ferme)
  const mobile = await ecran('telephone')
  await ouvrir(mobile, ferme, saisie)
  const id = await repriseApresRechargement(mobile, db, ferme, cultureId)
  await mobile.close()
  const bureau = await ecran('ordinateur')
  await ouvrir(bureau, ferme, stock)
  await vendreEtAnnuler(bureau, db, ferme, id)
})
