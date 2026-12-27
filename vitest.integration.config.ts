import { defineConfig } from 'vitest/config'
import base from './vitest.config'

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    // Globs : les fichiers privés absents du dépôt public ne sont pas requis.
    include: ['src/**/*.integration.test.ts', 'src/**/integration.test.ts', 'src/**/*.postgres.test.ts'],
    // Avec les messages de validation en français de la configuration de base.
    setupFiles: [...(base.test?.setupFiles ?? []), './scripts/tests-integration-setup.ts'],
    pool: 'threads',
    // Un fichier à la fois : les suites partagent la même base PostgreSQL.
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})
