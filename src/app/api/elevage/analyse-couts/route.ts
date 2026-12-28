import { arrondiEuros } from '@/lib/comptabilite/arrondi'
import { NextRequest, NextResponse } from 'next/server'
import { chargerMontantsFigesConsommations, coutConsommation } from '@/lib/elevage/cout-consommation'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { reconstituerEffectifsLots } from '@/lib/elevage/effectif'
import { libelleAtelierVentes } from '@/lib/elevage/types-vente'
import { finJourLivraison } from '@/lib/commercial/dates-stock'
import { deviseCouranteExploitation } from '@/lib/comptabilite/devise-reglement'
import { monnaieVente, SELECT_CONTEXTE_FISCAL_VENTE } from '@/lib/comptabilite/devise-vente'
import { avecDeviseVersee } from '@/lib/comptabilite/devise-ecritures'
import { chargerPartsVentesEnLigne, SELECT_VENTE_EN_LIGNE } from '@/lib/comptabilite/ventes-en-ligne'

const round = (value: number) => Math.round(value * 100) / 100

type Atelier = {
  code: string
  libelle: string
  effectif: number
  couts: { achat: number; soins: number; alimentation: number; total: number }
  revenus: { ventes: number; abattages: number; paiesLait: number; total: number }
  production: { oeufs: number; litresLivres: number; kgCarcasse: number; kgMiel: number }
  marge: number
  // Coûts unitaires par atelier, `null` quand la production correspondante
  // est nulle (un coût divisé par zéro n'est pas un indicateur).
  metriques: {
    coutParOeuf: number | null
    coutParKgCarcasse: number | null
    coutParLitre: number | null
    coutParKgMiel: number | null
  }
}

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  try {
    const { searchParams } = new URL(request.url)
    const annee = Number.parseInt(searchParams.get('annee') || String(new Date().getFullYear()), 10)
    if (!Number.isInteger(annee) || annee < 2000 || annee > 2200) {
      return NextResponse.json({ error: 'Année invalide' }, { status: 400 })
    }
    const userId = session.user.id
    const start = new Date(annee, 0, 1)
    const end = new Date(annee, 11, 31, 23, 59, 59, 999)
    const period = { gte: start, lte: end }
    const productionPeriod = {
      gte: start, lte: new Date(Math.min(end.getTime(), finJourLivraison(new Date()).getTime())),
    }

    const [lots, animals, soins, consommations, abattages, ventes, productionsOeufs, productionsMiel, livraisons, paies, miroirs, exploitation] = await Promise.all([
      prisma.lotAnimaux.findMany({ where: { userId }, include: { especeAnimale: { select: { id: true, nom: true } } } }),
      prisma.animal.findMany({ where: { userId }, include: { especeAnimale: { select: { id: true, nom: true } } } }),
      prisma.soinAnimal.findMany({ where: { userId, fait: true, date: period }, select: { lotId: true, animalId: true, cout: true } }),
      prisma.consommationAliment.findMany({
        where: { userId, date: period },
        include: {
          aliment: {
            select: {
              prix: true,
              userStocks: {
                where: { userId },
                select: { prix: true, coutUnitaire: true },
                take: 1,
              },
            },
          },
          lot: { select: { especeAnimaleId: true } },
          animal: { select: { especeAnimaleId: true } },
        },
      }),
      prisma.abattage.findMany({ where: { userId, annule: false, date: period }, select: { lotId: true, animalId: true, prixVente: true, poidsCarcasse: true, quantite: true, destination: true } }),
      prisma.venteProduit.findMany({ where: { userId, annule: false, date: period }, select: { type: true, prixTotal: true, animalId: true } }),
      prisma.productionOeuf.findMany({ where: { userId, date: productionPeriod }, select: { lotId: true, animalId: true, quantite: true } }),
      // QA cmswxw80j — l'atelier apicole portait ses coûts mais aucune
      // production : son coût unitaire restait « — » malgré 19,3 kg récoltés.
      // Le miel est la sortie de l'atelier ruche ; cire, propolis et pollen ne
      // partagent pas son unité et ne peuvent pas entrer au même dénominateur.
      prisma.productionRuche.findMany({
        where: { userId, date: period, produit: 'miel' },
        select: { lotId: true, animalId: true, quantite: true, unite: true },
      }),
      prisma.livraisonLait.findMany({ where: { userId, date: period }, select: { date: true, litres: true, laiterie: true } }),
      prisma.paieLait.findMany({ where: { userId, annee }, select: { mois: true, litres: true, montantHT: true, laiterie: true } }),
      // Recettes qui n'existent que par leur écriture comptable : la paie du
      // lait (au montant réellement compté, TVA selon le régime), les cessions
      // réservées (acomptes et soldes), la boutique et le marché.
      prisma.venteManuelle.findMany({
        where: { userId, auto: true, sourceType: { in: ['paie_lait', 'reservation_elevage', 'commande_boutique', 'caisse', 'caisse_avoir'] }, date: period },
        select: { ...SELECT_VENTE_EN_LIGNE, ...SELECT_CONTEXTE_FISCAL_VENTE },
      }),
      prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }),
    ])

    const lotById = new Map(lots.map(l => [l.id, l]))
    // Le même prix dans les ateliers et dans le détail des lots. Zéro est
    // un coût connu ; seuls les prix absents retombent sur le catalogue.
    // Consommations passées au prix d'alors (écriture créée à la saisie), pas
    // au prix du jour : cf. `cout-consommation.ts`.
    const montantsFiges = await chargerMontantsFigesConsommations(prisma, userId, consommations.map(c => c.id))
    const coutAliment = (c: typeof consommations[number]) => coutConsommation(c, montantsFiges)
    const animalById = new Map(animals.map(a => [a.id, a]))
    const ateliers = new Map<string, Atelier>()
    const getAtelier = (code: string, libelle: string) => {
      let atelier = ateliers.get(code)
      if (!atelier) {
        atelier = { code, libelle, effectif: 0, couts: { achat: 0, soins: 0, alimentation: 0, total: 0 }, revenus: { ventes: 0, abattages: 0, paiesLait: 0, total: 0 }, production: { oeufs: 0, litresLivres: 0, kgCarcasse: 0, kgMiel: 0 }, marge: 0, metriques: { coutParOeuf: null, coutParKgCarcasse: null, coutParLitre: null, coutParKgMiel: null } }
        ateliers.set(code, atelier)
      }
      return atelier
    }
    const speciesFor = (lotId: number | null, animalId: number | null) => {
      const species = animalId != null ? animalById.get(animalId)?.especeAnimale : lotId != null ? lotById.get(lotId)?.especeAnimale : null
      return species ? getAtelier(species.id, species.nom) : getAtelier('non_affecte', 'Non affecté')
    }

    // QA 2026-09-28 — l'effectif d'un atelier additionnait le compteur brut du
    // lot ET chaque fiche nominative active, y compris celles rattachées à ce
    // lot (5 chèvres comptées 9). Même source de vérité que la fiche du lot et
    // le dashboard : effectif reconstitué du lot, dont on retire les
    // nominatives présentes, comptées une fois chacune sur leur propre espèce.
    // Revue 2026-10-20 — reconstitué pour tous les lots : la ligne par lot
    // (`data`) sert le même effectif que l'écran Lots, actif ou non.
    const effectifsLots = await reconstituerEffectifsLots(userId, lots)
    const effectifLot = (lot: { id: number; quantiteActuelle: number }) =>
      effectifsLots.get(lot.id)?.effectifCalcule ?? lot.quantiteActuelle
    for (const lot of lots) {
      const a = getAtelier(lot.especeAnimale.id, lot.especeAnimale.nom)
      if (lot.statut === 'actif') {
        const e = effectifsLots.get(lot.id)
        a.effectif += e ? e.effectifCollectif : lot.quantiteActuelle
      }
      if (lot.dateArrivee && lot.dateArrivee >= start && lot.dateArrivee <= end) a.couts.achat += lot.prixAchatTotal || 0
    }
    for (const animal of animals) {
      const a = getAtelier(animal.especeAnimale.id, animal.especeAnimale.nom)
      if (animal.statut === 'actif') a.effectif += 1
      if (
        !animal.prixAchatInclusDansLot
        && animal.dateArrivee
        && animal.dateArrivee >= start
        && animal.dateArrivee <= end
      ) a.couts.achat += animal.prixAchat || 0
    }
    for (const soin of soins) speciesFor(soin.lotId, soin.animalId).couts.soins += soin.cout || 0
    for (const c of consommations) {
      const a = c.animal ? getAtelier(c.animal.especeAnimaleId, animalById.get(c.animalId!)?.especeAnimale.nom || c.animal.especeAnimaleId) : c.lot ? getAtelier(c.lot.especeAnimaleId, lotById.get(c.lotId!)?.especeAnimale.nom || c.lot.especeAnimaleId) : getAtelier('non_affecte', 'Non affecté')
      a.couts.alimentation += coutAliment(c)
    }
    // Seul un abattage VENDU rapporte, comme pour le miroir comptable, la TVA
    // et le FEC : un prix resté sur un don ou une autoconsommation ne compte pas.
    const recetteAbattage = (a: typeof abattages[number]) => (a.destination === 'vente' ? a.prixVente || 0 : 0)
    for (const abattage of abattages) {
      const a = speciesFor(abattage.lotId, abattage.animalId)
      a.revenus.abattages += recetteAbattage(abattage)
      a.production.kgCarcasse += abattage.poidsCarcasse || 0
    }
    for (const vente of ventes) {
      const a = vente.animalId != null ? speciesFor(null, vente.animalId) : getAtelier(`vente_${vente.type}`, libelleAtelierVentes(vente.type))
      a.revenus.ventes += vente.prixTotal
    }
    for (const production of productionsOeufs) speciesFor(production.lotId, production.animalId).production.oeufs += production.quantite
    // Les récoltes se saisissent en kg ou en g : on ramène tout au kilogramme.
    // Une récolte sans ruche désignée ne peut pas être rattachée à une espèce,
    // mais elle ne relève pas pour autant du fourre-tout « Non affecté » : le
    // produit lui-même désigne l'atelier. Même parti que le lait livré sans
    // espèce renseignée, juste en dessous.
    for (const recolte of productionsMiel) {
      const kg = recolte.unite === 'g' ? recolte.quantite / 1000 : recolte.quantite
      const atelier =
        recolte.lotId == null && recolte.animalId == null
          ? getAtelier('miel_non_ventile', 'Miel — ruche non renseignée')
          : speciesFor(recolte.lotId, recolte.animalId)
      atelier.production.kgMiel += kg
    }

    const lait = getAtelier('lait_non_ventile', 'Lait — espèce non renseignée')
    lait.production.litresLivres = livraisons.reduce((sum, l) => sum + Number(l.litres), 0)
    // Montant de l'écriture comptable de chaque paie, pas « HT × 1,055 » : hors
    // régime réel de TVA la paie n'est pas majorée, et les deux écrans doivent
    // dire la même recette.
    lait.revenus.paiesLait = miroirs.filter((m) => m.sourceType === 'paie_lait').reduce((sum, m) => sum + arrondiEuros(m.montant), 0)
    const cessionsReservees = miroirs.filter((m) => m.sourceType === 'reservation_elevage').reduce((sum, m) => sum + arrondiEuros(m.montant), 0)
    // Négatif l'année où une réservation d'un exercice passé est annulée : la comptabilité le compte aussi.
    if (round(cessionsReservees) !== 0) getAtelier('reservations', 'Cessions réservées').revenus.ventes += cessionsReservees
    // Suite de FB-LW35SX : une vente en ligne ou au marché dit de quel atelier
    // vient chaque produit, pas de quel lot. Une ligne à part, sans partage.
    const devise = deviseCouranteExploitation(exploitation)
    const autreDevise = new Set((await avecDeviseVersee(userId, miroirs, devise)).filter((m) => monnaieVente(m, devise) !== devise).map((m) => m.id))
    const partsElevage = [...await chargerPartsVentesEnLigne(prisma, userId, miroirs)].flatMap(([id, parts]) => parts.filter((p) => p.module === 'elevage').map((p) => ({ id, montant: p.montant })))
    // Deux devises ne s'additionnent jamais : les ventes d'une autre devise sont laissées de côté, l'écran le dit.
    const partsComptees = partsElevage.filter((p) => !autreDevise.has(p.id))
    const boutiqueEtMarche = partsComptees.reduce((sum, p) => sum + p.montant, 0)
    if (round(boutiqueEtMarche) !== 0) getAtelier('boutique_marche', 'Boutique et marché').revenus.ventes += boutiqueEtMarche

    const rapprochementLait = Array.from({ length: 12 }, (_, index) => {
      const mois = index + 1
      const litresLivres = livraisons.filter(l => l.date.getMonth() + 1 === mois).reduce((sum, l) => sum + Number(l.litres), 0)
      const paie = paies.find(p => p.mois === mois)
      const litresPayes = Number(paie?.litres || 0)
      const ecartLitres = litresPayes - litresLivres
      return {
        mois,
        litresLivres: round(litresLivres),
        litresPayes: round(litresPayes),
        ecartLitres: round(ecartLitres),
        montantHT: round(Number(paie?.montantHT || 0)),
        statut: !paie && litresLivres > 0 ? 'paie_manquante' : Math.abs(ecartLitres) > Math.max(1, litresLivres * 0.01) ? 'a_verifier' : 'ok',
      }
    })

    for (const a of ateliers.values()) {
      a.couts.total = round(a.couts.achat + a.couts.soins + a.couts.alimentation)
      a.revenus.total = round(a.revenus.ventes + a.revenus.abattages + a.revenus.paiesLait)
      a.couts.achat = round(a.couts.achat); a.couts.soins = round(a.couts.soins); a.couts.alimentation = round(a.couts.alimentation)
      a.revenus.ventes = round(a.revenus.ventes); a.revenus.abattages = round(a.revenus.abattages); a.revenus.paiesLait = round(a.revenus.paiesLait)
      a.production.oeufs = round(a.production.oeufs); a.production.litresLivres = round(a.production.litresLivres)
      a.production.kgCarcasse = round(a.production.kgCarcasse)
      a.production.kgMiel = round(a.production.kgMiel)
      a.marge = round(a.revenus.total - a.couts.total)
      // Le coût unitaire garde 3 décimales : un œuf coûte quelques centimes,
      // l'arrondi au centime écraserait l'indicateur.
      // Sans coût imputé, il n'y a pas de coût unitaire à annoncer : « 0,000 €
      // / kg » se lirait comme une production gratuite alors que c'est
      // l'imputation qui manque (cas des récoltes sans ruche désignée).
      const unitaire = (production: number) =>
        production > 0 && a.couts.total > 0
          ? Math.round((a.couts.total / production) * 1000) / 1000
          : null
      a.metriques = {
        coutParOeuf: unitaire(a.production.oeufs),
        coutParKgCarcasse: unitaire(a.production.kgCarcasse),
        coutParLitre: unitaire(a.production.litresLivres),
        coutParKgMiel: unitaire(a.production.kgMiel),
      }
    }

    // Contrat historique : conserver `data` par lot pour les consommateurs existants.
    const data = lots.map(lot => {
      const lotSoins = soins.filter(s => s.lotId === lot.id)
      const lotConso = consommations.filter(c => c.lotId === lot.id)
      const lotAbattages = abattages.filter(a => a.lotId === lot.id)
      const coutAchat = lot.dateArrivee && lot.dateArrivee >= start && lot.dateArrivee <= end ? lot.prixAchatTotal || 0 : 0
      const coutSoins = lotSoins.reduce((sum, s) => sum + (s.cout || 0), 0)
      const coutAlimentation = lotConso.reduce((sum, c) => sum + coutAliment(c), 0)
      const revenus = lotAbattages.reduce((sum, a) => sum + recetteAbattage(a), 0)
      const total = coutAchat + coutSoins + coutAlimentation
      const totalOeufs = productionsOeufs.filter(p => p.lotId === lot.id).reduce((sum, p) => sum + p.quantite, 0)
      // Revue 2026-10-20 — une seule valeur par lot : l'effectif reconstitué
      // (champ historique `quantiteActuelle` conservé), aussi pour le coût par
      // animal, au lieu du compteur stocké qui dérive.
      const effectif = effectifLot(lot)
      return { lotId: lot.id, lotNom: lot.nom || `Lot #${lot.id}`, espece: lot.especeAnimale.nom, quantiteActuelle: effectif, quantiteInitiale: lot.quantiteInitiale, statut: lot.statut, couts: { achat: round(coutAchat), soins: round(coutSoins), alimentation: round(coutAlimentation), total: round(total) }, revenus: { ventes: round(revenus) }, marge: round(revenus - total), metriques: { coutParAnimal: round(effectif ? total / effectif : 0), coutParOeuf: totalOeufs ? round(total / totalOeufs) : null, totalOeufs, totalConsoKg: round(lotConso.reduce((sum, c) => sum + c.quantite, 0)), poidsCarcasse: round(lotAbattages.reduce((sum, a) => sum + (a.poidsCarcasse || 0), 0)), nbAbattages: lotAbattages.reduce((sum, a) => sum + a.quantite, 0), nbSoins: lotSoins.length } }
    })
    const atelierList = [...ateliers.values()].filter(a => a.effectif || a.couts.total || a.revenus.total || a.production.oeufs || a.production.litresLivres || a.production.kgCarcasse || a.production.kgMiel)
    const totalCouts = atelierList.reduce((sum, a) => sum + a.couts.total, 0)
    const totalRevenus = atelierList.reduce((sum, a) => sum + a.revenus.total, 0)

    return NextResponse.json({
      data,
      ateliers: atelierList,
      rapprochementLait,
      stats: { totalCouts: round(totalCouts), totalRevenus: round(totalRevenus), margeGlobale: round(totalRevenus - totalCouts), nbLots: lots.length, nbAnimaux: animals.length },
      methode: {
        achats: "Comptés uniquement si la date d'arrivée est dans l'année sélectionnée.",
        alimentsSoins: "Aliments et soins : la valeur de ce qui a été donné dans l'année. Coûts de production compte à la place vos achats d'aliments et de vétérinaire, dès qu'il y en a.",
        affectation: "Lot ou animal : imputé directement à l'atelier de son espèce. Saisies sans lot ni animal (aliments, soins, abattages, œufs) : comptées dans « Non affecté », sans répartition ; miel sans ruche : atelier dédié. Ventes sans animal : un atelier « Ventes <type> » par type.",
        boutiqueMarche: "Boutique et marché : produits de l'élevage vendus en ligne ou au marché, sur une ligne à part, sans partage entre les lots. Ne sont pas comptés ici : les articles libres de la caisse, les ventes saisies en comptabilité, les factures faites depuis vos stocks et les avoirs sur facture.",
        ...(partsComptees.length < partsElevage.length ? { autreDevise: "Des ventes de la boutique ou du marché sont dans une autre devise : elles ne sont pas comptées ici." } : {}),
        lait: "Les paies et livraisons sont rapprochées au mois mais non attribuées à une espèce faute de lien dans la saisie.",
        coutsUnitaires: "Coût unitaire = coûts totaux de l'atelier divisés par sa production de l'année (œufs, kg de carcasse, litres livrés). Affiché seulement si la production est non nulle.",
      },
    })
  } catch (cause) {
    console.error('GET /api/elevage/analyse-couts error:', cause)
    return NextResponse.json({ error: 'Erreur lors du calcul des coûts', details: 'Erreur interne du serveur' }, { status: 500 })
  }
}
