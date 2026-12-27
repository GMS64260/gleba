import type { Metadata } from "next";
import Link from "next/link";
import { BusinessLanding } from "@/components/seo/BusinessLanding";
import { LIEN, Tableau } from "@/components/seo/blocs";
import { ogBase } from "@/lib/seo/og";

export const metadata: Metadata = {
  title: "Logiciel de potager : plan, semis et récoltes",
  description: "Dessinez votre potager à l'échelle, voyez-le en 3D et sachez quoi semer ce mois-ci. Un plan d'exemple sur quatre planches, et un logiciel gratuit.",
  alternates: { canonical: "https://gleba.fr/logiciel-potager" },
  openGraph: { ...ogBase, title: "Logiciel de potager gratuit : plan, 3D, semis et récoltes", description: "Dessinez vos planches, voyez-les en 3D et sachez quoi semer ce mois-ci.", url: "https://gleba.fr/logiciel-potager", type: "article" },
};

/** Quatre planches de 8 m × 1,20 m ; plants : ⌊800 / espacement⌋ × rangs. */
const POTAGER = [
  ["Planche 1", "Tomates, plantées en mai", "32 plants : 2 rangs, 50 cm", "Mâche en septembre"],
  ["Planche 2", "Haricots verts, semés de mi-avril à mi-mai", "400 graines : 4 rangs, 8 cm", "Épinards fin août"],
  ["Planche 3", "Carottes, semées de début à mi-avril", "800 graines : 5 rangs, 5 cm", "Laitues fin août"],
  ["Planche 4", "Courgettes, de mai à mi-juillet", "8 pieds : 1 rang, 1 mètre", "Engrais vert d'hiver"],
].map((cellules) => ({ cle: cellules[0], cellules }));

export default function Page() {
  return (
    <BusinessLanding
      breadcrumb="Logiciel de potager"
      currentPath="/logiciel-potager"
      title="Logiciel de potager : plan, semis et récoltes"
      introduction={
        <>
          <p>
            Dessiner son potager, savoir quoi semer ce mois-ci, se rappeler où étaient les tomates l&apos;an dernier&nbsp;: voilà ce
            qu&apos;on demande à un logiciel de potager. Gleba le fait gratuitement, sur ordinateur et sur téléphone.
          </p>
          <p>
            Il est né pour de petites fermes. Un jardin de quatre planches y tient à l&apos;aise, et le plan se regarde aussi{" "}
            <Link href="/plan-3d" className={LIEN}>en 3D</Link>.
          </p>
        </>
      }
      screenshot={{ src: "/screenshots/vitrine-plan-planche-bureau.webp", alt: "Planche de tomates ouverte sur le plan du potager dans Gleba, avec son besoin en eau et ses cultures de la saison", caption: "Une planche ouverte sur le plan : l'eau qui manque, le dernier arrosage et les cultures de la saison. Le conseil d'arrosage fait partie de la formule Complet.", width: 1920, height: 1200 }}
      sections={[
        {
          titre: "Un plan de potager pour commencer",
          chapeau: "Quatre planches de 8 mètres sur 1,20 mètre : moins de quarante mètres carrés cultivés, et une rotation déjà prête.",
          mise: "large",
          contenu: (
            <Tableau
              legende="Plan de potager d'exemple sur quatre planches"
              colonnes={["Planche", "Au printemps", "Quantité", "Ensuite"]}
              lignes={POTAGER}
              note={
                <>
                  L&apos;année suivante, chaque culture avance d&apos;une planche&nbsp;: quatre familles, quatre ans avant de revenir au même
                  endroit. Le <Link href="/rotation-cultures-maraichage" className={LIEN}>tableau des rotations</Link> donne le délai de chaque légume.
                </>
              }
            />
          ),
        },
        {
          titre: "Dessiner un plan qui servira vraiment",
          contenu: (
            <>
              <p>
                Mesurez d&apos;abord ce qui ne bouge pas&nbsp;: la maison, les arbres, le point d&apos;eau. Notez où l&apos;ombre tombe en
                avril à dix heures. Placez ensuite des planches que vous pouvez atteindre des deux côtés, entre 80 centimètres et
                1,20 mètre de large, avec des allées de 40 à 50 centimètres pour marcher, et au moins une de 80 à 90
                centimètres pour la brouette.
              </p>
              <p>
                Donnez-leur toutes la même longueur si le terrain le permet. Vos filets et vos voiles serviront partout, et les
                rotations deviennent simples.
              </p>
            </>
          ),
        },
      ]}
      capabilitiesTitle="Votre potager dans Gleba"
      capabilities={[
        { title: "Le plan à l'échelle", description: "Dessinez les planches à leur vraie taille, sur la photo aérienne ou sur une photo de votre jardin." },
        { title: "La vue en 3D", description: "Les légumes poussent avec la date, et un curseur règle l'heure solaire, de 9 h à 15 h : avancez jusqu'en juillet pour voir si les tomates feront de l'ombre aux carottes." },
        { title: "Quoi semer ce mois-ci", description: <>Le calendrier de l&apos;application liste les semis des trois semaines à venir, et les dates de vos cultures se calent sur votre code postal. Le <Link href="/calendrier-semis" className={LIEN}>calendrier des semis</Link> est aussi en libre accès.</> },
        { title: "Les voisinages", description: "Gleba signale deux cultures réputées gênantes côte à côte, et celles qui s'entendent bien." },
        { title: "La lune, si vous y tenez", description: "Les prochains jours racine, feuille, fleur et fruit s'affichent au-dessus du calendrier. À suivre ou à ignorer." },
        { title: "Les récoltes", description: "Pesez ou comptez : à l'automne, vous saurez quelle planche a nourri la maison." },
      ]}
      workflowTitle="Votre premier plan en trois étapes"
      workflow={[
        { title: "Situer le jardin", description: "Cherchez votre commune, puis votre parcelle. La photo aérienne sert de fond, et le code postal règle la zone climatique." },
        { title: "Tracer les planches", description: "Tracez-en une, corrigez ses mesures au centimètre, puis dupliquez-la." },
        { title: "Choisir les légumes", description: "Posez trois ou quatre cultures. Le semis paraît dans la liste du jour quand sa date arrive, et Gleba calcule les plants dès que rangs et espacement sont connus." },
      ]}
      limits="Il ne compose pas le potager à votre place et ne garantit ni date ni récolte. En 3D, la maison du voisin ne fait d'ombre que si vous la dessinez sur le plan, et les bâtiments y ont une hauteur fixe : c'est un repère, pas une mesure."
      appel={{ titre: "Dessinez votre première planche", texte: "Quelques minutes suffisent, et elle vous attendra l'année prochaine avec son histoire." }}
      faqs={[
        { question: "Existe-t-il un logiciel de potager gratuit ?", answer: "Oui. Dans Gleba, le plan, la vue 3D, le calendrier, les cultures et les récoltes sont gratuits, sans carte bancaire. La météo et l'assistant IA font partie d'une formule payante." },
        { question: "Peut-on faire un plan de potager en 3D ?", answer: "Oui. Vous dessinez le plan à plat, et la vue 3D le montre avec les légumes et les arbres à la taille qu'ils ont à la date choisie." },
        { question: "Faut-il être professionnel pour utiliser Gleba ?", answer: "Non. L'outil est pensé pour les petites fermes, avec des mots de fermier, mais rien n'empêche un jardinier de s'en servir pour quelques planches." },
        { question: "Quelle largeur donner à une planche de potager ?", answer: "Entre 80 centimètres et 1,20 mètre, pour atteindre le milieu des deux côtés sans marcher sur la terre. Prévoyez 40 à 50 centimètres d'allée pour marcher, 80 à 90 pour une brouette." },
        { question: "Le calendrier tient-il compte de ma région ?", answer: "Oui. À la création d'une culture, les dates sont décalées selon la zone climatique tirée de votre code postal, et vous pouvez les avancer ou les retarder. L'outre-mer a ses propres itinéraires." },
      ]}
    />
  );
}
