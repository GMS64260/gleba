import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { dateReelle } from "@/lib/validations/jour-reel"
import { requireAuthApi } from "@/lib/auth-utils"
import { champFromagesEcartes } from "@/lib/elevage/fromages-lait-ecarte"
import { daterInjection } from "@/lib/elevage/injections-protocole"
import { createDepenseFromSoinAnimal } from "@/lib/auto-compta"
import { ErreurReglement } from "@/lib/comptabilite/monnaie"
import { annulationSoinSchema } from "@/lib/validations/elevage-soin"
import { refusExerciceClos } from "@/lib/comptabilite/exercice-clos"

// Tickets vigie2cc83585 / cmupz9djj (2026-10-01) : une injection déjà
// acquittée doit pouvoir être redatée depuis l'écran — `statut` devient
// facultatif (simple redatation) et `dateRealisee` est honorée telle quelle.
const patchSchema = z.object({
  injectionId: z.string().min(1),
  statut: z.enum(["a_faire", "realisee", "annulee"]).optional(),
  dateRealisee: dateReelle().nullable().optional(),
  // C9 : rouvrir ou annuler une injection RÉALISÉE exige une erreur de saisie
  // motivée (`src/lib/elevage/annulation-soin.ts`).
  annulation: annulationSoinSchema.optional(),
  // Ce que la carte montrait (`vueInjection`) ; absent d'un ancien écran.
  etatVu: z.string().max(1000).optional(),
  // ADV88 : délais d'attente prescrits, fournis à la validation d'un soin
  // médicamenteux sans médicament de la pharmacie (mêmes bornes que le soin).
  tempsAttenteLaitJ: z.number().int().min(0).max(365).nullable().optional(),
  tempsAttenteViandeJ: z.number().int().min(0).max(365).nullable().optional(),
  tempsAttenteOeufsJ: z.number().int().min(0).max(365).nullable().optional(),
}).refine((d) => d.statut !== undefined || d.dateRealisee !== undefined, {
  message: "Indiquez un statut ou une date réelle.",
  path: ["statut"],
})

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { session, error } = await requireAuthApi()
  if (error) return error
  const parsed = patchSchema.safeParse(await request.json())
  if (!parsed.success) {
    return NextResponse.json({ error: "Données invalides", details: parsed.error.flatten() }, { status: 400 })
  }
  const soinId = Number((await params).id)
  if (!Number.isInteger(soinId)) return NextResponse.json({ error: "Soin invalide" }, { status: 400 })

  try {
    const resultat = await daterInjection(session.user.id, soinId, {
      injectionId: parsed.data.injectionId,
      statut: parsed.data.statut,
      dateRealisee: parsed.data.dateRealisee,
      delais: {
        tempsAttenteLaitJ: parsed.data.tempsAttenteLaitJ,
        tempsAttenteViandeJ: parsed.data.tempsAttenteViandeJ,
        tempsAttenteOeufsJ: parsed.data.tempsAttenteOeufsJ,
      },
    }, {
      gererStock: true,
      annulation: parsed.data.annulation,
      etatVu: parsed.data.etatVu,
      acteurId: session.user.acteurId ?? session.user.id,
      // Le miroir de coût s'écrit dans la transaction de l'injection : écrit
      // après coup avec le client global, son échec laissait l'injection
      // rouverte et le stock rendu, avec le coût du soin toujours en place.
      dansTransaction: (tx, soin) => createDepenseFromSoinAnimal(session.user.id, {
        id: soin.id,
        type: soin.type,
        cout: soin.cout,
        date: soin.date,
        fait: soin.fait,
      }, tx),
    })
    if (!resultat.ok) {
      return NextResponse.json(
        {
          error: resultat.error,
          ...(resultat.code ? { code: resultat.code } : {}),
          ...(resultat.delaisManquants ? { delaisManquants: resultat.delaisManquants } : {}),
        },
        { status: resultat.status },
      )
    }
    return NextResponse.json({ data: resultat.soin, ...champFromagesEcartes(resultat.fromagesEcartes) })
  } catch (transactionError) {
    const clos = refusExerciceClos(transactionError)
    if (clos) return clos
    if (transactionError instanceof ErreurReglement) {
      return NextResponse.json({ error: transactionError.message }, { status: transactionError.status })
    }
    console.error("PATCH /api/elevage/soins/[id]/injections error:", transactionError)
    return NextResponse.json({ error: "Mise à jour impossible" }, { status: 500 })
  }
}
