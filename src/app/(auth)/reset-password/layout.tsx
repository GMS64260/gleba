import type { Metadata } from "next"

// La page est un composant client : ses métadonnées se posent ici. Sans elles,
// elle héritait du titre de l'accueil et restait indexable.
export const metadata: Metadata = {
  title: { absolute: "Nouveau mot de passe · Gleba" },
  description: "Choisissez un nouveau mot de passe pour votre espace Gleba.",
  robots: { index: false, follow: true },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
