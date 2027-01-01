import { describe, expect, it } from 'vitest'
import { lireReleveCsv, verifierDeviseReleve } from './releve'
describe('relevé bancaire', () => {
  it('lit les décimales françaises, les libellés cités et les débits/crédits', () => {
    const lignes = lireReleveCsv(
      '\uFEFFDate;Libellé;Débit;Crédit;Référence\r\n27/10/2026;"Achat; outils";"30,03";;A\r\n2026-10-27;"Client ""QA""";;"70,07";B',
    )
    expect(lignes.map((l) => [l.libelle, l.montantCentimes, l.reference])).toEqual([
      ['Achat; outils', -3003, 'A'],
      ['Client "QA"', 7007, 'B'],
    ])
  })
  it('garde deux mouvements identiques distincts, avec des empreintes stables au rejeu', () => {
    const csv = 'Date,Libelle,Montant\n2026-10-27,Caisse,10\n2026-10-27,Caisse,10'
    const lignes = lireReleveCsv(csv)
    expect(lignes).toHaveLength(2)
    expect(lignes[0].reference).not.toBe(lignes[1].reference)
    expect(lireReleveCsv(csv).map((l) => l.reference)).toEqual(lignes.map((l) => l.reference))
  })
  it.each(['2026-02-30;Client;10', '2026-10-27;Client;1,001', '2026-10-27;Client;0'])(
    'refuse une donnée qui fausserait le rapprochement',
    (ligne) => expect(() => lireReleveCsv('Date;Libelle;Montant\n' + ligne)).toThrow(),
  )
  it('refuse les références répétées et les colonnes déséquilibrées', () => {
    expect(() =>
      // eslint-disable-next-line no-restricted-syntax -- en-têtes d'un relevé bancaire, sans accent
      lireReleveCsv('Date;Libelle;Montant;Reference\n2026-10-27;A;10;R\n2026-10-27;B;20;R'),
    ).toThrow()
    expect(() => lireReleveCsv('Date;Libelle;Montant\n2026-10-27;A;10;surplus')).toThrow()
  })
  it('refuse un débit et un crédit simultanés', () =>
    expect(() => lireReleveCsv('Date;Libelle;Debit;Credit\n2026-10-27;A;10;20')).toThrow())
})

// Exports SYNTHÉTIQUES (données fictives) reprenant la forme des exports CSV des
// banques françaises, tels que décodés par le navigateur (decoderReleve).
const resume = (csv: string) =>
  lireReleveCsv(csv).map((l) => [l.date.toISOString().slice(0, 10), l.montantCentimes])
describe('relevé bancaire : exports des banques', () => {
  it.each([
    [
      'lignes d’information avant l’en-tête, Débit/Crédit en euros, libellés sur deux lignes',
      'Téléchargement du 01/11/2026;\r\n\r\nEXPLOITATION FICTIVE;\r\nSolde au 31/10/2026 1 234,56 €\r\n\r\n' +
        'Date;Libellé;Débit euros;Crédit euros;\r\n02/10/2026;"PAIEMENT PAR CARTE  \r\nCOOP FICTIVE\r\n";45,60;;\r\n' +
        '05/10/2026;"VIREMENT EN VOTRE FAVEUR\r\nMARCHE FICTIF";;320,00;\r\n',
    ],
    [
      'Montant(EUROS) préféré à Montant(FRANCS)',
      'Numéro Compte   ;0000000A000\nDate   ;31/10/2026\nSolde (EUROS)   ;1 234,56\n\n' +
        'Date;Libellé;Montant(EUROS);Montant(FRANCS)\n02/10/2026;"ACHAT CB FICTIF";-45,60;-299,12\n05/10/2026;"VIREMENT FICTIF";320,00;2 099,07\n',
    ],
    [
      'débit écrit négatif et crédit signé',
      // eslint-disable-next-line no-restricted-syntax -- en-têtes d'un export bancaire, sans accent
      '\uFEFFDate de comptabilisation;Libelle simplifie;Libelle operation;Reference;Debit;Credit;Date operation\n' +
        '03/10/2026;COOP;CB COOP FICTIVE;0000001;-45,6;;02/10/2026\n06/10/2026;VIR;VIR CLIENT FICTIF;0000002;;+320,00;05/10/2026\n',
    ],
    [
      'Débit négatif, colonne Solde ignorée',
      'Date;Date de valeur;Débit;Crédit;Libellé;Solde\n02/10/2026;02/10/2026;-45,60;;CARTE FICTIVE;1234,56\n05/10/2026;05/10/2026;;320,00;VIR FICTIF;1554,56\n',
    ],
    [
      'Montant de l’opération après une ligne de compte',
      '="00000000001";Compte courant;1 234,56;EUR\n\nDate de l\'opération;Libellé;Détail de l\'écriture;Montant de l\'opération;Devise\n' +
        '02/10/2026;CARTE;CARTE FICTIVE;-45,60;EUR\n05/10/2026;VIR RECU;VIR CLIENT FICTIF;320,00;EUR\n',
    ],
    [
      'Montant operation',
      // eslint-disable-next-line no-restricted-syntax -- en-têtes d'un export bancaire, sans accent
      'Compte de chèques;****0001;31/10/2026;1 234,56\n\nDate operation;Categorie operation;Libelle operation;Montant operation\n' +
        '02/10/2026;Achats;CARTE FICTIVE;-45,60\n05/10/2026;Revenus;VIR FICTIF;320,00\n',
    ],
    [
      'CSV réenregistré par Excel : années sur deux chiffres, symbole €, colonnes vides',
      'Date;Libellé;Débit;Crédit;;;\n02/10/26;Coop fictive;45,60 €;;;;\n05/10/26;Marché fictif;;320,00 €;;;\n;;;;;;\n',
    ],
  ])('%s', (_cas, csv) =>
    expect(resume(csv)).toEqual([
      ['2026-10-02', -4560],
      ['2026-10-05', 32000],
    ]))
  it('lit les milliers, les dates horodatées et ignore les lignes sans date ni montant', () =>
    expect(
      resume(
        'Date;Libellé;Montant\n02.10.2026 10:12;A;1.234,56\n2026-10-05T08:00:00Z;B;-1,234.50\n;Total;\n05-10-2026;C;"1 000,00"\n',
      ),
    ).toEqual([
      ['2026-10-02', 123456],
      ['2026-10-05', -123450],
      ['2026-10-05', 100000],
    ]))
  it('complète une ligne plus courte que l’en-tête (crédit vide omis)', () =>
    expect(resume('Date;Libellé;Débit;Crédit\n02/10/2026;A;45,60\n')).toEqual([['2026-10-02', -4560]]))
  it.each([
    ['trois décimales', 'Date;Libellé;Montant\n02/10/2026;A;1,234'],
    ['crédit négatif', 'Date;Libellé;Débit;Crédit\n02/10/2026;A;;-5'],
    ['cellule remplie au-delà de l’en-tête', 'Date;Libellé;Montant\n02/10/2026;A;5;décalé'],
    ['date sans montant', 'Date;Libellé;Montant\n02/10/2026;A;'],
  ])('refuse toujours : %s', (_cas, csv) => expect(() => lireReleveCsv(csv)).toThrow())
  it('montre l’en-tête lu et signale un fichier mal décodé', () => {
    expect(() => lireReleveCsv('Compte;0001\nDate;Libell�;D�bit;Cr�dit\n02/10/2026;A;1;')).toThrow(
      /mal encodé.*En-tête lu : « Date;Libell�;D�bit;Cr�dit »/,
    )
    expect(() => lireReleveCsv('Date;Opération;Valeur\n02/10/2026;A;1')).toThrow(
      /Colonnes requises.*En-tête lu : « Date;Opération;Valeur »/,
    )
  })
})

describe('devise du relevé (FB-QWHXIC)', () => {
  const panier = (entete: string, ...lignes: string[]) => 'Date;Libellé;' + entete + '\n' + lignes.map((l) => '03/06/2026;Panier;' + l).join('\n')
  const verifier = (csv: string, compte: string) => () => verifierDeviseReleve(lireReleveCsv(csv), compte)
  it.each([
    ['l’en-tête du montant', panier('Montant (USD)', '29,52'), 'EUR', '2 (USD)'],
    ['l’en-tête Débit et Crédit', panier('Débit USD;Crédit USD', ';29,52'), 'EUR', '2 (USD)'],
    ['la colonne Devise', panier('Montant;Devise', '29,52;USD'), 'EUR', '2 (USD)'],
    ['le montant lui-même', panier('Montant', '29,52 USD'), 'EUR', '2 (USD)'],
    ['un signe', panier('Montant ($)', '29,52'), 'EUR', '2 (USD)'],
    ['une ligne qui contredit son en-tête', panier('Montant (EUR);Devise', '29,52;USD'), 'EUR', '2 (USD)'],
    ['un nom que Gleba ne connaît pas', panier('Montant;Devise', '29,52;Dollar US'), 'EUR', '2 (Dollar US)'],
    ['des euros sur un compte en francs', panier('Montant', '29,52 €'), 'XPF', '2 (euros)'],
    ['des francs CFP sur un compte en euros', panier('Montant (F CFP)', '3 500'), 'EUR', '2 (francs CFP)'],
    ['le nom complet du franc Pacifique', panier('Montant en francs Pacifique', '3 500'), 'EUR', '2 (francs CFP)'],
    ['des francs suisses sur un compte en francs CFP', panier('Montant;Devise', '29,52;Francs suisses'), 'XPF', '2 (Francs suisses)'],
    // Fiche du 2027-01-01 : la colonne Montant vide cachait la devise des deux colonnes où le montant était lu.
    ['Débit et Crédit, à côté d’une colonne Montant vide', panier('Montant;Débit (USD);Crédit (USD);Référence', ';45,60;;S', ';;45,60;R'), 'EUR', null],
    ['Crédit, sur la seule ligne où Montant est vide', panier('Montant;Débit (USD);Crédit (USD)', '12,50;;', ';;45,60'), 'EUR', '3 (USD)'],
    ['Débit, même quand Montant répète la somme', panier('Montant;Débit (USD);Crédit (USD)', '45,60;45,60;'), 'EUR', '2 (USD)'],
  ])('refuse une autre devise lue dans %s', (_cas, csv, compte, ligne) =>
    expect(verifier(csv, compte)).toThrow(ligne === null ? 'Lignes concernées : 2 (USD), 3 (USD).' : 'Ligne concernée : ' + ligne + '.'))
  it('une colonne Montant vide ne change rien à la lecture : mêmes montants, mêmes références', () => {
    const lignes = ['06/04/2026;Semences;45,60;', '07/04/2026;Retour;;45,60']
    const sans = lireReleveCsv('Date;Libellé;Débit;Crédit\n' + lignes.join('\n'))
    const avec = lireReleveCsv('Date;Libellé;Montant;Débit;Crédit\n' + lignes.map((l) => l.replace(/^([^;]*;[^;]*);/, '$1;;')).join('\n'))
    expect(avec).toEqual(sans)
    expect(sans.map((l) => l.montantCentimes)).toEqual([-4560, 4560])
  })
  it('nomme cinq lignes au plus, puis compte les autres', () => {
    const lignes = (n: number) => panier('Montant (USD)', ...Array.from({ length: n }, (_, i) => String(i + 1)))
    expect(verifier(lignes(5), 'EUR')).toThrow('Lignes concernées : 2 (USD), 3 (USD), 4 (USD), 5 (USD), 6 (USD). Rien')
    expect(verifier(lignes(6), 'EUR')).toThrow('6 (USD) et 1 autre. Rien')
    expect(verifier(lignes(9), 'EUR')).toThrow('6 (USD) et 4 autres. Rien')
  })
  it.each([
    ['sans devise', panier('Montant', '29,52'), 'EUR'],
    ['« Montant (EUR) » et colonne EUR', panier('Montant (EUR);Devise', '29,52;EUR'), 'EUR'],
    ['symbole € et mot euros', panier('Montant en €;Devise', '29,52 €;Euros'), 'EUR'],
    ['colonne Devise vide ou sans objet', panier('Montant;Devise', '29,52;', '30,00;-', '31,00;N/A'), 'EUR'],
    ['autre devise dans une colonne qui n’est pas lue', panier('Montant(EUROS);Montant(FRANCS);Devise locale', '29,52;193,64;USD'), 'EUR'],
    ['Débit et Crédit en euros, à côté d’une colonne Montant vide', panier('Montant;Débit (EUR);Crédit (EUR)', ';45,60;', ';;45,60'), 'EUR'],
    ['francs CFP écrits en toutes lettres', panier('Montant (francs CFP);Devise', '3 500;F CFP'), 'XPF'],
    ['la devise en toutes lettres dans le nom de la colonne', panier('Montant en francs Pacifique', '3 500'), 'XPF'],
    ['montants suivis de leur devise', panier('Montant', '3 500 XPF', '1 200 F CFP'), 'XPF'],
    ['les noms courants du franc CFP', panier('Montant;Devise', ...['Franc Pacifique', 'Francs', 'Frs', 'Fr', 'F', 'Frs CFP', 'F.CFP', 'CFP'].map((d) => `3 500;${d}`)), 'XPF'],
    ['une devise que Gleba ne gère pas, sur un compte de cette devise', panier('Amount (CHF)', '29.52'), 'CHF'],
  ])('importe comme avant : %s', (_cas, csv, compte) => expect(verifier(csv, compte)).not.toThrow())
  it('garde la référence d’un montant, que sa devise soit écrite ou non', () => {
    const reference = (csv: string) => lireReleveCsv(csv)[0].reference
    expect(reference(panier('Montant (EUR);Devise', '29,52 €;EUR'))).toBe(reference(panier('Montant', '29,52')))
  })
})

// Fiches du 2026-12-27 : « 45,60 ; Débit » devenait une entrée de 45,60 €.
describe('sens écrit à côté du montant', () => {
  const lire = (entete: string, ligne: string) => lireReleveCsv(`Date;Libellé;${entete}\n20/10/2026;Achat semences;${ligne}`)[0].montantCentimes
  it.each([
    ['Montant;Sens', '45,60;Débit', -4560], ['Montant;Sens', '45,60;D', -4560], ['Montant;Sens', '-45,60;Débit', -4560],
    ['Montant;Sens', '45,60;Crédit', 4560], ['Montant;Type', '45,60;CREDIT', 4560], ['Montant;Débit/Crédit', '45,60;débit', -4560],
    ['Montant;Débit;Crédit', '45,60;45,60;', -4560], ['Montant;Débit;Crédit', '45,60;;45,60', 4560], ['Montant;Débit;Crédit', '-45,60;45,60;', -4560],
    ['Montant;Débit euros;Crédit euros', '45,60;45,60;', -4560], ['Montant;Débit;Crédit', ';45,60;', -4560],
    // Une colonne Type qui nomme l'opération ne dit rien du sens : le signe reste seul juge.
    ['Montant;Type', '-45,60;Virement', -4560], ['Montant;Type', '45,60;Virement reçu', 4560],
  ])('%s : %s', (entete, ligne, attendu) => expect(lire(entete, ligne)).toBe(attendu))
  it.each([['Montant;Sens', '-45,60;Crédit'], ['Montant;Débit;Crédit', '45,60;12,00;'], ['Montant;Débit;Crédit', '-45,60;;45,60']])('refuse une ligne qui se contredit (%s : %s)', (entete, ligne) =>
    expect(() => lire(entete, ligne)).toThrow(/Ligne 2 : Le montant contredit/))
  it('garde les références d’un relevé signé déjà importé', () => {
    const [signe, double] = ['Montant', 'Montant;Débit;Crédit'].map((e, i) => lireReleveCsv(`Date;Libellé;${e}\n20/10/2026;A;-45,60${i ? ';45,60;' : ''}`)[0].reference)
    expect(double).toBe(signe)
  })
})

describe('devise explicite autrement écrite', () => {
  const panier = (entete: string, ligne: string) => lireReleveCsv(`Date;Libellé;${entete}\n20/10/2026;Panier;${ligne}`)
  it.each([
    ['Montant;Code devise', '45,60;USD'], ['Montant;Devise', '3500;¥'], ['Montant;Devise', '3500;₹'], ['Montant;Devise du compte', '45,60;CHF'],
    ['Montant (¥)', '3500'], ['Montant en dollars', '45,60'], ['Montant (dirhams)', '45,60'], ['Montant;Devise', '45,60;?'], ['Montant;Devise', '45,60;kr'], ['Montant;Code ISO', '45,60;840'],
  ])('refuse %s : %s sur un compte en euros', (entete, ligne) =>
    expect(() => verifierDeviseReleve(panier(entete, ligne), 'EUR')).toThrow(/Rien n’a été importé/))
  it.each([['Montant;Code devise', '45,60;EUR'], ['Montant;Code devise', '45,60;978'], ['Montant;Devise', '45,60;€'], ['Montant;Code devise', '45,60;NC'], ['Montant;Devise d’origine', '45,60;USD']])('importe %s : %s', (entete, ligne) =>
    expect(() => verifierDeviseReleve(panier(entete, ligne), 'EUR')).not.toThrow())
})

// Contre-revue du 2026-12-28 : une colonne « Type » lue comme un sens changeait des
// dépenses en recettes, ou refusait le fichier entier.
describe('colonnes Type et Sens', () => {
  const cents = (csv: string) => lireReleveCsv(csv).map((l) => l.montantCentimes)
  it('un « Type » qui nomme l’opération ne touche pas aux montants signés', () => {
    expect(cents('Date;Libellé;Type;Montant\n02/10/2026;Coop fictive;Carte;-45,60\n05/10/2026;Marché fictif;Virement;320,00\n')).toEqual([-4560, 32000])
    expect(cents('Date;Libellé;Type;Montant\n02/10/2026;Remboursement fictif;Crédit;-45,60\n05/10/2026;Marché fictif;Crédit;320,00\n')).toEqual([-4560, 32000])
  })
  it('un « Type » fait de débits et de crédits donne le sens de montants sans signe', () => {
    expect(cents('Date;Libellé;Type;Montant\n02/10/2026;Coop fictive;Débit;45,60\n05/10/2026;Marché fictif;Crédit;320,00\n')).toEqual([-4560, 32000])
  })
  it('un sens illisible se refuse au lieu d’entrer en recette', () => {
    expect(() => lireReleveCsv('Date;Libellé;Sens;Montant\n02/10/2026;Coop fictive;XDT;45,60\n')).toThrow(/n’est pas reconnu/)
    expect(() => lireReleveCsv('Date;Libellé;Sens;Montant\n02/10/2026;Coop fictive;;45,60\n')).toThrow(/Le sens manque/)
    expect(cents('Date;Libellé;Sens;Montant\n02/10/2026;Coop fictive;D;45,60\n05/10/2026;Marché fictif;C;320,00\n')).toEqual([-4560, 32000])
  })
  // Fiche du 2027-01-01 : 29,80 € au sens inconnu, refusés seuls, entraient en recette dès qu'une autre ligne était négative.
  it('un montant négatif sur une autre ligne ne dispense pas de lire le sens écrit', () => {
    const avec = (sens: string, montant = '29,80') => `Date;Libellé;Sens;Montant;Référence\n08/04/2026;Achat semences;${sens};${montant};S-1\n09/04/2026;Achat semences;Débit;-29,80;S-2\n`
    expect(() => cents(avec('XDT'))).toThrow('Ligne 2 : Le sens « XDT » n’est pas reconnu')
    // Codes des relevés ISO 20022.
    expect(cents(avec('DBIT'))).toEqual([-2980, -2980])
    expect(cents(avec('CRDT'))).toEqual([2980, -2980])
    expect(cents('Date;Libellé;Type;Montant\n08/04/2026;Achat;DBIT;29,80\n09/04/2026;Vente;CRDT;12,00\n')).toEqual([-2980, 1200])
    // Le signe de la ligne elle-même suffit ; une case vide laisse foi aux montants signés.
    expect(cents(avec('XDT', '-29,80'))).toEqual([-2980, -2980])
    expect(cents(avec('', '29,80'))).toEqual([2980, -2980])
  })
  // Fiche du 2027-01-01 : la colonne remplie l'emportait sur le sens, un retour entrait en achat et l'achat en retour.
  it('un sens qui contredit la colonne Débit ou Crédit se refuse, avec ou sans colonne Montant', () => {
    const entete = 'Date;Libellé;Montant;Sens;Débit;Crédit;Référence\n'
    expect(() => cents(entete + '16/10/2026;Retour plants;+18,75;Crédit;18,75;;E1\n16/10/2026;Achat plants;18,75;Débit;;18,75;E2\n'))
      .toThrow('Ligne 2 : Le sens « Crédit » contredit la colonne Débit, où le montant est écrit.')
    expect(() => cents(entete + '16/10/2026;Achat plants;18,75;Débit;;18,75;E2\n')).toThrow(/« Débit » contredit la colonne Crédit/)
    expect(() => cents(entete + '16/10/2026;Retour plants;-18,75;Crédit;18,75;;E1\n')).toThrow(/contredit la colonne Débit/)
    expect(() => cents('Date;Libellé;Sens;Débit;Crédit\n16/10/2026;Retour plants;CRDT;18,75;\n')).toThrow(/contredit la colonne Débit/)
    // D'accord, vide ou sans rapport avec le sens : la colonne remplie suffit.
    expect(cents(entete + '16/10/2026;Retour plants;+18,75;Crédit;;18,75;E1\n16/10/2026;Achat plants;18,75;Débit;18,75;;E2\n')).toEqual([1875, -1875])
    expect(cents(entete + '16/10/2026;Achat plants;18,75;;18,75;;E3\n16/10/2026;Achat plants;18,75;Virement;18,75;;E4\n')).toEqual([-1875, -1875])
  })
})
