/** @type {import('next').NextConfig} */
const nextConfig = {
  // Output standalone pour Docker
  output: 'standalone',

  // Générer les pages en série et limiter le cache natif du compilateur.
  // GLEBA_TURBOPACK_CACHE_DEV=0 : désactive le cache disque de Turbopack en next dev
  // (.next/dev/cache/turbopack, actif par défaut en 16.2). Réservé au banc pour l'essai A/B
  // de la panique turbo-tasks-backend (aggregation_update.rs) ; sans la variable, rien ne change.
  experimental: {
    cpus: 1,
    // Next 16.4 garde un cache disque des constructions et suit toutes leurs dépendances en
    // mémoire. L'image repart de zéro à chaque fois et ne relit jamais ce cache, qui poussait
    // la compilation au-delà du plafond mémoire du constructeur. Il remplace la borne
    // `turbopackMemoryLimit`, que cette version ne connaît plus et ignorait.
    turbopackFileSystemCacheForBuild: false,
    ...(process.env.GLEBA_TURBOPACK_CACHE_DEV === '0' ? { turbopackFileSystemCacheForDev: false } : {}),
  },

  // Docker vérifie les types avant la compilation pour libérer toute la mémoire
  // du vérificateur. Les autres builds gardent la vérification Next habituelle.
  typescript: {
    ignoreBuildErrors: process.env.GLEBA_TYPECHECK_PREALABLE === '1',
  },

  // Sur téléphone, le bouton flottant de Next recouvre la première entrée
  // du menu pendant les parcours locaux et leur recette par USB.
  ...(process.env.GLEBA_PARCOURS_ID ? { devIndicators: false } : {}),

  // Bancs en worktree : autoriser explicitement les dépendances liées hors
  // du répertoire du projet. Sans cette variable, garder la racine Next usuelle.
  ...(process.env.GLEBA_TURBOPACK_ROOT ? { turbopack: { root: process.env.GLEBA_TURBOPACK_ROOT } } : {}),

  // Bug PDFKit (audit 2026-05-14) : Next.js standalone ne trace pas les .afm
  // car PDFKit les charge via fs.readFileSync dynamique non détectable par
  // le bundler. Sans ça, tous nos exports PDF crashent avec
  // `ENOENT: no such file or directory, open '/ROOT/node_modules/pdfkit/js/data/Helvetica.afm'`
  // (registre phyto, factures, calendrier verger, dossier campagne, étiquettes QR).
  outputFileTracingIncludes: {
    // Les procédures privées du support sont des ressources lues par le serveur.
    // Le glob vide reste compatible avec le clone public sans assistant.
    '/api/chat': ['./src/lib/chat/support-skills/**/*.md'],
    '/**': [
      './node_modules/pdfkit/js/data/*.afm',
      './node_modules/pdfkit/js/data/*.trie',
    ],
  },

  // Ne pas bundler pdfkit côté serveur : il utilise __dirname pour résoudre
  // ses .afm, et Turbopack le remplace par un placeholder `/ROOT/...` qui
  // n'existe pas au runtime. En externe, le require() natif fonctionne.
  serverExternalPackages: ['pdfkit', 'qrcode'],

  // Vue 3D du jardin (react-three-fiber) : ces paquets sont livrés en ESM
  // non transpilé ; on les transpile pour un build standalone fiable. Ils ne
  // sont chargés que côté client (dynamic import ssr:false), donc sans impact
  // sur le poids des autres pages.
  transpilePackages: ['three', '@react-three/fiber', '@react-three/drei'],

  // Optimisations
  poweredByHeader: false,

  // Configuration des images
  images: {
    remotePatterns: [],
  },

  // PROMPT 21 — Convention REST unifiée : tous les chemins anciens sont
  // redirigés en 301 (permanent) vers leur nouvelle URL `/maraichage/*`
  // ou `/verger/*`. Les routes physiques ont été déplacées, ces redirects
  // assurent la compat des bookmarks, partages de liens existants et tout
  // lien interne du codebase pas encore migré.
  async redirects() {
    return [
      // Roadmap GitHub historique → Community Voice (roadmap communautaire)
      { source: '/roadmap', destination: '/communaute?tab=roadmap', permanent: true },
      // La carte de l'éleveur est devenue un onglet d'Élevage (2026-12-30). Provisoire : `/jardin/carte` reste une page.
      { source: '/jardin/carte', has: [{ type: 'query', key: 'usage', value: 'elevage' }], destination: '/elevage?tab=carte', permanent: false },
      // Cluster SEO jardin fusionné dans la page potager.
      { source: '/logiciel-jardin', destination: '/logiciel-potager', permanent: true },
      // Première image de partage, remplacée le 2026-12-30 : les anciens partages la demandent encore.
      { source: '/og-image.png', destination: '/og-logiciel-micro-ferme.jpg', permanent: true },
      { source: '/og-gleba.jpg', destination: '/og-logiciel-micro-ferme.jpg', permanent: true },
      // Premier film, remplacé le 2026-12-25 : ses fichiers sont connus des moteurs et des partages.
      ...['mp4', 'webp', 'jpg', 'fr.vtt'].map((type) => ({
        source: `/videos/un-matin-a-la-ferme.${type}`, destination: `/videos/une-journee-a-la-ferme.${type}`, permanent: true,
      })),
      // Maraîchage
      { source: '/cultures', destination: '/maraichage/cultures', permanent: true },
      { source: '/cultures/:path*', destination: '/maraichage/cultures/:path*', permanent: true },
      { source: '/planches', destination: '/maraichage/planches', permanent: true },
      { source: '/planches/:path*', destination: '/maraichage/planches/:path*', permanent: true },
      { source: '/rotations', destination: '/maraichage/rotations', permanent: true },
      { source: '/rotations/:path*', destination: '/maraichage/rotations/:path*', permanent: true },
      { source: '/itps', destination: '/maraichage/itps', permanent: true },
      { source: '/itps/:path*', destination: '/maraichage/itps/:path*', permanent: true },
      { source: '/stocks', destination: '/maraichage/stocks', permanent: true },
      { source: '/stocks/:path*', destination: '/maraichage/stocks/:path*', permanent: true },
      { source: '/recoltes', destination: '/maraichage/recoltes', permanent: true },
      { source: '/recoltes/:path*', destination: '/maraichage/recoltes/:path*', permanent: true },
      { source: '/especes', destination: '/maraichage/especes', permanent: true },
      { source: '/especes/:path*', destination: '/maraichage/especes/:path*', permanent: true },
      { source: '/associations', destination: '/maraichage/associations', permanent: true },
      { source: '/associations/:path*', destination: '/maraichage/associations/:path*', permanent: true },
      { source: '/planification', destination: '/maraichage/planification', permanent: true },
      { source: '/planification/:path*', destination: '/maraichage/planification/:path*', permanent: true },

      // Verger
      { source: '/arbres', destination: '/verger', permanent: true },
      { source: '/arbres/:path*', destination: '/verger/:path*', permanent: true },
    ]
  },
}

export default nextConfig
