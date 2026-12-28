/**
 * Écriture des gros tableaux d'une sauvegarde. Ligne par ligne, une ferme de plusieurs
 * exercices (21 Mo, 34 000 lignes) dépassait les 120 s de la transaction, ou épuisait
 * les verrous de la base : chaque point de reprise en garde un jusqu'à la fin (mesuré
 * le 2026-12-28 après QA cmy7qsol4). Un lot refusé est repris ligne par ligne, pour
 * dire laquelle : les règles de refus restent celles de l'écriture seule.
 */
import { Prisma } from '@prisma/client'

type Ligne = Record<string, unknown>

/** En dessous, un tableau s'écrit ligne par ligne, comme avant. */
export const SEUIL_LOTS = 200
const TAILLE_LOT = 500

interface Reglages<Suite> {
  tx: Pick<Prisma.TransactionClient, '$executeRawUnsafe' | '$queryRawUnsafe'>
  delegue: { createMany(args: { data: Ligne[] }): Promise<unknown> }
  modele: { name: string; pkField: string; pkType: string }
  /** Colonnes qui désignent une autre ligne du même tableau. */
  versSoi: readonly string[]
  /** Assez de lignes, et aucune déjà présente dans le compte à reprendre. */
  actif: boolean
  uneSeule: (donnees: Ligne, suite: Suite) => Promise<void>
  ecrite: (pk: unknown, suite: Suite) => void
}

export class EcritureParLots<Suite> {
  private attente: { donnees: Ligne; suite: Suite }[] = []
  private readonly actif: boolean

  constructor(private readonly r: Reglages<Suite>) {
    this.actif = r.actif && (r.modele.pkType === 'String' || r.modele.pkType === 'Int')
  }

  /** À appeler avant de résoudre les liens : la ligne citée doit déjà être écrite. */
  async avant(ligne: Ligne): Promise<void> {
    if (this.attente.length && this.r.versSoi.some((champ) => ligne[champ] !== null && ligne[champ] !== undefined)) await this.vider()
  }

  async ajouter(donnees: Ligne, suite: Suite): Promise<void> {
    if (!this.actif) return this.r.uneSeule(donnees, suite)
    this.attente.push({ donnees, suite })
    if (this.attente.length >= TAILLE_LOT) await this.vider()
  }

  async vider(): Promise<void> {
    const lignes = this.attente
    this.attente = []
    if (lignes.length === 0) return
    const { tx, delegue, modele, uneSeule, ecrite } = this.r
    await tx.$executeRawUnsafe('SAVEPOINT sp_ecriture_lot')
    let pks: unknown[]
    try {
      // Un numéro donné par la base est pris d'avance : une insertion groupée ne le rend pas.
      const numeros = modele.pkType === 'Int' ? await this.numeros(lignes.length) : null
      pks = lignes.map(({ donnees }, i) => numeros?.[i] ?? donnees[modele.pkField])
      await delegue.createMany({ data: lignes.map(({ donnees }, i) => ({ ...donnees, [modele.pkField]: pks[i] })) })
      await tx.$executeRawUnsafe('RELEASE SAVEPOINT sp_ecriture_lot')
    } catch {
      await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_ecriture_lot')
      for (const { donnees, suite } of lignes) await uneSeule(donnees, suite)
      return
    }
    lignes.forEach(({ suite }, i) => ecrite(pks[i], suite))
  }

  private async numeros(nombre: number): Promise<number[]> {
    const modele = Prisma.dmmf.datamodel.models.find((m) => m.name === this.r.modele.name)!
    const colonne = modele.fields.find((f) => f.name === this.r.modele.pkField)?.dbName ?? this.r.modele.pkField
    const lignes = await this.r.tx.$queryRawUnsafe<{ id: number }[]>(
      'SELECT nextval(pg_get_serial_sequence($1, $2))::int AS id FROM generate_series(1, $3::int)', `"${modele.dbName ?? modele.name}"`, colonne, nombre)
    return lignes.map((ligne) => ligne.id)
  }
}
