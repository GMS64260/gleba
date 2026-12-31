"use client"

/**
 * Page « Mes fertilisants » : les fiches de la ferme et le catalogue Gleba.
 */

import Link from "next/link"
import { ArrowLeft, Sprout } from "lucide-react"

import { MesFertilisants } from "@/components/fertilisation/MesFertilisants"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { Button } from "@/components/ui/button"

export default function MesFertilisantsPage() {
  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <div className="flex items-center gap-4 flex-wrap">
          <Link href="/maraichage/fertilisation">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Fertilisation
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <Sprout className="h-6 w-6 text-green-700" aria-hidden="true" />
            <h1 className="text-xl font-bold">Mes fertilisants</h1>
          </div>
        </div>
      </PageToolbar>

      <main className="container mx-auto px-4 py-6">
        <MesFertilisants />
      </main>
    </div>
  )
}
