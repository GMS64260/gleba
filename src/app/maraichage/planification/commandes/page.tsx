import type { Metadata } from "next"
import { CommandesClients } from "@/components/commandes/CommandesClients"

export const metadata: Metadata = { title: "Commandes à livrer" }

export default function CommandesPage() {
  return <CommandesClients />
}
