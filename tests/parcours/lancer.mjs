/**
 * Depuis un clone de test, node tests/parcours/lancer.mjs [rapide|tous|manuel|…] [--preuves] [--webkit].
 * Aucun serveur, cookie, compte ou identifiant de base n'est fourni par l'appelant.
 */
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { groupesParcours, verifierBanc, verifierProjet } from './garde.mjs'
import { relayerAvecCoupure } from './coupure.mjs'

const ici = import.meta.dirname
const racine = resolve(ici, '../..')
const groupes = groupesParcours(readdirSync(ici))
const args = process.argv.slice(2)
const modesCoupure = new Map([
  ['--coupure', 'pesee'], ['--coupure-vente', 'vente'],
  ['--coupure-reglement', 'reglement'], ['--coupure-solde', 'solde'],
])
const incidents = args.filter(a => modesCoupure.has(a))
if (incidents.length > 1) throw new Error('Choisissez une seule coupure par essai.')
const coupure = modesCoupure.get(incidents[0])
const webkit = args.includes('--webkit')
const [choix = 'rapide', surplus] = args.filter(a => !modesCoupure.has(a) && !['--preuves', '--webkit'].includes(a))
const modes = [...groupes, 'tous', 'manuel']
if (surplus !== undefined || !modes.includes(choix)) throw new Error('Parcours attendus : ' + modes.join(', '))
if (choix === 'manuel' && (args.includes('--preuves') || webkit)) throw new Error('Les options --preuves et --webkit concernent uniquement les parcours Playwright.')
if (choix !== 'manuel' && coupure) throw new Error('Les simulations de coupure nécessitent le mode manuel.')
verifierProjet(racine)
process.umask(0o077)

const id = randomBytes(8).toString('hex')
const base = 'gleba_parcours_qa_' + id
const mot = randomBytes(24).toString('hex')
const secret = randomBytes(32).toString('hex')
const appareil = mkdtempSync(join(ici, '.banc-'))
const nom = 'gleba-parcours-' + id
let dossierAcces
let conteneur = false
let enfant
let interruption = false
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    interruption = true
    enfant?.kill('SIGTERM')
  })
}

function docker(args, attendre = false) {
  const r = spawnSync('docker', args, { encoding: 'utf8', env: { ...process.env, POSTGRES_PASSWORD: mot }, timeout: 120_000 })
  if (attendre) return r.status === 0
  if (r.status !== 0) throw new Error(`Docker ${args[0]} indisponible. ${r.error?.message ?? r.stderr.replaceAll(mot, '…').slice(-400)}`)
  return r.stdout.trim()
}

async function portLibre() {
  const socket = createServer()
  await new Promise((ok, non) => socket.once('error', non).listen(0, '127.0.0.1', ok))
  const port = socket.address().port
  await new Promise(ok => socket.close(ok))
  return port
}

const next = join(racine, 'node_modules/next/dist/bin/next')

async function executer(module, args, env, cwd) {
  if (interruption) throw new Error('Essai interrompu')
  await new Promise((ok, non) => {
    // « migrate status » rend le bilan. Éviter la liste de plusieurs
    // centaines de migrations à chaque passage, garder les erreurs.
    const stdio = args[0] === 'migrate' && args[1] === 'deploy' ? ['ignore', 'ignore', 'inherit'] : 'inherit'
    enfant = spawn(process.execPath, [module, ...args], { cwd, env, stdio })
    enfant.once('error', non)
    enfant.once('close', (code, signal) => {
      enfant = undefined
      if ((code === 0 && !interruption) || (module === next && interruption)) ok()
      else non(new Error(`Échec de ${args[0]} (${signal ?? code}).`))
    })
  })
}

async function servir(env) {
  dossierAcces = mkdtempSync(join(tmpdir(), 'gleba-acces-'))
  const fichier = join(dossierAcces, 'comptes')
  await executer(join(racine, 'node_modules/tsx/dist/cli.mjs'), [join(ici, 'manuel.ts')], {
    ...env, GLEBA_PARCOURS_ACCES: fichier,
  }, racine)
  const url = verifierBanc(env)
  const portNext = coupure ? await portLibre() : Number(url.port)
  const signaler = () => console.log({
    vente: 'Première vente enregistrée. Réponse remplacée par une erreur 504. Vérifiez le lot.',
    pesee: 'Première pesée enregistrée. Réponse coupée. Reprenez la même pesée.',
    reglement: 'Premier règlement enregistré. Confirmation interrompue. Vérifiez le versement.',
    solde: 'Règlement confirmé. Lecture du solde interrompue par une erreur 504. Relisez la pièce.',
  }[coupure])
  const fermer = coupure ? await relayerAvecCoupure(url, portNext, signaler, coupure) : null
  if (coupure) console.log('Coupure unique activée. Utilisez uniquement l’adresse de connexion indiquée ci-dessous.')
  console.log(`Banc local pendant une heure. Arrêt et suppression avec Ctrl+C.
Connexion sur ${url.origin}/login
Comptes temporaires à lire dans ${fichier}
Android USB depuis cet ordinateur avec adb reverse tcp:${url.port} tcp:${url.port}`)
  const fin = setTimeout(() => {
    interruption = true
    enfant?.kill('SIGTERM')
  }, 60 * 60 * 1000)
  try {
    await executer(next, ['dev', '--turbopack', '--hostname', '127.0.0.1', '--port', String(portNext)], {
      ...env, NODE_ENV: 'development', NODE_OPTIONS: `--max-old-space-size=1250 --require="${join(ici, 'meteo.cjs')}"`,
    }, appareil)
  } finally {
    clearTimeout(fin)
    fermer?.()
  }
}

try {
  // Copie limitée à l'application pour que Next ne lise ni ne modifie les
  // caches, les fichiers de configuration ou les uploads de la copie source.
  for (const chemin of ['src', 'public', 'data', 'package.json', 'tsconfig.json', 'postcss.config.mjs', 'tailwind.config.ts', 'next.config.mjs']) {
    cpSync(join(racine, chemin), join(appareil, chemin), {
      recursive: true,
      filter: cheminSource => cheminSource !== join(racine, 'public/uploads'),
    })
  }

  docker(['run', '--detach', '--rm', '--name', nom, '--publish', '127.0.0.1::5432',
    '--cpus', '1', '--memory', '420m', '--memory-swap', '420m', '--pids-limit', '160',
    '--env', 'POSTGRES_PASSWORD', '--env', 'POSTGRES_DB=' + base, '--log-driver', 'none', 'postgis/postgis:16-3.4-alpine',
    'postgres', '-c', 'shared_buffers=48MB', '-c', 'max_connections=30'])
  conteneur = true
  const adresse = docker(['port', nom, '5432/tcp'])
  if (!/^127\.0\.0\.1:\d+$/.test(adresse)) throw new Error('Base non locale.')
  const url = `http://127.0.0.1:${await portLibre()}`
  // Liste blanche. Ni le fichier .env, ni les secrets de la session ou de la CI
  // ne sont hérités par Prisma, Next et les processus de test.
  const env = {
    PATH: process.env.PATH, HOME: process.env.HOME, CI: process.env.CI,
    PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
    TZ: 'Europe/Paris', NEXT_TELEMETRY_DISABLED: '1', RAYON_NUM_THREADS: '2',
    GLEBA_TURBOPACK_CACHE_DEV: '0', GLEBA_TURBOPACK_ROOT: racine,
    GLEBA_ABONNEMENTS_ACTIFS: 'false', NOTIF_ENABLED: 'false',
    DATABASE_URL: `postgresql://postgres:${mot}@${adresse}/${base}?connection_limit=5`,
    NEXTAUTH_SECRET: secret, AUTH_SECRET: secret, AUTH_TRUST_HOST: 'true',
    NEXTAUTH_URL: url, AUTH_URL: url, NEXT_PUBLIC_APP_URL: url,
    GLEBA_PARCOURS_URL: url, GLEBA_PARCOURS_ID: id, GLEBA_PARCOURS_COPIE: appareil,
  }
  verifierBanc(env)
  const limite = Date.now() + 60_000
  while (!docker(['exec', nom, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', base], true)) {
    if (interruption || Date.now() > limite) throw new Error('Base indisponible.')
    await pause(500)
  }
  const prisma = join(racine, 'node_modules/prisma/build/index.js')
  await executer(prisma, ['migrate', 'deploy'], env, racine)
  await executer(prisma, ['migrate', 'status'], env, racine)
  if (args.includes('--preuves')) {
    env.GLEBA_PARCOURS_PREUVES = mkdtempSync(join(tmpdir(), 'gleba-preuves-'))
    console.log('Preuves locales de données fictives dans', env.GLEBA_PARCOURS_PREUVES)
  }
  if (choix === 'manuel') {
    await servir(env)
  } else {
    const moteur = webkit ? 'webkit' : 'chromium'
    console.log('Navigateur', moteur)
    for (const groupe of choix === 'tous' ? groupes : [choix]) {
      console.log('Parcours', groupe)
      await executer(join(ici, 'node_modules/@playwright/test/cli.js'), ['test', '(^|/)' + groupe + '\\.spec\\.ts$'], {
        ...env, GLEBA_PARCOURS_GROUPE: groupe, GLEBA_PARCOURS_MOTEUR: moteur,
        // Des installations locales de WebKit fournissent les bibliothèques
        // au navigateur sans les inscrire dans le cache système de ldconfig.
        PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS: process.env.PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS,
      }, ici)
    }
  }
} finally {
  try {
    if (dossierAcces) rmSync(dossierAcces, { recursive: true, force: true })
    rmSync(appareil, { recursive: true, force: true, maxRetries: 3 })
  } finally {
    if (conteneur) docker(['rm', '-fv', nom])
  }
}
