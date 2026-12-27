/**
 * Recherche globale Cmd+K (PROMPT 20c §4).
 *
 * GET /api/search?q=carot
 *
 * Sources : Espèces du catalogue, Cultures, Planches, Variétés (catalogue partagé), Arbres, Animaux,
 * Lots, Clients, Factures, Produits boutique, Parcelles, Soins, Récoltes.
 *
 * Format réponse : { items: SearchItem[] } où SearchItem = {
 *   id, label, sub, type, href
 * }
 *
 * Limite : 8 résultats par catégorie, max 60 au total. La pagination
 * n'est pas exposée — l'utilisateur affine sa requête s'il veut plus.
 */

import { contientLitteral } from '@/lib/recherche/like'
import { plusProches } from '@/lib/recherche/pertinence'
import { idsSansAccent } from '@/lib/recherche/sans-accent.server'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuthApi } from '@/lib/auth-utils'
import prisma from '@/lib/prisma'
import { chargerAccesService } from '@/lib/abonnement/serveur'
import { operationPermise } from '@/lib/abonnement/requetes'
import { cheminOuvert } from '@/lib/exploitation/modules-chemins'
import { estVisibleReferentiel, visibiliteReferentiel, type EntreeReferentiel } from '@/lib/referentiel-communaute'
import { libelleTypeEspece } from '@/lib/validations/espece'
import { normalizeReferentielKey } from '@/lib/normalize'
import { formatSurface } from '@/components/parcelles/parcelle-constants'
import { formatQuantite } from '@/lib/recolte/quantites'
import { lienFicheEspece, lienVarieteFicheEspece } from '@/lib/especes/fiche-url'
import { formaterStockGrainesVariete } from '@/lib/stocks/affichage-stock-variete'
import { UNITES_QUANTITE, type UniteQuantite } from '@/lib/recolte/projection'
import { nomAnimal, nomLot } from '@/lib/elevage/cible'
import { deviseCouranteExploitation, monnaieFacture } from '@/lib/comptabilite/devise-reglement'
import { formatMontantDevise } from '@/lib/format-utils'

const TAKE = 8
/** Espèces et variétés lues avant de garder les plus proches : le référentiel entier en compte quelques centaines. */
const CANDIDATS = 200
const SELECT_NOM_VISIBLE = { nom: true, userId: true, partageCommunaute: true } as const

function nomVisible(entree: (EntreeReferentiel & { nom: string | null; espece?: EntreeReferentiel }) | null, userId: string) {
  if (!entree || !estVisibleReferentiel(entree, userId)) return null
  // Pour une variété, la visibilité cascade depuis sa propre espèce.
  if (entree.espece && !estVisibleReferentiel(entree.espece, userId)) return null
  return entree.nom
}

export interface SearchItem {
  id: string
  label: string
  sub?: string | null
  type: string
  href: string
}

/** Année civile de Paris d'une facture : l'exercice que la page des factures doit ouvrir. */
const ANNEE_PARIS = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric' })
const anneeExerciceFacture = (date: Date) => ANNEE_PARIS.format(new Date(date))

/** À dates égales, le dernier saisi d'abord : sans lui, l'ordre changeait d'une recherche à l'autre. */
const PLUS_RECENT = [{ date: 'desc' as const }, { id: 'desc' as const }]

export async function GET(request: NextRequest) {
  const { session, error } = await requireAuthApi()
  if (error) return error

  const { searchParams } = new URL(request.url)
  const q = (searchParams.get('q') || '').trim()
  if (q.length < 2) return NextResponse.json({ items: [] })

  const userId = session.user.id
  // FB-SQGWSG : « %_ » est du texte saisi. Sans échappement, il devenait un
  // joker et remontait tous les arbres, parcelles, animaux, clients…
  const like = contientLitteral(q)
  const likeLitteral = contientLitteral(q)
  const cle = normalizeReferentielKey(q)
  // Une clé vide ne doit jamais devenir `contains: ''` (toutes les lignes).
  const noms = { OR: [{ nom: likeLitteral }, ...(cle ? [{ nomNormalise: contientLitteral(cle) }] : [])] }
  const visible = visibiliteReferentiel(userId)
  const especeRecherchee = { AND: [visible, noms] }
  const varieteVisible = { AND: [visible, { espece: visible }] }
  const varieteRecherchee = { AND: [varieteVisible, noms] }

  // Noms sans colonne normalisée (arbres, animaux, clients…), retrouvés sans accents.
  const trouves = await idsSansAccent(userId, q, ['planche', 'arbre', 'animal', 'lot', 'client', 'parcelle', 'facture', 'document', 'soin', 'produit'], TAKE)
  const dans = (ids: string[]) => ({ id: { in: ids.map(Number) } })

  const [especes, cultures, planches, varietes, arbres, animaux, lots, clients, factures, documents, parcelles, soins, recoltes, produitsBout, exploitation] = await Promise.all([
    // Espèces que le compte voit (même règle que les variétés), nom ou clé normalisée.
    prisma.espece.findMany({
      where: especeRecherchee,
      take: CANDIDATS,
      orderBy: { nom: 'asc' },
      select: { id: true, nom: true, type: true },
    }),
    prisma.culture.findMany({
      where: { userId, OR: [
        // Compatibilité des identifiants historiques, en complément des noms visibles.
        { varieteId: likeLitteral }, { especeId: likeLitteral },
        { espece: especeRecherchee }, { variete: varieteRecherchee },
      ] },
      take: TAKE,
      orderBy: { id: 'desc' },
      select: { id: true, especeId: true, varieteId: true, plancheId: true, annee: true, planche: { select: { nom: true } }, espece: { select: SELECT_NOM_VISIBLE }, variete: { select: { ...SELECT_NOM_VISIBLE, espece: { select: SELECT_NOM_VISIBLE } } } },
    }),
    prisma.planche.findMany({
      where: { userId, OR: [{ nom: like }, { id: { in: trouves.planche } }] },
      take: TAKE,
      orderBy: { nom: 'asc' },
      select: { id: true, nom: true, ilot: true },
    }),
    // Variétés que le compte voit, comme GET /api/varietes (règle cascadée sur
    // l'espèce) : la recherche listait les variétés privées des autres comptes.
    prisma.variete.findMany({
      where: {
        AND: [
          { OR: [{ id: likeLitteral }, noms] },
          varieteVisible,
        ],
      },
      take: CANDIDATS,
      orderBy: { id: 'asc' },
      // Stock du compte seul (une ligne au plus : unique userId + variété), lu
      // dans la même requête que les variétés.
      select: {
        id: true, nom: true, nomNormalise: true, especeId: true, espece: { select: { nom: true } },
        userStocks: { where: { userId }, select: { stockGraines: true, stockNbGraines: true }, take: 1 },
      },
    }),
    prisma.arbre.findMany({
      where: { userId, OR: [{ nom: like }, { espece: like }, { variete: like }, dans(trouves.arbre)] },
      take: TAKE,
      orderBy: { nom: 'asc' },
      select: { id: true, nom: true, espece: true, variete: true },
    }),
    prisma.animal.findMany({
      where: { userId, OR: [{ nom: like }, { identifiant: like }, { race: like }, dans(trouves.animal)] },
      take: TAKE,
      orderBy: { nom: 'asc' },
      select: { id: true, nom: true, identifiant: true, race: true, especeAnimale: { select: { nom: true } } },
    }),
    prisma.lotAnimaux.findMany({
      where: { userId, OR: [{ nom: like }, dans(trouves.lot)] },
      take: TAKE,
      orderBy: { nom: 'asc' },
      select: { id: true, nom: true, especeAnimale: { select: { nom: true } } },
    }),
    prisma.client.findMany({
      where: { userId, OR: [{ nom: like }, { email: like }, { siret: like }, dans(trouves.client)] },
      take: TAKE,
      orderBy: { nom: 'asc' },
      select: { id: true, nom: true, email: true, ville: true },
    }),
    prisma.facture.findMany({
      where: { userId, OR: [{ numero: like }, { clientNom: like }, { objet: like }, dans(trouves.facture)] },
      take: TAKE,
      orderBy: PLUS_RECENT,
      select: { id: true, numero: true, clientNom: true, totalTTC: true, statut: true, date: true, emetteurSnapshot: true },
    }),
    prisma.documentCommercial.findMany({
      where: { userId, OR: [{ numero: like }, { clientNom: like }, { objet: like }, { id: { in: trouves.document } }] },
      take: TAKE,
      orderBy: PLUS_RECENT,
      select: { id: true, numero: true, clientNom: true, type: true, statut: true },
    }),
    prisma.parcelleGeo.findMany({
      where: { userId, OR: [{ nom: like }, { id: { in: trouves.parcelle } }] },
      take: TAKE,
      orderBy: { nom: 'asc' },
      select: { id: true, nom: true, surface: true },
    }),
    prisma.soinAnimal.findMany({
      where: { userId, OR: [{ type: like }, { produit: like }, { description: like }, dans(trouves.soin)] },
      take: TAKE,
      orderBy: PLUS_RECENT,
      select: { id: true, type: true, produit: true, date: true, animal: { select: { id: true, nom: true, identifiant: true } }, lot: { select: { id: true, nom: true } } },
    }),
    prisma.recolte.findMany({
      where: { userId, OR: [
        // L'identifiant historique et les notes restent cherchés dans le texte brut.
        { especeId: likeLitteral }, { notes: likeLitteral }, { espece: especeRecherchee },
      ] },
      take: TAKE,
      orderBy: PLUS_RECENT,
      select: { id: true, especeId: true, notes: true, quantite: true, unite: true, date: true, espece: { select: SELECT_NOM_VISIBLE } },
    }),
    prisma.produitBoutique.findMany({
      where: { userId, OR: [{ nom: like }, dans(trouves.produit)] },
      take: TAKE,
      orderBy: { nom: 'asc' },
      select: { id: true, nom: true, prix: true },
    }),
    prisma.exploitation.findUnique({ where: { userId }, select: { devise: true, territoire: true } }),
  ])
  const montant = (valeur: number) => formatMontantDevise(valeur, deviseCouranteExploitation(exploitation))
  // Une facture émise garde la monnaie de son émission, un brouillon suit celle
  // de la ferme : comme dans Comptabilité > Factures.
  const montantFacture = (f: { totalTTC: number; statut: string; emetteurSnapshot: unknown; date: Date }) => {
    const monnaie = f.statut === 'brouillon' ? deviseCouranteExploitation(exploitation) : monnaieFacture(f.emetteurSnapshot, f.date)
    return monnaie ? formatMontantDevise(f.totalTTC, monnaie) : '—'
  }

  const items: SearchItem[] = [
    // Les espèces d'abord : « tomate » doit proposer l'espèce avant ses variétés.
    ...plusProches(especes, q, (e) => e.nom ?? e.id, TAKE).map((e): SearchItem => ({
      id: `espece-${e.id}`,
      label: e.nom ?? e.id,
      sub: ['Espèce', libelleTypeEspece(e.type)].filter(Boolean).join(' · '),
      type: 'Espèce',
      // Même fiche que le référentiel du verger pour un arbre fruitier.
      href: lienFicheEspece(e.id),
    })),
    ...cultures.map((c): SearchItem => ({
      id: `culture-${c.id}`,
      label: `${nomVisible(c.espece, userId) ?? c.especeId ?? '?'}${c.varieteId ? ` — ${nomVisible(c.variete, userId) ?? c.varieteId}` : ''}`,
      // Le nom de la planche, jamais son identifiant technique (D300).
      sub: `Culture ${c.annee} · planche ${c.planche?.nom ?? '—'}`,
      type: 'Culture',
      href: `/maraichage/cultures/${c.id}`,
    })),
    ...planches.map((p): SearchItem => ({
      id: `planche-${p.id}`,
      label: p.nom,
      sub: p.ilot,
      type: 'Planche',
      href: `/maraichage/planches/${encodeURIComponent(p.id)}`,
    })),
    ...plusProches(varietes, q, (v) => v.nom ?? v.id, TAKE).map((v): SearchItem => {
      // Un stock nul n'est pas un stock : rien à afficher.
      const stock = v.userStocks?.[0]
      const poids = (stock?.stockGraines ?? 0) > 0 ? stock!.stockGraines : null
      const nbGraines = (stock?.stockNbGraines ?? 0) > 0 ? stock!.stockNbGraines : null
      const monStock = poids != null || nbGraines != null
        ? ` · Mon stock : ${formaterStockGrainesVariete(poids, nbGraines)}`
        : ''
      return {
        id: `variete-${v.id}`,
        label: v.nom ?? v.id,
        // Le nom : l'identifiant d'une espèce personnelle est un code technique.
        sub: `Variété (${v.espece?.nom ?? v.especeId ?? '?'})${monStock}`,
        type: 'Variété',
        // La fiche de l'espèce, variété mise en évidence : la liste des cultures
        // filtrée par variété était vide pour une variété jamais cultivée.
        href: v.especeId ? lienVarieteFicheEspece(v.especeId, v.id) : `/maraichage/cultures?variete=${encodeURIComponent(v.id)}`,
      }
    }),
    ...arbres.map((a): SearchItem => ({
      id: `arbre-${a.id}`,
      label: a.nom || `Arbre #${a.id}`,
      sub: `${a.espece || ''}${a.variete ? ` — ${a.variete}` : ''}`.trim() || null,
      type: 'Arbre',
      href: `/verger/${a.id}`,
    })),
    ...animaux.map((an): SearchItem => ({
      id: `animal-${an.id}`,
      label: an.nom || an.identifiant || `Animal #${an.id}`,
      sub: `${an.especeAnimale?.nom || ''}${an.race ? ` · ${an.race}` : ''}`.trim() || null,
      type: 'Animal',
      href: `/elevage/animaux/${an.id}`,
    })),
    ...lots.map((l): SearchItem => ({
      id: `lot-${l.id}`,
      label: l.nom || `Lot #${l.id}`,
      sub: l.especeAnimale?.nom || null,
      type: 'Lot',
      href: `/elevage?tab=animaux&sub=lots`,
    })),
    ...clients.map((c): SearchItem => ({
      id: `client-${c.id}`,
      label: c.nom,
      sub: c.email || c.ville || null,
      type: 'Client',
      href: `/comptabilite/clients`,
    })),
    ...factures.map((f): SearchItem => ({
      id: `facture-${f.id}`,
      label: f.numero,
      sub: `${f.clientNom || ''} · ${montantFacture(f)}${f.statut ? ` · ${f.statut}` : ''}`,
      type: 'Facture',
      // D419 — sans onglet, la page s'ouvre sur les impayés, où une facture
      // soldée n'est pas ; l'exercice est celui de la facture.
      href: `/comptabilite/factures?tab=emises&annee=${anneeExerciceFacture(f.date)}`,
    })),
    ...documents.map((d): SearchItem => ({
      id: `document-${d.id}`,
      label: d.statut === 'brouillon' ? `Brouillon · ${d.clientNom}` : d.numero,
      sub: d.clientNom,
      type: d.type === 'devis' ? 'Devis' : 'Bon de livraison',
      href: `/comptabilite/factures?tab=${d.type === 'devis' ? 'devis' : 'livraisons'}&document=${encodeURIComponent(d.id)}`,
    })),
    ...parcelles.map((p): SearchItem => ({
      id: `parcelle-${p.id}`,
      label: p.nom || `Parcelle ${p.id}`,
      // FRONT-06 (recette du 2026-11-12) : `surface` est en hectares
      // (`surface_ha`) ; elle sortait suivie de « m² » sans conversion (2 500 m²
      // affichés « 0.25 m² »). Même format que l'écran Parcelles.
      sub: p.surface != null ? formatSurface(p.surface) : null,
      type: 'Parcelle',
      href: `/parcelles/${encodeURIComponent(p.id)}`,
    })),
    ...soins.map((s): SearchItem => ({
      id: `soin-${s.id}`,
      label: `${s.type}${s.produit ? ` — ${s.produit}` : ''}`,
      // Un animal suivi par sa seule boucle n'avait aucun nom ici.
      sub: [s.animal ? nomAnimal(s.animal) : s.lot ? nomLot(s.lot) : null, new Date(s.date).toLocaleDateString('fr-FR')].filter(Boolean).join(' · '),
      type: 'Soin',
      // D420 — sans `sub`, l'onglet s'ouvre sur les stocks d'aliments.
      href: `/elevage?tab=alimentation&sub=soins`,
    })),
    ...recoltes.map((r): SearchItem => ({
      id: `recolte-${r.id}`,
      label: `${nomVisible(r.espece, userId) ?? r.especeId ?? ''} · ${formatQuantite(r.quantite, (UNITES_QUANTITE as readonly string[]).includes(r.unite ?? '') ? (r.unite as UniteQuantite) : 'kg')}`,
      sub: `${r.notes || ''} · ${new Date(r.date).toLocaleDateString('fr-FR')}`.trim(),
      type: 'Récolte',
      href: `/maraichage/recoltes/${r.id}`,
    })),
    ...produitsBout.map((p): SearchItem => ({
      id: `produit-bout-${p.id}`,
      label: p.nom,
      sub: `Boutique · ${montant(p.prix)}`,
      type: 'Produit boutique',
      href: `/boutique?tab=produits`,
    })),
  ]

  const acces = await chargerAccesService(userId)
  // Un résultat dont l'écran est fermé (formule, ou module fermé au membre
  // connecté : même table que la garde des API) n'est pas proposé.
  const restriction = session.user.modulesExploitation
  return NextResponse.json({ items: items.filter(item => operationPermise(acces, item.href, 'GET') && cheminOuvert(restriction, item.href)) })
}
