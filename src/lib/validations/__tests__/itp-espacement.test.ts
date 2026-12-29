import { describe, expect, it } from 'vitest'
import { createITPSchema, updateITPSchema } from '@/lib/validations/itp'

/** La culture qui reprend l'itinéraire compte en centimètres entiers : 27,5 y devenait 28 (FB-H5C4XZ). */
describe("espacement d'un itinéraire", () => {
  it.each([createITPSchema.shape.espacement, updateITPSchema.shape.espacement])('refuse une décimale en le disant, garde les entiers et le vide', (espacement) => {
    const refus = espacement.safeParse(27.5)
    expect(refus.success).toBe(false)
    expect(refus.error?.issues[0].message).toBe("L'espacement se note en centimètres entiers, sans décimale")
    for (const accepte of [1, 28, 200, null, undefined]) expect(espacement.safeParse(accepte).success).toBe(true)
  })
})
