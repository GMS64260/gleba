import Link from "next/link"
import { ArrowLeft, Mail, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

export const metadata = {
  title: "Supprimer mon compte",
  description:
    "Procédure de suppression d'un compte Gleba et des données associées : ce qui est effacé, ce qui est conservé et pendant combien de temps.",
  alternates: { canonical: "https://gleba.fr/suppression-compte" },
}

/**
 * Page publique de demande de suppression de compte.
 *
 * Exigée par Google Play : l'URL est déclarée dans le formulaire « Sécurité des
 * données » et affichée sur la fiche Play Store. Elle doit rester accessible
 * SANS authentification (cf. liste des routes publiques du middleware), nommer
 * l'application, décrire la procédure et détailler données supprimées et
 * conservées.
 */
export default function SuppressionComptePage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <Card className="w-full max-w-2xl">
        <CardHeader>
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-red-100">
            <Trash2 className="h-5 w-5 text-red-700" />
          </div>
          <CardTitle><h1>Supprimer mon compte Gleba</h1></CardTitle>
          <CardDescription>
            Gleba est un logiciel de gestion agricole édité par Gleba. Vous pouvez
            supprimer votre compte et les données de votre exploitation à tout moment,
            vous-même et sans nous contacter.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6 text-sm text-slate-600">
          <section className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Depuis l&apos;application
            </h2>
            <ol className="list-decimal space-y-2 pl-5">
              <li>Connectez-vous à votre compte sur gleba.fr ou dans l&apos;application Android.</li>
              <li>
                Ouvrez <strong>Paramètres</strong>, rubrique{" "}
                <strong>Compte et sécurité</strong>&nbsp;: la{" "}
                <strong>Zone de danger</strong> est en bas.
              </li>
              <li>
                Choisissez <strong>Supprimer mon compte</strong>, tapez{" "}
                <strong>SUPPRIMER</strong> et saisissez votre mot de passe pour confirmer.
              </li>
            </ol>
            <p>
              La suppression est <strong>immédiate et définitive</strong>. Un e-mail de
              confirmation vous est envoyé. Si vous souhaitez garder vos données,
              téléchargez-les auparavant&nbsp;: Paramètres, rubrique Sauvegardes et
              données, « Télécharger ma sauvegarde ».
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Par e-mail</h2>
            <p>
              Si vous ne parvenez plus à vous connecter, écrivez à{" "}
              <a
                href="mailto:contact@gleba.fr?subject=Suppression%20de%20mon%20compte%20Gleba"
                className="font-medium text-emerald-700 underline underline-offset-2"
              >
                contact@gleba.fr
              </a>{" "}
              depuis l&apos;adresse associée à votre compte. La demande est traitée sous
              trente jours au maximum.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Données supprimées
            </h2>
            <p>
              Tout ce qui constitue votre compte et votre exploitation est effacé de nos
              bases et de nos serveurs de fichiers :
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>compte, identifiants, préférences, applications connectées et jetons d&apos;accès&nbsp;;</li>
              <li>parcelles, planches, plans du jardin et fonds de plan&nbsp;;</li>
              <li>cultures, semis, interventions, irrigations et récoltes&nbsp;;</li>
              <li>verger, arbres et campagnes associées&nbsp;;</li>
              <li>animaux, lots, suivi sanitaire et registres d&apos;élevage&nbsp;;</li>
              <li>comptabilité, ventes, factures, justificatifs et boutique&nbsp;;</li>
              <li>
                photos et documents que vous avez téléversés, sauf les photos publiées
                dans l&apos;encyclopédie (voir ci-dessous)&nbsp;;
              </li>
              <li>sujets et réponses du forum et des fiches, ainsi que vos propositions documentaires&nbsp;;</li>
              <li>
                fiches de référentiel que vous aviez gardées privées, sauf celles qui
                servent encore à d&apos;autres (voir ci-dessous).
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Données conservées
            </h2>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                Les fiches de référentiel que vous avez <strong>explicitement partagées</strong>{" "}
                avec la communauté (espèces, variétés, itinéraires techniques, races…)
                restent disponibles pour les autres membres. Elles sont réattribuées au
                compte « Communauté Gleba » et ne portent plus votre nom.
              </li>
              <li>
                Une fiche privée reste aussi si elle sert encore : à un autre membre, parce
                que vous l&apos;aviez partagée un temps, à une fiche partagée ou à une
                rotation commune. Elle ne porte plus votre nom, n&apos;est pas proposée aux
                autres et s&apos;efface quand plus aucun membre ne l&apos;a dans ses données,
                sauf si elle est signalée, si elle figure dans une association de cultures ou
                si elle porte des contributions à l&apos;encyclopédie.
              </li>
              <li>
                Les versions documentaires déjà publiées dans l’encyclopédie
                restent dans leur historique, avec la signature « Ancien membre »
                et sans lien vers votre compte. Les propositions non publiées
                sont supprimées.
              </li>
              <li>
                Les photos publiées dans l&apos;encyclopédie restent sur les fiches visibles
                de tous, avec le nom que vous aviez indiqué pour le crédit, selon la licence
                CC BY 4.0 acceptée à l&apos;envoi. Vos autres photos sont supprimées.
              </li>
              <li>
                Les journaux techniques de connexion et de sécurité sont conservés jusqu&apos;à{" "}
                <strong>douze mois</strong>, durée imposée par la réglementation.
              </li>
              <li>
                Les pièces comptables que vous nous auriez adressées dans un cadre
                contractuel sont conservées <strong>dix ans</strong>, comme l&apos;exige le
                code de commerce.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              Supprimer seulement mes données
            </h2>
            <p>
              Vous pouvez aussi effacer vos données de culture (cultures, jardin, verger et capteurs){" "}
              <strong>en gardant votre compte</strong>, pour repartir d&apos;une base
              vierge : Paramètres, rubrique Compte et sécurité, « Supprimer mes données de
              culture ».
            </p>
          </section>

          <div className="flex flex-wrap gap-3 pt-2">
            <Button asChild>
              <Link href="/parametres?rubrique=securite">
                <Trash2 className="mr-2 h-4 w-4" />
                Aller dans mes paramètres
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <a href="mailto:contact@gleba.fr?subject=Suppression%20de%20mon%20compte%20Gleba">
                <Mail className="mr-2 h-4 w-4" />
                Nous écrire
              </a>
            </Button>
            <Button variant="ghost" asChild>
              <Link href="/">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Retour à Gleba
              </Link>
            </Button>
          </div>

          <p className="border-t border-slate-100 pt-4 text-xs text-slate-500">
            Pour le détail des traitements, consultez notre{" "}
            <Link href="/confidentialite" className="underline underline-offset-2">
              politique de confidentialité
            </Link>
            .
          </p>
        </CardContent>
      </Card>
    </main>
  )
}
