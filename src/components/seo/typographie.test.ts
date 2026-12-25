import { describe, expect, it } from "vitest";

import { insecables } from "./typographie";

describe("espaces insécables", () => {
  it("retient la ponctuation double et les guillemets", () => {
    expect(insecables("Registre phytosanitaire : le modèle à remplir")).toBe("Registre phytosanitaire\u00a0: le modèle à remplir");
    expect(insecables("Le bouton « +1 an » ? Oui ; 12 € ou 20 % !")).toBe("Le bouton «\u00a0+1 an\u00a0»\u00a0? Oui\u00a0; 12\u00a0€ ou 20\u00a0%\u00a0!");
  });

  it("laisse les heures, les adresses et ce qui n'est pas du texte", () => {
    expect(insecables("à 12:30, sur https://gleba.fr/tarifs?essai=1")).toBe("à 12:30, sur https://gleba.fr/tarifs?essai=1");
    expect(insecables(null)).toBeNull();
    expect(insecables(4)).toBe(4);
  });
});
