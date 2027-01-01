/** Nom, date et place d'un lot, quel que soit l'atelier. */
import type { Prisma } from '@prisma/client'
import { PRODUITS_RUCHE_LABELS, type ProduitRuche } from '@/lib/elevage/produits-ruche'
import { nomLot } from '@/lib/elevage/cible'
import { jourAffiche } from '@/lib/jour-civil'
import { cibleDe, SELECT_LOT_CIBLE } from '@/lib/verger/cible'
import type { RefLot } from './blocage'

type Tx = Prisma.TransactionClient

/** `null` : lot inconnu dans ce compte. */
export async function nomDuLot(tx: Tx, userId: string, { type, id }: RefLot): Promise<string | null> {
  const nombre = { id: Number(id), userId }, texte = { id, userId }
  switch (type) {
    case 'recolte': {
      // Le jour de la récolte d'origine : le suivi d'un lot part de sa racine, son titre aussi, quelle que
      // soit la part consultée (fiche du 2026-12-31 : le titre disait le 15, le sous-titre le 25).
      const r = await tx.recolte.findFirst({ where: nombre, select: { date: true, recolteOrigine: { select: { date: true } }, espece: { select: { nom: true, id: true } }, culture: { select: { variete: { select: { nom: true } } } } } })
      return r && `${[r.espece.nom || r.espece.id, r.culture?.variete?.nom].filter(Boolean).join(' ')}, récolte du ${jourAffiche(r.recolteOrigine?.date ?? r.date)}`
    }
    case 'fruit': {
      const r = await tx.recolteArbre.findFirst({ where: nombre, include: { arbre: { select: { id: true, nom: true, espece: true, variete: true } }, lotArbres: { select: SELECT_LOT_CIBLE } } })
      if (!r) return null
      const c = cibleDe(r)
      return `${[c.espece || 'Fruits', c.variete].filter(Boolean).join(' ')}, ${r.numLot ? `lot ${r.numLot}` : `récolte du ${jourAffiche(r.date)}`}`
    }
    case 'bois': {
      const b = await tx.productionBois.findFirst({ where: nombre, select: { date: true, numLot: true, qualiteBois: true } })
      return b && `${b.qualiteBois || 'Bois'}, ${b.numLot ? `lot ${b.numLot}` : `du ${jourAffiche(b.date)}`}`
    }
    case 'transforme': {
      const t = await tx.lotTransforme.findFirst({ where: nombre, select: { produit: true, numLot: true } })
      return t && `${t.produit}, lot ${t.numLot}`
    }
    case 'oeufs': {
      const p = await tx.productionOeuf.findFirst({ where: nombre, select: { date: true, lot: { select: { id: true, nom: true } } } })
      return p && `Œufs, ponte du ${jourAffiche(p.date)}${p.lot ? `, ${nomLot(p.lot)}` : ''}`
    }
    case 'ruche': {
      const r = await tx.productionRuche.findFirst({ where: nombre, select: { date: true, produit: true, numeroLot: true } })
      return r && `${PRODUITS_RUCHE_LABELS[r.produit as ProduitRuche] ?? r.produit}, ${r.numeroLot ? `lot ${r.numeroLot}` : `récolte du ${jourAffiche(r.date)}`}`
    }
    case 'fromage': {
      const f = await tx.lotFromage.findFirst({ where: texte, select: { typeFromage: true, numeroLot: true } })
      return f && `${f.typeFromage}, lot ${f.numeroLot}`
    }
    case 'lait': {
      const c = await tx.collecteLait.findFirst({ where: texte, select: { date: true, traite: true } })
      return c && `Lait, traite du ${jourAffiche(c.date)} (${c.traite.toLowerCase()})`
    }
  }
}
