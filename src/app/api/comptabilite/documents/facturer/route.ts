import { NextRequest, NextResponse } from 'next/server'
import { creationRejouable } from '@/lib/api/creation-rejouable'
import { requireAuthApi } from '@/lib/auth-utils'
import { facturationDocumentsSchema } from '@/lib/commercial/regles'
import { facturerDocuments } from '@/lib/commercial/service'
import { erreurCommerciale } from '@/lib/commercial/http'
import { invalidateKpi } from '@/lib/kpi'

export const POST = creationRejouable(creer)

async function creer(request: NextRequest) {
  const { session, error } = await requireAuthApi(request)
  if (error) return error
  try {
    const d = facturationDocumentsSchema.parse(await request.json())
    const data = await facturerDocuments(session.user.id, d.ids, d.dateEcheance, { laitEcarte: d.confirmerLaitEcarte === true, stockPromis: d.confirmerStockPromis === true, misDeCote: d.confirmerMisDeCote === true, fiscalite: d.confirmerFiscalite === true, tauxTVA: d.tauxTVA, tauxParLigne: d.tauxParLigne })
    invalidateKpi(session.user.id)
    return NextResponse.json({ data }, { status: 201 })
  } catch (error) { return erreurCommerciale(error) }
}
