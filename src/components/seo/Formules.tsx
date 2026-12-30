/** Ce qui est gratuit, ce qui est payant : lu dans le catalogue, jamais recopié. */

import Link from "next/link";

import { FORMULES, GRATUIT, MOIS_ESSAI } from "@/lib/abonnement/catalogue";

import { LIEN, Tableau } from "./blocs";

export function Formules() {
  const complet = FORMULES.complet;
  return (
    <Tableau
      legende="Ce que comprennent la formule gratuite et la formule Complet"
      serre
      colonnes={["Fonction", "Formule gratuite", `Complet, ${complet.prix} € HT par mois`]}
      lignes={[
        ...GRATUIT.inclus.map((nom) => ({ cle: nom, cellules: [nom, "Compris", "Compris"] })),
        // Première ligne de Complet : « Toute la formule gratuite », déjà dit au-dessus.
        ...complet.inclus.slice(1).map((nom) => ({ cle: nom, cellules: [nom, "Non", "Compris"] })),
      ]}
      note={
        <>
          Complet s&apos;essaie {MOIS_ESSAI} mois, sans carte bancaire. Gleba est aussi un <Link href="/licence" className={LIEN}>logiciel libre</Link>&nbsp;:
          vous pouvez l&apos;installer sur votre propre serveur, sans l&apos;assistant IA ni la boutique en ligne.
        </>
      }
    />
  );
}
