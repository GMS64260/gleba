import { describe, expect, it } from "vitest"
import { saillieDeLaMiseBas, sailliesParTerme } from "./saillie-mise-bas"

const s = (id: string, dateMiseBasAttendue: string) => ({ id, dateMiseBasAttendue })
const jour = new Date("2026-03-10")

describe("saillie close par une mise bas", () => {
  it("le terme le plus proche, avant ou après, à quinze jours au plus", () => {
    expect(saillieDeLaMiseBas([s("loin", "2026-04-20"), s("proche", "2026-03-04"), s("autre", "2026-03-22")], jour)?.id).toBe("proche")
    expect(saillieDeLaMiseBas([s("bord", "2026-03-25")], jour)?.id).toBe("bord")
    expect(saillieDeLaMiseBas([s("trop loin", "2026-03-26")], jour)).toBeNull()
    expect(saillieDeLaMiseBas([], jour)).toBeNull()
  })

  it("range sans toucher à la liste reçue", () => {
    const liste = [s("b", "2026-05-01"), s("a", "2026-03-11")]
    expect(sailliesParTerme(liste, jour).map((x) => x.id)).toEqual(["a", "b"])
    expect(liste.map((x) => x.id)).toEqual(["b", "a"])
  })
})
