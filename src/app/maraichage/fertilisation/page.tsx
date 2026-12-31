"use client"

/**
 * Page Fertilisation : ce que chaque planche a reçu sur la saison.
 */

import { Suspense } from "react"
import Link from "next/link"
import { ArrowLeft, Sprout } from "lucide-react"

import { ApportsFerme } from "@/components/fertilisation/ApportsFerme"
import { AppHeader, PageToolbar } from "@/components/shell/AppHeader"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"

export default function FertilisationPage() {
  return (
    <div className="min-h-screen bg-slate-50 aurora-bg-subtle">
      <div className="fixed inset-0 dot-grid opacity-40 pointer-events-none" aria-hidden="true" />
      <AppHeader current="maraichage" showLune />
      <PageToolbar>
        <div className="flex items-center gap-4 flex-wrap">
          <Button asChild variant="ghost" size="sm">
            <Link href="/maraichage?tab=terrain">
              <ArrowLeft className="h-4 w-4 mr-2" aria-hidden="true" />
              Terrain
            </Link>
          </Button>
          <div className="flex items-center gap-2">
            <Sprout className="h-6 w-6 text-green-700" aria-hidden="true" />
            <h1 className="text-xl font-bold">Fertilisation</h1>
          </div>
        </div>
      </PageToolbar>

      <main className="container mx-auto px-4 py-6">
        <Suspense fallback={<Skeleton className="h-96 w-full" />}>
          <ApportsFerme />
        </Suspense>
      </main>
    </div>
  )
}
