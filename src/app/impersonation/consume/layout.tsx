import type { Metadata } from "next"

// La page est un composant client : ses métadonnées se posent ici. Sans elles,
// elle héritait du titre de l'accueil et restait indexable.
export const metadata: Metadata = {
  title: { absolute: "Ouverture de session · Gleba" },
  description: "Page technique réservée à l'administration de Gleba.",
  robots: { index: false, follow: false },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children
}
