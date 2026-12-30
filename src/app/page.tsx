/**
 * Page d'accueil Gleba — Server Component
 *
 * Landing publique statique. Le middleware réécrit en interne les visites
 * authentifiées de `/` vers `/dashboard`, sans changer l'URL du navigateur.
 */

import type { Metadata } from "next";
import { HomeLanding } from "@/components/seo/HomeLanding";
import { MarketingShell } from "@/components/seo/MarketingShell";
import { jsonLdSoftware } from "@/lib/seo/logiciel";
import { ogBase } from "@/lib/seo/og";

// La canonical est posée ici et non dans le layout racine : une canonical
// héritée faisait de /communaute, /glossaire et /licence des doublons de
// l'accueil aux yeux des moteurs (constat du 2026-10-10).
const TITRE = "Gleba : logiciel de gestion de ferme gratuit et libre";
const DESCRIPTION =
  "Logiciel de gestion pour micro-ferme : maraîchage, verger et élevage. Semis, récoltes, soins, registres et factures, sans carnet de notes. Gratuit et libre.";

export const metadata: Metadata = {
  title: { absolute: TITRE },
  description: DESCRIPTION,
  alternates: { canonical: "https://gleba.fr" },
  openGraph: { ...ogBase, title: TITRE, description: DESCRIPTION, url: "https://gleba.fr", type: "website" },
};

export default function Home() {
  return (
    <MarketingShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLdSoftware) }} />
      <HomeLanding />
    </MarketingShell>
  );
}
