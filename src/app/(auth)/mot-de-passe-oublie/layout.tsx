import type { Metadata } from "next"

// La page est un composant client : ses métadonnées se posent ici. Sans elles,
// elle héritait du titre de l'accueil et restait indexable.
export const metadata: Metadata = {
  title: { absolute: "Mot de passe oublié · Gleba" },
  description: "Recevez un lien pour choisir un nouveau mot de passe Gleba.",
  robots: { index: false, follow: true },
  alternates: { canonical: "https://gleba.fr/mot-de-passe-oublie" },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
