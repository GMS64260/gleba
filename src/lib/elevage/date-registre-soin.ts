/**
 * Date d'un soin dans les registres d'élevage (PDF du registre sanitaire et
 * du registre complet).
 *
 * Un soin fait se lit au jour de sa réalisation (`date`). Un soin encore à
 * faire se lit à son échéance (`datePrevue`), la seule que « Reporter »
 * déplace : les registres imprimaient l'ancienne date d'un soin reporté, et
 * le gardaient dans l'année d'origine quand le report changeait d'exercice.
 */
export interface SoinDateRegistre {
  fait: boolean
  date: Date
  datePrevue: Date | null
}

export function dateRegistreSoin(soin: SoinDateRegistre): Date {
  return soin.fait ? soin.date : soin.datePrevue ?? soin.date
}

/** Filtre Prisma des soins dont la date de registre tombe dans la période. */
export function filtrePeriodeRegistreSoins<P>(periode: P) {
  return {
    OR: [
      { fait: true, date: periode },
      { fait: false, datePrevue: periode },
      { fait: false, datePrevue: null, date: periode },
    ],
  }
}

/** Ordre chronologique du registre, stable à date égale. */
export function trierSoinsRegistre<S extends SoinDateRegistre>(soins: readonly S[]): S[] {
  return soins
    .map((soin, index) => ({ soin, index }))
    .sort((a, b) => dateRegistreSoin(a.soin).getTime() - dateRegistreSoin(b.soin).getTime() || a.index - b.index)
    .map(({ soin }) => soin)
}
