import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  test: {
    environment: 'node',
    // Les essais multi-fuseaux modifient process.env.TZ pendant le test.
    // Les workers threads de Node ne répercutent pas ce changement sur Date.
    pool: 'forks',
    globals: false,
    include: ['src/**/*.test.ts'],
    // Mêmes messages de validation qu'en production (français).
    setupFiles: ['./src/lib/validations/zod-fr.ts', './src/lib/__tests__/minuteries-ecran.ts'],
    server: {
      deps: {
        // Laisser Vite traiter next-auth pour que l'alias `next/server`
        // ci-dessous s'applique (Node seul ne résout pas cet export).
        inline: ['next-auth'],
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // Même jeu d'icônes que l'application (`paths` de tsconfig.json) : une icône
      // absente de lucide-react faisait échouer le rendu dans les tests seulement.
      'lucide-react': path.resolve(__dirname, './src/lib/phosphor-icons.ts'),
      // Vite ne suit pas l'export conditionnel `next/server` utilisé par
      // next-auth ; nécessaire pour importer @/lib/auth dans un test.
      'next/server': path.resolve(__dirname, './node_modules/next/server.js'),
    },
  },
})
