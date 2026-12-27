/**
 * Centre d'aide : questions fréquentes par module, liens vers le glossaire, les
 * raccourcis, la communauté et les retours. Lu par l'agriculteur : ni terme de
 * code, ni promesse de contenu à venir.
 */

import Link from "next/link"
import { ArrowLeft, BookOpen, HelpCircle, Keyboard, MessageSquare, Map, BookCopy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { RelancerTours } from "@/components/relancer-tours"
import { GUIDED_TOURS_ENABLED } from "@/lib/guided-tours"

export const metadata = {
  title: "Centre d'aide — Gleba",
}

const FAQ = [
  {
    section: "Démarrage",
    items: [
      {
        q: "Comment compléter les informations de mon exploitation ?",
        a: "Dans Paramètres, Exploitation : raison sociale, SIRET, régimes fiscal et de TVA, adresse, coordonnées bancaires et mentions de vos factures.",
      },
      // FB-6U2C9A : les visites guidées sont coupées (`GUIDED_TOURS_ENABLED`) ;
      // l'aide ne propose de les relancer que si elles peuvent démarrer.
      ...(GUIDED_TOURS_ENABLED ? [{
        q: "Comment revoir la visite guidée d'un module ?",
        a: "Les boutons « Relancer le tour » sont au bas de cette page.",
      }] : []),
      {
        q: "Comment naviguer rapidement ?",
        a: "Ctrl + K (⌘ + K sur Mac) ouvre la recherche. La touche g, puis m, v, e ou c, mène au maraîchage, au verger, à l'élevage ou à la comptabilité. La touche ? affiche tous les raccourcis.",
      },
      {
        q: "Que trouve la recherche ?",
        a: "Vos cultures, planches, variétés, arbres, animaux, lots, clients, factures, parcelles, soins, récoltes et produits de boutique.",
      },
    ],
  },
  {
    section: "Maraîchage",
    items: [
      {
        q: "Pourquoi des dates de semis, de plantation ou de récolte restent-elles vides ?",
        a: "Gleba les propose d'après l'itinéraire technique (ITP) de la culture. Si une date reste vide, cet itinéraire ne donne pas la semaine correspondante : saisissez-la vous-même.",
      },
      {
        q: "Comment marquer plusieurs tâches faites d'un coup ?",
        a: "Dans le calendrier de la semaine, le bouton « Tout fait » apparaît dès que deux semis ou deux plantations restent à faire. Les récoltes se notent une par une, avec leur quantité.",
      },
    ],
  },
  {
    section: "Élevage",
    items: [
      {
        q: "Comment noter un soin pour un seul animal ?",
        a: "Dans le formulaire de soin, choisissez la cible « Animal individuel ». La cible « Lot » vaut pour tout le lot.",
      },
      {
        q: "Pourquoi mon lait est-il écarté ?",
        a: "L'animal ou son lot a reçu un soin avec un délai d'attente pour le lait. Jusqu'à la fin de ce délai, les traites sont écartées : elles ne peuvent être ni transformées, ni vendues.",
      },
      {
        q: "Quand Gleba propose-t-il de tarir une femelle ?",
        a: "Au-delà de 270 jours depuis la mise-bas, ou après 60 jours quand la production récente passe sous 0,5 litre par jour.",
      },
    ],
  },
  {
    section: "Comptabilité",
    items: [
      {
        q: "Pourquoi mes factures n'affichent-elles pas de SIRET ?",
        a: "L'identité légale de l'exploitation n'est pas renseignée. Complétez-la dans Paramètres, Exploitation : sans elle, vos factures n'ont pas toutes les mentions obligatoires, et le PDF le signale en rouge.",
      },
      {
        q: "Qu'est-ce que l'export FEC ?",
        a: "Le fichier des écritures comptables, au format fixé par l'administration (arrêté du 29 juillet 2013). Il est demandé en contrôle fiscal aux exploitations au régime réel. Vous le téléchargez dans Comptabilité, Export FEC. Il contient les écritures de l'exercice, sans les à-nouveaux de l'exercice précédent : votre comptable doit les ajouter avant tout dépôt.",
      },
    ],
  },
]

export default function AidePage() {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="container mx-auto px-4 py-4 flex items-center gap-4">
          <Link href="/">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Accueil
            </Button>
          </Link>
          <div className="flex items-center gap-2">
            <HelpCircle className="h-6 w-6 text-slate-600" />
            <h1 className="text-xl font-bold">Centre d&apos;aide</h1>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8 max-w-3xl space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Ressources rapides</CardTitle>
          </CardHeader>
          <CardContent className="grid sm:grid-cols-2 gap-3 text-sm">
            <Link href="/raccourcis" className="flex items-start gap-2 p-3 border rounded hover:bg-slate-50">
              <Keyboard className="h-4 w-4 text-blue-600 mt-0.5" />
              <div>
                <strong>Raccourcis clavier</strong>
                <p className="text-xs text-slate-500 mt-1">Recherche, changement de module, tâches</p>
              </div>
            </Link>
            <Link href="/feedback" className="flex items-start gap-2 p-3 border rounded hover:bg-slate-50">
              <MessageSquare className="h-4 w-4 text-pink-600 mt-0.5" />
              <div>
                <strong>Un défaut, une idée ?</strong>
                <p className="text-xs text-slate-500 mt-1">Signalez un problème ou demandez une amélioration</p>
              </div>
            </Link>
            <Link href="/communaute?tab=propositions" className="flex items-start gap-2 p-3 border rounded hover:bg-slate-50">
              <Map className="h-4 w-4 text-amber-600 mt-0.5" />
              <div>
                <strong>Faire évoluer Gleba</strong>
                <p className="text-xs text-slate-500 mt-1">Proposez, votez et suivez la feuille de route</p>
              </div>
            </Link>
            <Link href="/glossaire" className="flex items-start gap-2 p-3 border rounded hover:bg-slate-50">
              <BookCopy className="h-4 w-4 text-emerald-600 mt-0.5" />
              <div>
                <strong>Glossaire technique</strong>
                <p className="text-xs text-slate-500 mt-1">Termes agricoles, FCR, DIM, IPG, BDNI...</p>
              </div>
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-slate-600" />
              Questions fréquentes
            </CardTitle>
            <CardDescription>
              Les bases pour démarrer chaque module.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {FAQ.map((section) => (
              <div key={section.section}>
                <h3 className="font-semibold text-slate-900 mb-2">{section.section}</h3>
                <div className="space-y-3">
                  {section.items.map((item, i) => (
                    <details key={i} className="border rounded p-3 [&[open]]:bg-slate-50">
                      <summary className="cursor-pointer font-medium text-sm text-slate-800 select-none">
                        {item.q}
                      </summary>
                      <p className="text-sm text-slate-600 mt-2 pl-1">{item.a}</p>
                    </details>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {GUIDED_TOURS_ENABLED && <Card>
          <CardHeader>
            <CardTitle>Tour guidé</CardTitle>
            <CardDescription>
              Une présentation en cinq étapes de chaque module.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <RelancerTours />
          </CardContent>
        </Card>}
      </main>
    </div>
  )
}
