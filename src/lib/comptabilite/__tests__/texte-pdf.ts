import { inflateSync } from 'node:zlib'

/** Texte imprimé d'un PDF aux polices standard : une ligne par appel de dessin. */
export function textePdf(pdf: Buffer): string {
  const lignes: string[] = []
  for (let i = pdf.indexOf('stream\n'); i >= 0; i = pdf.indexOf('stream\n', i + 7)) {
    let flux: string
    try { flux = inflateSync(pdf.subarray(i + 7, pdf.indexOf('endstream', i))).toString('latin1') } catch { continue }
    for (const [, tj] of flux.matchAll(/\[([^\]]*)\] TJ/g)) lignes.push([...tj.matchAll(/<([0-9a-f]*)>/gi)].map(([, hex]) => new TextDecoder('windows-1252').decode(Buffer.from(hex, 'hex'))).join(''))
  }
  return lignes.join('\n')
}
