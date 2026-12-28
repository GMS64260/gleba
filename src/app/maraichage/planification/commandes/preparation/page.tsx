import type { Metadata } from "next"
import { FeuillePreparation } from "@/components/commandes/FeuillePreparation"

export const metadata: Metadata = { title: "Préparer les livraisons" }

export default function PreparationPage() {
  return <FeuillePreparation />
}
