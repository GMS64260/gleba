/**
 * Présentation de Gleba pour les assistants (llmstxt.org) : ce que c'est, ce
 * que ça coûte, où lire la suite. Tirée du catalogue et de la liste des pages,
 * elle ne peut ni oublier une page ni annoncer un prix périmé.
 */

import { FORMULES, GRATUIT, MOIS_ESSAI } from "@/lib/abonnement/catalogue"
import { NOMS_THEMES, PAGES, pagesDuTheme, type Theme } from "@/lib/seo/pages"

const BASE = "https://gleba.fr"
const lien = (href: string, titre: string, resume: string) => `- [${titre}](${BASE}${href}) : ${resume}`

export function presentation(): string {
  const { complet } = FORMULES
  const misAJour = PAGES.map((p) => p.maj).sort().at(-1)
  return [
    "# Gleba",
    "",
    "> Gleba est un logiciel libre (AGPL-3.0) de gestion de ferme, en français, pour les micro-fermes, le maraîchage, le verger et l'élevage. Il s'utilise dans le navigateur, sur téléphone et ordinateur. L'écran « Aujourd'hui » rassemble chaque matin ce qu'il y a à faire, classé par urgence.",
    "",
    `Mis à jour le ${misAJour}.`,
    "",
    "## Formules",
    "",
    `- ${GRATUIT.nom}, sans carte bancaire ni période d'essai : ${GRATUIT.inclus.join(" ; ")}.`,
    `- ${complet.nom}, ${complet.prix} € HT par mois et par exploitation, ${MOIS_ESSAI} mois d'essai sans carte bancaire : ${complet.inclus.join(" ; ")}.`,
    "- Version à installer sur son propre serveur (Docker), sans l'assistant IA ni la boutique en ligne : https://github.com/GMS64260/gleba",
    "",
    "## Essayer",
    "",
    lien("/login?demo=1", "Ferme de démonstration", "un compte partagé, déjà rempli, sans inscription."),
    lien("/videos/un-matin-a-la-ferme", "Film de démonstration", "une journée sur la ferme fictive du Bois Joli."),
    lien("/tarifs", "Tarifs", "le détail des deux formules."),
    "",
    "## Connecter une application",
    "",
    lien(
      "/assistant-ia-agricole#connecter-une-application",
      "Se servir de Gleba depuis Claude, ChatGPT ou une autre application",
      `ajouter le serveur MCP distant ${BASE}/mcp, puis donner son accord sur une page de Gleba, en lecture seule ou avec la saisie. Comprise dans la formule ${complet.nom} et pendant l'essai.`,
    ),
    ...(Object.keys(NOMS_THEMES) as Theme[]).flatMap((theme) => ["", `## ${NOMS_THEMES[theme]}`, "", ...pagesDuTheme(theme).map((p) => lien(p.href, p.titre, p.resume))]),
    "",
    "## Référentiel",
    "",
    lien("/referentiel", "Référentiel de cultures", "fiches de végétaux, variétés et itinéraires techniques, en accès libre."),
    "",
  ].join("\n")
}
