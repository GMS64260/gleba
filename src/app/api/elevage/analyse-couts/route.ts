import { NextRequest, NextResponse } from 'next/server'
import { chargerMontantsFigesConsommations, coutConsommation } from '@/lib/elevage/cout-consommation'
import { requireAuthApi } from '@/lib/auth-utils'
import { clientsVisibles } from '@/lib/blocage/http'
import prisma from '@/lib/prisma'
import { reconstituerEffectifsLots, type LotEffectifResult } from '@/lib/elevage/effectif'
import { chargerCheptelAuJour, finAnneePassee } from '@/lib/elevage/effectif-au-jour.server'
import { chargerLignesElevage } from '@/lib/elevage/marge-atelier.server'
import { estCompte, grouperARattacher, partagerMontant, rattacherParProduction, type LigneElevage } from '@/lib/elevage/marge-atelier'
import { finJourLivraison } from '@/lib/commercial/dates-stock'
import { jourCivilStocke } from '@/lib/jour-civil'

const round = (value: number) => Math.round(value * 100) / 100

type Atelier = {
  code: string
  libelle: string
  effectif: number
  couts: { achat: number; soins: number; alimentation: number; autres: number; total: number }
  revenus: { ventes: number; abattages: number; paiesLait: number; total: number }
  /** Recettes proposées à cet atelier, comptées dans « À répartir » tant qu'elles ne sont pas validées. */
  aValider: number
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

    const [lots, animals, soins, consommations, abattages, productionsOeufs, productionsMiel, livraisons, paies] = await Promise.all([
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
      prisma.abattage.findMany({ where: { userId, annule: false, date: period }, select: { lotId: true, animalId: true, poidsCarcasse: true, quantite: true } }),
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
        atelier = { code, libelle, effectif: 0, couts: { achat: 0, soins: 0, alimentation: 0, autres: 0, total: 0 }, revenus: { ventes: 0, abattages: 0, paiesLait: 0, total: 0 }, aValider: 0, production: { oeufs: 0, litresLivres: 0, kgCarcasse: 0, kgMiel: 0 }, marge: 0, metriques: { coutParOeuf: null, coutParKgCarcasse: null, coutParLitre: null, coutParKgMiel: null } }
        ateliers.set(code, atelier)
      }
      return atelier
    }
    const aRepartir = () => getAtelier('non_affecte', 'À répartir')
    const speciesFor = (lotId: number | null, animalId: number | null) => {
      const species = animalId != null ? animalById.get(animalId)?.especeAnimale : lotId != null ? lotById.get(lotId)?.especeAnimale : null
      return species ? getAtelier(species.id, species.nom) : aRepartir()
    }

    // QA 2026-09-28 — l'effectif d'un atelier additionnait le compteur brut du
    // lot ET chaque fiche nominative active, y compris celles rattachées à ce
    // lot (5 chèvres comptées 9). Même source de vérité que la fiche du lot et
    // le dashboard : effectif reconstitué du lot, dont on retire les
    // nominatives présentes, comptées une fois chacune sur leur propre espèce.
    // Revue 2026-10-20 — reconstitué pour tous les lots : la ligne par lot
    // (`data`) sert le même effectif que l'écran Lots, actif ou non.
    // QA cmy7okwdr — une année passée garde le cheptel de son 31 décembre : les
    // arrivées et les départs venus depuis ne la concernent pas.
    const fin = finAnneePassee(annee)
    const cheptelFin = fin ? await chargerCheptelAuJour(userId, fin) : null
    const lotsFin = new Map(cheptelFin?.lots.map((l) => [l.id, l])), fichesFin = new Set(cheptelFin?.animaux.map((a) => a.id))
    const effectifsLots = cheptelFin ? new Map<number, LotEffectifResult>() : await reconstituerEffectifsLots(userId, lots)
    const effectifLot = (lot: { id: number; quantiteActuelle: number }) =>
      cheptelFin ? lotsFin.get(lot.id)?.effectif ?? 0 : effectifsLots.get(lot.id)?.effectifCalcule ?? lot.quantiteActuelle
    for (const lot of lots) {
      const a = getAtelier(lot.especeAnimale.id, lot.especeAnimale.nom)
      if (cheptelFin) a.effectif += lotsFin.get(lot.id)?.collectif ?? 0
      else if (lot.statut === 'actif') {
        const e = effectifsLots.get(lot.id)
        a.effectif += e ? e.effectifCollectif : lot.quantiteActuelle
      }
      if (lot.dateArrivee && lot.dateArrivee >= start && lot.dateArrivee <= end) a.couts.achat += lot.prixAchatTotal || 0
    }
    for (const animal of animals) {
      const a = getAtelier(animal.especeAnimale.id, animal.especeAnimale.nom)
      if (cheptelFin ? fichesFin.has(animal.id) : animal.statut === 'actif') a.effectif += 1
      if (
        !animal.prixAchatInclusDansLot
        && animal.dateArrivee
        && animal.dateArrivee >= start
        && animal.dateArrivee <= end
      ) a.couts.achat += animal.prixAchat || 0
    }
    for (const soin of soins) speciesFor(soin.lotId, soin.animalId).couts.soins += soin.cout || 0
    for (const c of consommations) {
      const a = c.animal ? getAtelier(c.animal.especeAnimaleId, animalById.get(c.animalId!)?.especeAnimale.nom || c.animal.especeAnimaleId) : c.lot ? getAtelier(c.lot.especeAnimaleId, lotById.get(c.lotId!)?.especeAnimale.nom || c.lot.especeAnimaleId) : aRepartir()
      a.couts.alimentation += coutAliment(c)
    }
    for (const abattage of abattages) speciesFor(abattage.lotId, abattage.animalId).production.kgCarcasse += abattage.poidsCarcasse || 0

    // Recettes : les pièces du total comptable, chacune dans l'atelier d'où elle
    // vient. Ce qui attend une décision reste dans « À répartir », une seule fois.
    const notes = (poste: 'soins' | 'alimentation') => round([...ateliers.values()].reduce((s, a) => s + round(a.couts[poste]), 0))
    const { lignes, decimales, especes, autreDevise, productions } = await chargerLignesElevage(userId, annee, { soins: notes('soins'), alimentation: notes('alimentation') })
    const nomEspece = new Map(especes.map((e) => [e.id, e.nom]))
    const revenusLot = new Map<number, number>(), chargesLot = new Map<number, number>()
    const poste = (l: LigneElevage) => (l.canal === 'Abattage' ? 'abattages' : l.canal === 'Laiterie' ? 'paiesLait' : 'ventes')
    for (const l of lignes) {
      const compter = (a: Atelier, montant: number) => { if (l.sens === 'charge') a.couts.autres += montant; else a.revenus[poste(l)] += montant }
      const parts = partagerMontant(l.montant, l.rattachement.parts, decimales)
      const atelierDe = (especeId: string | null) => (especeId ? getAtelier(especeId, nomEspece.get(especeId) ?? especeId) : getAtelier('commun', 'Commun à l’élevage'))
      if (!estCompte(l.rattachement.lien)) {
        compter(aRepartir(), l.montant)
        if (l.sens === 'recette') for (const p of parts) atelierDe(p.especeId).aValider += p.montant
        continue
      }
      for (const p of parts) {
        compter(atelierDe(p.especeId), p.montant)
        const parLot = l.sens === 'charge' ? chargesLot : revenusLot
        if (p.lotId) parLot.set(p.lotId, (parLot.get(p.lotId) ?? 0) + p.montant)
      }
    }
    for (const production of productionsOeufs) speciesFor(production.lotId, production.animalId).production.oeufs += production.quantite
    // Les récoltes se saisissent en kg ou en g : on ramène tout au kilogramme.
    // Une récolte sans ruche désignée ne peut pas être rattachée à une espèce,
    // mais elle ne relève pas pour autant de « À répartir » : le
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

    // Le lait livré ne dit pas son espèce : une seule en produit, il est à elle.
    for (const l of livraisons) {
      const { lien, parts } = rattacherParProduction('lait', Math.floor(Date.parse(jourCivilStocke(l.date)!) / 86_400_000), productions), especeId = parts[0]?.especeId
      const a = lien === 'deduit' && especeId ? getAtelier(especeId, nomEspece.get(especeId) ?? especeId) : getAtelier('lait_non_ventile', 'Lait livré, espèce non notée')
      a.production.litresLivres += Number(l.litres)
    }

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
      a.couts.autres = round(a.couts.autres); a.aValider = round(a.aValider)
      a.couts.total = round(a.couts.achat + a.couts.soins + a.couts.alimentation + a.couts.autres)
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
      const lotAbattages = abattages.filter(a => a.lotId === lot.id), autres = chargesLot.get(lot.id) ?? 0
      const coutAchat = lot.dateArrivee && lot.dateArrivee >= start && lot.dateArrivee <= end ? lot.prixAchatTotal || 0 : 0
      const coutSoins = lotSoins.reduce((sum, s) => sum + (s.cout || 0), 0)
      const coutAlimentation = lotConso.reduce((sum, c) => sum + coutAliment(c), 0)
      const revenus = revenusLot.get(lot.id) ?? 0
      const total = coutAchat + coutSoins + coutAlimentation + autres
      const totalOeufs = productionsOeufs.filter(p => p.lotId === lot.id).reduce((sum, p) => sum + p.quantite, 0)
      // Revue 2026-10-20 — une seule valeur par lot : l'effectif reconstitué
      // (champ historique `quantiteActuelle` conservé), aussi pour le coût par
      // animal, au lieu du compteur stocké qui dérive.
      const effectif = effectifLot(lot)
      return { lotId: lot.id, lotNom: lot.nom || `Lot #${lot.id}`, espece: lot.especeAnimale.nom, quantiteActuelle: effectif, quantiteInitiale: lot.quantiteInitiale, statut: lot.statut, couts: { achat: round(coutAchat), soins: round(coutSoins), alimentation: round(coutAlimentation), autres: round(autres), total: round(total) }, revenus: { ventes: round(revenus) }, marge: round(revenus - total), metriques: { coutParAnimal: round(effectif ? total / effectif : 0), coutParOeuf: totalOeufs ? round(total / totalOeufs) : null, totalOeufs, totalConsoKg: round(lotConso.reduce((sum, c) => sum + c.quantite, 0)), poidsCarcasse: round(lotAbattages.reduce((sum, a) => sum + (a.poidsCarcasse || 0), 0)), nbAbattages: lotAbattages.reduce((sum, a) => sum + a.quantite, 0), nbSoins: lotSoins.length } }
    })
    const atelierList = [...ateliers.values()].filter(a => a.effectif || a.couts.total || a.revenus.total || a.aValider || a.production.oeufs || a.production.litresLivres || a.production.kgCarcasse || a.production.kgMiel)
    const totalCouts = atelierList.reduce((sum, a) => sum + a.couts.total, 0)
    const totalRevenus = atelierList.reduce((sum, a) => sum + a.revenus.total, 0)

    return NextResponse.json({
      data,
      ateliers: atelierList,
      // Les numéros de pièce restent à qui lit la comptabilité.
      aRattacher: grouperARattacher(clientsVisibles(session) ? lignes : lignes.map((l) => ({ ...l, canal: l.canal.replace(/^(Facture|Avoir) .*$/, '$1') }))),
      especes: especes.map((e) => ({ ...e, lots: lots.filter((l) => l.especeAnimaleId === e.id).map((l) => ({ id: l.id, nom: l.nom || `Lot #${l.id}` })) })),
      rapprochementLait,
      stats: { totalCouts: round(totalCouts), totalRevenus: round(totalRevenus), margeGlobale: round(totalRevenus - totalCouts), nbLots: lots.length, nbAnimaux: animals.length },
      methode: {
        achats: "Achats d’animaux : comptés à la date d'arrivée de l'animal ou du lot, à défaut à celle de son achat en comptabilité.",
        alimentsSoins: "Aliments et soins : la valeur de ce qui a été donné dans l'année, à l'espèce nourrie ou soignée. Ce que vous avez acheté en plus compte dans « Autres charges », au total de l'élevage.",
        affectation: "Une recette ou une charge revient à l'espèce que nomme la saisie. Sans animal ni lot, elle revient à la seule espèce qui produit ce qui est vendu. S'il y en a plusieurs, Gleba propose un partage au prorata de la production : il reste dans « À répartir » jusqu'à votre validation.",
        revenus: "Les revenus sont les ventes et les factures de l'élevage inscrites en comptabilité cette année, tous canaux réunis, avoirs déduits : leur total ne change pas quand vous rattachez une vente.",
        autres: "Autres charges : les dépenses de l'élevage en comptabilité, moins ce que les rations, les soins et les achats d'animaux comptent déjà.",
        ...(autreDevise ? { autreDevise: "Des ventes ou des dépenses sont dans une autre devise : elles ne sont pas comptées ici." } : {}),
        lait: "Les paies et livraisons du lait sont rapprochées au mois.",
        coutsUnitaires: "Coût unitaire = coûts totaux de l'atelier divisés par sa production de l'année (œufs, kg de carcasse, litres livrés). Affiché seulement si la production est non nulle.",
      },
    })
  } catch (cause) {
    console.error('GET /api/elevage/analyse-couts error:', cause)
    return NextResponse.json({ error: 'Erreur lors du calcul des coûts', details: 'Erreur interne du serveur' }, { status: 500 })
  }
}
