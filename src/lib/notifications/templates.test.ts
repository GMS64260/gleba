import { describe, expect, it } from "vitest"
import { alertesUrgentesEmail, alerteUrgenteEmail, resumeQuotidienEmail } from "./templates"
import type { DestinataireNotification, ResumeQuotidien } from "./types"

const user: DestinataireNotification = { id: "user-1", email: "test@example.com", name: "Alex" }

const resume: ResumeQuotidien = {
  date: "2026-08-10",
  taches: [],
  alertesMeteo: [],
  stocksBas: [
    {
      type: "variete",
      stockId: 1,
      nom: "Tomate <ancienne>",
      unite: "g",
      quantite: 40,
      seuilMin: 100,
      ratio: 0.4,
      key: "stock-bas:variete:1:100:graines",
    },
  ],
}

describe("template irrigation rappel", () => {
  it("utilise un objet et un accent ambre, et renvoie vers un écran qui existe", () => {
    const email = alerteUrgenteEmail(user, {
      type: "irrigation-rappel",
      titre: "Tomate — planche S4",
      message: "L'irrigation prévue le 12/08/2026 n'a pas été marquée comme faite.",
      key: "irrigation-rappel:42:2026-08-13",
    })

    expect(email.subject).toBe("[Gleba] Irrigation à faire : Tomate — planche S4")
    expect(email.html).toContain("Irrigation à faire")
    expect(email.html).toContain("linear-gradient(135deg,#b45309,#f59e0b)")
    // `/calendrier` n'a jamais existé : le lien tombait en 404.
    expect(email.html).toContain('href="https://gleba.fr/taches"')
    expect(email.html).toContain("Voir mes tâches →")
    expect(email.html).not.toContain('href="https://gleba.fr/calendrier"')
  })
})

describe("templates stocks bas", () => {
  it("affiche la liste et le lien de réapprovisionnement dans le résumé", () => {
    const email = resumeQuotidienEmail(user, resume)

    expect(email.html).toContain("Stocks bas")
    expect(email.html).toContain("Tomate &lt;ancienne&gt;")
    expect(email.html).toContain("Voir les stocks et réapprovisionner")
    expect(email.html).toContain("/comptabilite/stocks")
  })

  it("rend une alerte urgente dédiée pour un stock critique", () => {
    const email = alerteUrgenteEmail(user, {
      type: "stock-bas",
      titre: "stock critique : Foin",
      message: "Foin : 0 kg (seuil 10 kg, 0%). Réapprovisionnement recommandé.",
      key: "stock-bas:aliment:2:10",
    })

    expect(email.subject).toContain("Stock critique")
    expect(email.html).toContain("Stock critique")
    expect(email.html).toContain("Gérer les stocks")
    expect(email.html).toContain("/comptabilite/stocks")
  })
})

describe("courriel groupé des alertes d'un même passage", () => {
  const retard = (i: number) => ({ type: "tache-retard" as const, titre: "semis en retard de 3 jours", message: `Semis « Carotte ${i} » prévu le 12/04/2026`, key: `tache-retard:semis:${i}` })
  const stock = { type: "stock-bas" as const, titre: "stock critique : NPK", message: "NPK 10-10-10 : 1 kg pour un seuil de 5 kg", key: "stock-bas:1" }

  it("liste chaque alerte et mène aux tâches et aux stocks", () => {
    const { subject, html } = alertesUrgentesEmail(user, [retard(1), retard(2), stock])
    expect(subject).toBe("[Gleba] 3 actions à faire")
    expect(html).toContain("Carotte 1")
    expect(html).toContain("Carotte 2")
    expect(html).toContain("NPK 10-10-10")
    expect(html).toContain('/taches"')
    expect(html).toContain('/comptabilite/stocks"')
    expect(html).not.toContain("à retrouver")
  })

  it("n'envoie vers les stocks que s'il n'y a que des stocks", () => {
    const { subject, html } = alertesUrgentesEmail(user, [stock, { ...stock, key: "stock-bas:2" }])
    expect(subject).toBe("[Gleba] 2 stocks critiques")
    expect(html).not.toContain('/taches"')
  })

  it("reste lisible avec un gros arriéré : 30 lignes, et le reste est compté", () => {
    const { html } = alertesUrgentesEmail(user, Array.from({ length: 86 }, (_, i) => retard(i)))
    expect(html.match(/<li /g)).toHaveLength(30)
    expect(html).toContain("Et 56 autres")
  })
})
