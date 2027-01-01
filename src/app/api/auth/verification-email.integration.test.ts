/** PostgreSQL jetable. Aucun message ne quitte le processus, y compris les notifications admin. */
import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { estBaseTestJetable } from '@/lib/__tests__/helpers/base-test-jetable'
import db from '@/lib/prisma'
import { POST as inscription } from './register/route'
import { POST as renvoi } from './resend-verify/route'
import { POST as oubli } from './forgot-password/route'
import { GET as verifier, HEAD } from './verify/route'

const courrier = vi.hoisted(() => ({ envoyer: vi.fn(), limite: vi.fn() }))
vi.mock('@/lib/auth-utils', () => ({ hashPassword: async () => 'empreinte-fictive' }))
vi.mock('@/lib/rate-limit', () => ({ getClientIP: () => '127.0.0.1', checkRateLimit: courrier.limite }))
vi.mock('@/lib/mail', () => ({
  sendMail: courrier.envoyer,
  verifyEmailEmail: (_nom: string, jeton: string) => ({ subject: 'activation', html: jeton }),
  newUserNotificationEmail: () => ({ subject: 'notification', html: '' }),
  welcomeEmail: () => ({ subject: 'bienvenue', html: '' }),
  passwordResetEmail: (_nom: string, jeton: string) => ({ subject: 'oubli', html: jeton }),
}))

function post(route: string, email: string, donnees: object = {}) {
  return new NextRequest('http://localhost/api/auth/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, ...donnees }),
  })
}
async function activation(jeton: string) {
  const r = await verifier(new NextRequest(`http://localhost/api/auth/verify?token=${jeton}`))
  expect(r.status).toBe(307)
  const cible = new URL(r.headers.get('location')!)
  expect(cible.pathname).toBe('/login')
  return cible.searchParams.get('verify')
}

const active = estBaseTestJetable(process.env.DATABASE_URL, process.env.TEST_DATABASE_URL)
describe.skipIf(!active)('inscription et récupération du compte', () => {
  let email: string
  const inscrire = () => inscription(post('register', email.toUpperCase(), { password: randomUUID() }))
  const compte = () => db.user.findUniqueOrThrow({ where: { email } })
  beforeEach(() => {
    email = `${randomUUID()}@example.invalid`
    courrier.envoyer.mockReset().mockResolvedValue(undefined)
    courrier.limite.mockReset()
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    await db.user.deleteMany({ where: { email } })
  })
  afterAll(async () => { await db.$disconnect() })

  it('un renvoi remplace le lien, HEAD le laisse intact et une seule activation envoie la bienvenue', async () => {
    const creation = await inscrire()
    expect(creation.status).toBe(201)
    const corps = await creation.json()
    expect(corps).toMatchObject({ needsVerification: true, emailEnvoye: true, user: { email } })
    const premier = (await compte()).emailVerifyToken!
    expect(premier).toBeTruthy()
    expect(JSON.stringify(corps)).not.toContain(premier)
    expect(courrier.envoyer).toHaveBeenCalledWith({ to: email, subject: 'activation', html: premier })
    const reponse = await renvoi(post('resend-verify', email))
    expect(reponse.status).toBe(200)
    expect(await reponse.json()).toMatchObject({ emailEnvoye: true })
    const second = (await compte()).emailVerifyToken!
    expect(second).toBeTruthy()
    expect(second).not.toBe(premier)
    expect(courrier.envoyer).toHaveBeenLastCalledWith({ to: email, subject: 'activation', html: second })
    const bienvenues = () => courrier.envoyer.mock.calls.filter(([mail]) => mail.subject === 'bienvenue')
    expect(await activation(premier)).toBe('invalid')
    expect(HEAD().status).toBe(200)
    expect(await compte()).toMatchObject({ emailVerified: false, emailVerifyToken: second })
    expect(bienvenues()).toHaveLength(0)
    expect(await activation(second)).toBe('success')
    expect(await compte()).toMatchObject({ emailVerified: true, emailVerifyToken: null, emailVerifyExpires: null })
    expect(await activation(second)).toBe('invalid')
    expect(bienvenues()).toMatchObject([[{ to: email }]])
  })

  it('un lien expiré ne valide pas le compte', async () => {
    const jeton = randomUUID()
    await db.user.create({ data: { email, emailVerified: false, emailVerifyToken: jeton, emailVerifyExpires: new Date(0) } })
    expect(await activation(jeton)).toBe('expired')
    expect((await compte()).emailVerified).toBe(false)
    expect(courrier.envoyer).not.toHaveBeenCalled()
  })

  it('en cas de refus du destinataire, conserve le compte et signale aussi l’échec du renvoi', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const refus = { responseCode: 550 }
    courrier.envoyer.mockRejectedValueOnce(refus)
    const creation = await inscrire()
    const echec = { emailEnvoye: false, emailEchec: 'adresse_refusee' }
    expect(creation.status).toBe(201)
    expect(await creation.json()).toMatchObject(echec)
    courrier.envoyer.mockRejectedValueOnce(refus)
    const r = await renvoi(post('resend-verify', email))
    expect(r.status).toBe(502)
    expect(await r.json()).toMatchObject(echec)
    expect((await compte()).emailVerified).toBe(false)
  })

  it('mot de passe oublié : réponse identique pour une adresse inconnue, désactivée ou active', async () => {
    const demander = async () => {
      const r = await oubli(post('forgot-password', email.toUpperCase()))
      expect(r.status).toBe(200)
      return r.json()
    }
    const inconnu = await demander()
    expect(inconnu).toMatchObject({ ok: true })
    await db.user.create({ data: { email, active: false } })
    expect(await demander()).toEqual(inconnu)
    expect((await compte()).resetPasswordToken).toBeNull()
    expect(courrier.envoyer).not.toHaveBeenCalled()
    await db.user.update({ where: { email }, data: { active: true } })
    expect(await demander()).toEqual(inconnu)
    const jeton = (await compte()).resetPasswordToken
    expect(jeton).toBeTruthy()
    expect(courrier.envoyer).toHaveBeenCalledExactlyOnceWith({ to: email, subject: 'oubli', html: jeton })
  })

  it('une limitation de débit interrompt l’inscription avant toute création', async () => {
    courrier.limite.mockReturnValueOnce(new Response(null, { status: 429 }))
    expect((await inscrire()).status).toBe(429)
    expect(await db.user.count({ where: { email } })).toBe(0)
    expect(courrier.envoyer).not.toHaveBeenCalled()
  })
})
