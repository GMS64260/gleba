/**
 * Création rejouable, côté serveur (l'écran pose la clé : `creation-cliente.ts`).
 *
 * `export const POST = creationRejouable(creer)` : avec une clé déjà vue, la
 * route rend sa première réponse sans rien créer. Sans clé (assistant, API,
 * scripts), rien ne change. À poser sur toute route où un second envoi
 * compterait deux fois ; celles qui comparent déjà leur propre clé (règlements,
 * commandes, documents, transformations, tournée) s'en passent.
 *
 * La trace vit vingt-quatre heures dans `GenericCache`, au nom de
 * l'exploitation ; elle part avec ses données (`oublierCreations`,
 * `creation-traces.ts`).
 */
import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'

import { requireAuthApi } from '@/lib/auth-utils'
import { CODE_ENVOI_ANNULE, DEJA_ENREGISTRE, ENTETE_CLE_CREATION, ENTETE_CREATION_EN_COURS, ENTETE_DEJA_CREE } from '@/lib/creation-cliente'
import prisma from '@/lib/prisma'
import { DUREE_REPRISE_MS } from '@/lib/recolte/reprise-pesee'

import { prefixeCreations } from './creation-traces'

const FORME_CLE = /^[0-9a-z-]{16,64}$/i
/** Attente d'un premier envoi encore en cours, avant de rendre la main. */
const ATTENTE_MS = 8_000
/** Au-delà, un envoi sans réponse n'aboutira plus : le serveur s'est arrêté en route. */
const ABANDON_MS = 2 * 60 * 1000

/** `interrompue` : le serveur a échoué en route, peut-être après avoir écrit. */
type Trace = { empreinte: string; reponse?: { statut: number; corps: Prisma.JsonValue }; interrompue?: true }

const pause = (ms: number) => new Promise((suite) => setTimeout(suite, ms))

/**
 * Deux essais d'une même saisie se valent même si l'écran date chacun de
 * l'instant du clic, ou tire une nouvelle clé métier.
 *
 * La réponse à une question du serveur (`confirmer…: true`) ne fait pas non plus une autre saisie : une
 * vente passée après confirmation, réponse perdue, page rechargée, repartait sans ce drapeau. Jugée
 * « différente », elle recevait un refus qui libérait la clé, et l'essai suivant la créait une seconde
 * fois (contre-relecture du 2027-01-01). Elle est reconnue, et l'écran demande si c'est la même. Il en va de
 * même de `confirmRotation` (culture), et de `darVu` et `peremptionVue`, l'empreinte du délai avant récolte
 * ou des lots hors date que l'accord cite, et de `vu` : ce que l'écran montrait, relu après une coupure, ne
 * change pas ce que la personne a saisi (relevé de trésorerie, contre-relecture du 2027-01-02).
 */
export function empreinteSaisie(corps: string): string {
  const stable = corps
    .replace(/,"(?:confirm(?:er)?[A-Z][A-Za-z]*":(?:true|false)|(?:darVu|peremptionVue)":"[^"]*"|vu":(?:null|"[^"]*"))(?=[,}])/g, '')
    .replace(/"(?:confirm(?:er)?[A-Z][A-Za-z]*":(?:true|false)|(?:darVu|peremptionVue)":"[^"]*"|vu":(?:null|"[^"]*")),?/g, '')
    .replace(/"(cleIdempotence|cleCreationStock)":"[^"]*",?/g, '')
    .replace(/(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, '$1')
  return createHash('sha256').update(stable).digest('hex')
}

const enAttente = (error: string) =>
  NextResponse.json({ error }, { status: 409, headers: { [ENTETE_CREATION_EN_COURS]: '1' } })

/**
 * `encoreLa` : ce que la réponse gardée annonce existe-t-il encore ? Supprimé
 * entre-temps (au bureau, pendant que la réponse se perdait sur le téléphone),
 * l'essai suivant répondait « déjà enregistré » pour un enregistrement qui
 * n'existe plus, et l'écran l'annonçait noté sans rien créer. Le recréer en
 * silence ne valait pas mieux : un don annulé au bureau repartait du stock dès
 * que le téléphone réessayait (même défaut que la casse de bouteilles, fiche du
 * 2027-01-01). Renvoyé à l'identique, il est donc refusé en disant ce qui s'est
 * passé, et l'écran prend une clé neuve : un nouvel appui le note. Une saisie
 * différente est traitée comme la première. `{ reste }` : supprimé, mais une
 * part en existe encore (pesée triée, puis retirée du stock) ; l'envoi, même
 * différent, attend que l'on ait lu ce message (fiche du 2027-01-02). `actuel` :
 * ce qui a pris sa place, que l'écran tient alors pour lu.
 */
type OptionsRejeu = { encoreLa?: (corps: Prisma.JsonValue, userId: string) => Promise<boolean | { reste: string; actuel?: unknown }> }

export function creationRejouable<R extends Request, A extends unknown[]>(creer: (request: R, ...reste: A) => Promise<Response>, { encoreLa }: OptionsRejeu = {}) {
  return async (request: R, ...reste: A): Promise<Response> => {
    const cle = request.headers?.get(ENTETE_CLE_CREATION)
    if (!cle || !FORME_CLE.test(cle)) return creer(request, ...reste)
    const { session, error } = await requireAuthApi()
    if (error) return error

    const key = `${prefixeCreations(session.user.id)}${new URL(request.url).pathname}:${cle}`
    // Un envoi de fichier tire un nouveau séparateur à chaque essai.
    const separateur = /boundary=([^;]+)/.exec(request.headers.get('content-type') ?? '')?.[1]
    const envoye = await request.clone().text()
    const empreinte = empreinteSaisie(separateur ? envoye.replaceAll(separateur, '') : envoye)
    const oublier = () => prisma.genericCache.deleteMany({ where: { key } }).catch((e) => console.error('Clé de création non libérée :', e))
    const garder = (suite: Omit<Trace, 'empreinte'>) =>
      prisma.genericCache.update({ where: { key }, data: { data: { empreinte, ...suite } as Prisma.InputJsonObject } }).catch((e) => console.error('Réponse de création non gardée :', e))

    for (const limite = Date.now() + ATTENTE_MS; ; await pause(250)) {
      const { count } = await prisma.genericCache.createMany({
        data: [{ key, data: { empreinte }, expiresAt: new Date(Date.now() + DUREE_REPRISE_MS) }],
        skipDuplicates: true,
      })
      if (count) break
      const ligne = await prisma.genericCache.findUnique({ where: { key } })
      if (!ligne) continue // refusée entre-temps : la place est libre
      const { empreinte: premiere, reponse, interrompue } = ligne.data as Trace
      if (reponse) {
        const la = encoreLa && reponse.statut < 300 ? await encoreLa(reponse.corps, session.user.id) : true
        if (la !== true) {
          // La trace reste : ce refus peut se perdre à son tour.
          if (la || premiere === empreinte) return NextResponse.json({
            error: la ? la.reste : 'Votre envoi précédent avait bien été enregistré, puis il a été annulé ou supprimé depuis : il n’est pas refait. Pour le noter de nouveau, enregistrez encore une fois.',
            code: CODE_ENVOI_ANNULE, ...(la && la.actuel !== undefined ? { actuel: la.actuel } : {}),
          }, { status: 409 })
          // Seulement la trace lue : un envoi simultané a pu déjà la remplacer par la sienne.
          await prisma.genericCache.deleteMany({ where: { key, createdAt: ligne.createdAt } }).catch((e) => console.error('Clé de création non libérée :', e))
          continue
        }
        if (premiere === empreinte) return NextResponse.json(reponse.corps, { status: reponse.statut, headers: { [ENTETE_DEJA_CREE]: ligne.createdAt.toISOString() } })
        return NextResponse.json({
          error: 'Votre envoi précédent avait bien été enregistré, même si sa réponse n’est pas arrivée. Celui-ci ne l’est pas : vérifiez ce qui est déjà noté, puis enregistrez de nouveau si besoin.',
          code: DEJA_ENREGISTRE,
        }, { status: 409 })
      }
      if (interrompue || Date.now() - ligne.createdAt.getTime() > ABANDON_MS) {
        await oublier()
        return enAttente('Votre envoi précédent a été interrompu : nous ne savons pas s’il est enregistré. Vérifiez ce qui est déjà noté avant de recommencer.')
      }
      if (Date.now() > limite) return enAttente('Votre envoi précédent est encore en cours d’enregistrement. Patientez quelques secondes, puis réessayez.')
    }

    let reponse: Response
    try {
      reponse = await creer(request, ...reste)
    } catch (e) {
      await garder({ interrompue: true })
      throw e
    }
    // Refusée, la saisie n'a rien créé : la même clé peut resservir. Une erreur
    // du serveur, elle, peut suivre l'écriture (relecture qui échoue) : libérée,
    // la clé laissait le second essai créer un doublon (contre-revue du 2026-12-28).
    if (!reponse.ok) {
      await (reponse.status < 500 ? oublier() : garder({ interrompue: true }))
      return reponse
    }
    await garder({ reponse: { statut: reponse.status, corps: (await reponse.clone().json().catch(() => null)) as Prisma.JsonValue } })
    return reponse
  }
}
