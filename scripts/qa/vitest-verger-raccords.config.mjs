import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '')

const include = ['src/lib/verger/__tests__/raccords.integration.test.ts']
// Dans un assemblage avec assistant, le lanceur doit signaler un test manquant.
const testAssistant = 'src/lib/chat/executor-verger.raccords.test.ts'
if (existsSync(root + '/src/lib/chat/executor-verger.ts') || existsSync(root + '/' + testAssistant)) {
  include.push(testAssistant)
}

const config = {
  root,
  test: {
    environment: 'node',
    include,
    setupFiles: ['./src/lib/validations/zod-fr.ts', './src/lib/__tests__/minuteries-ecran.ts', './scripts/tests-integration-setup.ts'],
    maxWorkers: 1,
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
  resolve: { alias: { '@': root + '/src', 'next/server': root + '/node_modules/next/server.js' } },
}

export default config
