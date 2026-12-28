import type { Metadata } from "next"
import { PassageCueillette } from "@/components/verger/PassageCueillette"

export const metadata: Metadata = { title: "Où cueillir" }

export default function CueillettePage() {
  return <PassageCueillette />
}
