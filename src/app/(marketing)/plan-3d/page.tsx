import type { Metadata } from "next";
import Link from "next/link";

import { Breadcrumb } from "@/components/seo/Breadcrumb";
import { FAQSection } from "@/components/seo/FAQSection";
import { InternalLinks } from "@/components/seo/InternalLinks";
import { Appel, Etapes, Faits, LIEN, Prose, Section, Tableau, TITRE_PAGE } from "@/components/seo/blocs";
import { FermeEn3D } from "@/components/vitrine/FermeEn3D";
import { OG_PLAN_3D, ogBase } from "@/lib/seo/og";
import { IMAGE_VISITE, LIEN_DEMO_3D } from "@/lib/vitrine/films";

export const metadata: Metadata = {
  title: "Plan de ferme et de potager en 3D, gratuit en ligne",
  description: "Visitez une ferme en 3D dans votre navigateur : faites défiler l'année, touchez une planche, voyez pousser les cultures. Puis dessinez la vôtre, gratuitement.",
  alternates: { canonical: "https://gleba.fr/plan-3d" },
  openGraph: {
    ...ogBase,
    images: [OG_PLAN_3D],
    title: "Une ferme en 3D, du semis à la récolte",
    description: "Faites défiler l'année, touchez une planche, voyez pousser les cultures. Puis dessinez votre ferme.",
    url: "https://gleba.fr/plan-3d",
    type: "website",
  },
};

const USAGES = [
  ["Où planter les tomates pour ne pas faire d'ombre aux salades ?", "Avancez jusqu'en juillet et réglez l'heure solaire, de 9 h à 15 h : l'ombre se dessine au sol. Elle est indicative, calculée pour le centre de la France, le nord en haut du plan."],
  ["Que restera-t-il sur les planches en novembre ?", "Placez le curseur sur novembre. Les planches vides se voient tout de suite, il est temps d'y prévoir un engrais vert."],
  ["Ces pommiers seront-ils trop serrés ?", "Dans l'application, avancez d'une année, puis d'une autre : chaque arbre s'élargit vers son envergure adulte."],
  ["Comment expliquer mon projet au banquier, au propriétaire, à la famille ?", "Montrez-leur la ferme en été, vue de la serre ou du verger. Un plan à plat demande de l'imagination, pas celui-ci."],
].map((cellules) => ({ cle: cellules[0], cellules }));

const FAQS = [
  { question: "Le plan de ferme en 3D est-il gratuit ?", answer: "Oui. Le plan, la vue en 3D et le suivi des cultures font partie de la formule gratuite de Gleba, sans carte bancaire." },
  { question: "Faut-il installer un logiciel ?", answer: "Non. La 3D s'affiche dans le navigateur, sur ordinateur comme sur un téléphone récent. L'appareil doit accepter WebGL 2, ce que font les navigateurs à jour." },
  { question: "Peut-on faire le plan de son potager en 3D ?", answer: "Oui. Vous dessinez les planches à plat, à leurs vraies dimensions, puis vous passez en 3D. Un potager de trois planches s'affiche aussi bien qu'une ferme." },
  { question: "Quelles plantes sont dessinées en 3D ?", answer: "Environ 250 espèces : légumes, aromatiques, fleurs, engrais verts, fruitiers, petits fruits, arbres de haie et arbres forestiers, avec plusieurs stades de croissance. Plus de 280 variétés ont aussi leur propre dessin. Une espèce absente du catalogue prend une forme simplifiée." },
  { question: "La vue montre-t-elle mes vraies cultures ?", answer: "Oui. Elle lit les cultures posées sur vos planches, avec leur date de semis ou de plantation, leur nombre de rangs et leur espacement. Vous changez une date, le dessin change." },
  { question: "Le relief du terrain est-il représenté ?", answer: "Non. Le terrain est plat dans la vue 3D. Pour une pente ou un ruissellement, il faut un outil de topographie." },
];

export default function Page() {
  return (
    <>
      <Breadcrumb items={[{ label: "Plan de ferme en 3D", href: "/plan-3d" }]} />
      <section className="px-4 pb-8 pt-6 sm:px-6 sm:pb-10 sm:pt-8">
        <div className="mx-auto grid max-w-6xl items-end gap-x-12 gap-y-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <h1 className={TITRE_PAGE}>Le plan de votre ferme, en 3D et en saison</h1>
          <p className="max-w-[56ch] text-[17px] leading-relaxed text-encre sm:text-lg">
            Voici le plan en 3D d&apos;une ferme fictive de Vendée, dessiné planche par planche dans Gleba. Faites défiler
            l&apos;année, touchez une planche, entrez dans la serre. Votre ferme ou votre potager s&apos;affiche de la même façon,
            gratuitement.
          </p>
        </div>
      </section>

      <FermeEn3D
        jourInitial={IMAGE_VISITE.jour}
        image={{ src: IMAGE_VISITE.src, alt: "Vue en 3D de la ferme de démonstration à la mi-juillet : planches de légumes, tunnel, serre et verger au milieu du bocage" }}
      />
      <div className="px-4 sm:px-6">
        <p className="mx-auto mt-3 max-w-6xl text-[15px] leading-relaxed text-ardoise">
          Ferme du Bois Joli, 23 planches et 16 arbres. Les cultures, les dates et les distances viennent du compte de démonstration. Le
          ciel et les coteaux autour sont un décor ajouté pour cette page. Vous pouvez aussi{" "}
          <Link href={LIEN_DEMO_3D} className={LIEN}>ouvrir ce plan dans l&apos;application</Link>, sans inscription.
        </p>
      </div>

      <Section titre="À quoi sert un plan de ferme en 3D ?" chapeau="Un joli dessin ne fait pas pousser les légumes. Voici pourtant quatre questions auxquelles la 3D répond mieux qu'un plan à plat.">
        <Tableau legende="Questions auxquelles répond la vue en 3D" colonnes={["Votre question", "Dans la vue 3D"]} lignes={USAGES} />
      </Section>

      <Section titre="Ce que vous voyez est votre plan de culture" fond="craie">
        <div className="grid gap-x-14 gap-y-8 lg:grid-cols-2">
          <Prose>
            <p>
              La vue en 3D ne se dessine pas à part. Elle lit le plan que vous tenez déjà&nbsp;: la longueur des planches, le nombre de
              rangs, l&apos;espacement, la date de plantation. Une tomate plantée le 4 mai a, au 14 juillet, la taille de ses dix
              semaines.
            </p>
            <p>
              C&apos;est ce qui la distingue d&apos;un logiciel de paysage. Vous ne posez pas des plantes en plastique sur une pelouse,
              vous regardez votre saison avancer. Si vous décalez un semis de deux semaines, les rangs rapetissent.
            </p>
          </Prose>
          <Prose>
            <p>
              Les arbres suivent la même règle. Ils perdent leurs feuilles, fleurissent et portent leurs fruits au fil des saisons,
              et ils grandissent d&apos;une année sur l&apos;autre. Six fruitiers courants ont leur propre calendrier, les autres
              suivent une saison moyenne, et la période de récolte saisie pour la variété l&apos;emporte.
            </p>
            <p>
              Tout part du <Link href="/plan-de-ferme">plan à plat</Link>, où l&apos;on travaille&nbsp;: c&apos;est là qu&apos;on trace,
              qu&apos;on mesure et qu&apos;on corrige. La 3D sert à vérifier, à montrer, et à se projeter en janvier.
            </p>
          </Prose>
        </div>
      </Section>

      <Section titre="Ce que la vue 3D sait montrer">
        <Faits
          items={[
            { title: "N'importe quelle date", description: "Dans l'application, une frise aux couleurs des saisons parcourt l'année : touchez un mois, ou lancez la lecture, semaine par semaine. Les cultures apparaissent, poussent et disparaissent. En remontant le temps, vous retrouvez aussi les cultures terminées dont les dates sont notées." },
            { title: "Le soleil et les ombres", description: "Réglez l'heure : la hauteur du soleil dépend du jour de l'année. On voit ce que la serre ou la haie cache à dix heures." },
            { title: "Environ 250 espèces", description: "Du radis au châtaignier, avec le port, le feuillage et les fruits de chacune, stade après stade." },
            { title: "Toute l'installation", description: "Serres, tunnels, haies, mares, chemins et bâtiments prennent leur volume à l'endroit où vous les avez dessinés. Touchez une serre ou un bâtiment, il s'ouvre en coupe. Les meubles des bâtiments sont un décor." },
            { title: "La fiche de la planche", description: "Touchez une planche pour lire ses cultures, ses dates et ce qui la suit. Si deux cultures y sont voisines, la fiche estime le jour où leurs feuillages se toucheront." },
            { title: "Les planches qui ont soif", description: "Dans l'application, avec la formule Complet, la terre d'une planche pâlit puis se fend quand elle manque d'eau, et les litres à apporter s'affichent au-dessus. Le calcul vaut pour le jour même, sans les arbres." },
            { title: "Le téléphone aussi", description: "Un doigt pour tourner autour de la ferme, deux pour s'approcher." },
          ]}
        />
      </Section>

      <Section titre="Passer votre ferme en 3D" fond="craie">
        <Etapes
          items={[
            { title: "Situez votre terrain", description: "Cherchez votre parcelle au cadastre par commune, section et numéro, ou centrez la carte sur votre position avec le téléphone. La photo aérienne sert de fond." },
            { title: "Dessinez les planches et les arbres", description: "Saisissez les vraies mesures. Une planche se duplique en un geste. Un pommier aussi : ses copies s'alignent à côté, jusqu'à dix à la fois." },
            { title: "Posez les cultures", description: "Espèce, variété, date : les espacements sont proposés et se corrigent." },
            { title: "Ouvrez la vue 3D", description: "Elle est prête. Avancez la date pour voir votre mois de juillet." },
          ]}
        />
        <p className="mt-9 max-w-[68ch] text-[17px] leading-relaxed text-ardoise">
          La 3D ne calcule ni le relief ni l&apos;écoulement de l&apos;eau, et elle ne prévoit pas la récolte. Elle demande un appareil
          assez récent&nbsp;; sinon, le plan à plat reste disponible. Sur un même plan, les planches se placent dans un carré de
          200 mètres de côté.
        </p>
      </Section>

      <InternalLinks currentPath="/plan-3d" />
      <FAQSection faqs={FAQS} />
      <Appel
        titre="Dessinez la vôtre"
        texte="Quatre planches suffisent pour commencer. Le plan, la vue en 3D et le carnet de culture sont gratuits."
        second={{ href: LIEN_DEMO_3D, libelle: "Ouvrir la ferme de démonstration" }}
      />
    </>
  );
}
