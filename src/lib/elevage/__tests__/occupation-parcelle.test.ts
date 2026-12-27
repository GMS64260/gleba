import { describe, expect, it } from "vitest"
import { occupationParcelle, type UniteAuPre } from "../occupation-parcelle"

const jour = (d: string) => new Date(`${d}T09:00:00Z`)
const MAINTENANT = jour("2026-12-26")
const unite = (u: Partial<UniteAuPre>): UniteAuPre => ({ parcelleId: "pre", connueDepuis: jour("2026-01-10"), sortieLe: null, mouvements: [], ...u })
const vers = (avant: string | null, apres: string | null, d: string) => ({ parcelleAvantId: avant, parcelleApresId: apres, date: jour(d) })
const occupation = (...unites: UniteAuPre[]) => occupationParcelle("pre", unites, MAINTENANT)

describe("durée d'occupation d'un pré (FB-YBBBIC)", () => {
  it("un lot ramené dans un pré resté occupé ne remet pas le compteur à zéro", () => {
    const reste = unite({ mouvements: [vers(null, "pre", "2026-12-20")] })
    const revient = unite({ mouvements: [vers(null, "pre", "2026-12-20"), vers("pre", "abri", "2026-12-24"), vers("abri", "pre", "2026-12-26")] })
    expect(occupation(reste, revient).occupeeDepuis).toEqual(jour("2026-12-20"))
  })

  it("un pré vraiment vidé repart de la nouvelle entrée", () => {
    const u = unite({ mouvements: [vers(null, "pre", "2026-11-01"), vers("pre", "abri", "2026-11-20"), vers("abri", "pre", "2026-12-22")] })
    expect(occupation(u).occupeeDepuis).toEqual(jour("2026-12-22"))
  })

  it("deux lots qui se relaient dans la journée laissent le pré occupé", () => {
    const part = unite({ parcelleId: "abri", mouvements: [vers(null, "pre", "2026-12-01"), vers("pre", "abri", "2026-12-15")] })
    const arrive = unite({ mouvements: [{ ...vers("abri", "pre", "2026-12-15"), date: new Date("2026-12-15T17:00:00Z") }] })
    expect(occupation(part, arrive).occupeeDepuis).toEqual(jour("2026-12-01"))
  })

  it("le repos se compte depuis la dernière sortie, vente sans déplacement comprise", () => {
    const vendu = unite({ parcelleId: null, sortieLe: jour("2026-12-18"), mouvements: [vers(null, "pre", "2026-12-01")] })
    const sorti = unite({ parcelleId: "abri", mouvements: [vers(null, "pre", "2026-12-01"), vers("pre", "abri", "2026-12-10")] })
    expect(occupation(vendu, sorti)).toEqual({ occupeeDepuis: null, auReposDepuis: jour("2026-12-18") })
  })

  it("une sortie de ferme sans date ne fait pas inventer un repos", () => {
    const u = unite({ parcelleId: null, mouvements: [vers(null, "pre", "2026-12-01")] })
    expect(occupation(u)).toEqual({ occupeeDepuis: null, auReposDepuis: null })
  })

  it("sans aucun déplacement, la présence part de l'entrée dans Gleba", () => {
    expect(occupation(unite({})).occupeeDepuis).toEqual(jour("2026-01-10"))
    expect(occupation()).toEqual({ occupeeDepuis: null, auReposDepuis: null })
  })
})
