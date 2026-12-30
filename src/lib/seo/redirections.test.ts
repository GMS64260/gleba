import { existsSync } from "node:fs"
import { describe, expect, it } from "vitest"
import configuration from "../../../next.config.mjs"

type Redirection = { source: string; destination: string; permanent: boolean }

it("mène l'ancienne image de partage à la nouvelle, qui existe", async () => {
  const redirections = (await configuration.redirects!()) as Redirection[]
  expect(redirections.find((x) => x.source === "/og-image.png")).toMatchObject({ destination: "/og-gleba.jpg", permanent: true })
  expect(existsSync("public/og-gleba.jpg")).toBe(true)
  expect(existsSync("public/og-image.png")).toBe(false)
})

/** Les fichiers du premier film répondaient 404 après son remplacement (constaté en ligne le 2026-12-25). */
describe("fichiers du premier film", () => {
  it.each(["mp4", "webp", "jpg", "fr.vtt"])("mène l'ancien .%s au nouveau, qui existe", async (type) => {
    const redirections = (await configuration.redirects!()) as Redirection[]
    const r = redirections.find((x) => x.source === `/videos/un-matin-a-la-ferme.${type}`)
    expect(r).toMatchObject({ destination: `/videos/une-journee-a-la-ferme.${type}`, permanent: true })
    expect(existsSync(`public${r!.destination}`)).toBe(true)
    expect(existsSync(`public${r!.source}`)).toBe(false)
  })
})
