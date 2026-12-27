"use client"

import { ChampsMouvement, ChoixMode, mouvementInitial, QuestionArgentRecu, type SaisieMouvement } from "@/components/comptabilite/MouvementClient"

/** Ce que devient l'argent reçu d'une réservation annulée ; `modeRecu` dit comment il était entré quand les comptes ne le savent pas. */
export type SaisieArgent = { reponse: "" | "fait" | "plus_tard" | "garde"; rendu: SaisieMouvement; modeRecu: string }
export const argentInitial = (): SaisieArgent => ({ reponse: "", rendu: mouvementInitial(), modeRecu: "" })
/** Ce que les comptes savent de l'argent reçu ; `enIndemnite` : gardé, il ne porte plus de TVA. */
export type SommeRecue = { montant: number; modeInconnu: boolean; enIndemnite: boolean }

/** Dire comment la somme était entrée, si les comptes l'ignorent, sauf quand la recette reste telle quelle. */
const demandeMode = ({ reponse }: SaisieArgent, recu: SommeRecue) =>
  recu.modeInconnu && reponse !== "" && (reponse !== "garde" || recu.enIndemnite)

/** Ce qui manque pour enregistrer un remboursement ; `null` si tout est dit. */
export const manqueRendu = (rendu: SaisieMouvement) =>
  rendu.modeReglement && rendu.date ? null : "Indiquez comment et quel jour le client a été remboursé."

/** Ce qui manque pour annuler ; `null` si tout est dit. */
export function manqueArgent(saisie: SaisieArgent, recu: SommeRecue): string | null {
  if (!saisie.reponse) return "Indiquez ce que devient cette somme."
  if (demandeMode(saisie, recu) && !saisie.modeRecu) return "Indiquez comment cette somme avait été reçue."
  return saisie.reponse === "fait" ? manqueRendu(saisie.rendu) : null
}

/** Champs joints à la demande d'annulation. */
export const corpsArgent = (saisie: SaisieArgent, recu: SommeRecue) => ({
  remboursement: saisie.reponse === "fait" ? saisie.rendu : saisie.reponse,
  ...(demandeMode(saisie, recu) ? { modeRecu: saisie.modeRecu } : {}),
})

export const ChampsRendu = ({ rendu, onRendu }: { rendu: SaisieMouvement; onRendu: (rendu: SaisieMouvement) => void }) =>
  <ChampsMouvement valeur={rendu} onChange={onRendu} libelleMode="Remboursée par" libelleDate="Remboursée le" sansMode="Choisir…" />

const choixPour = (enIndemnite: boolean) => [
  ["fait", "Remboursée au client", "Le remboursement entre dans vos comptes à sa date."],
  ["plus_tard", "À rembourser au client", "La somme lui reste due. Vous enregistrerez le remboursement ici, une fois fait."],
  ["garde", "Gardée par l’élevage", enIndemnite ? "Elle devient une indemnité, sans TVA." : "La recette reste dans vos comptes, à sa date."],
] as const

export function QuestionArgentReservation({ montant, recu, saisie, onSaisie, erreur, premierChoix }: {
  montant: string
  recu: SommeRecue
  saisie: SaisieArgent
  onSaisie: (saisie: SaisieArgent) => void
  erreur: string | null
  premierChoix: React.Ref<HTMLInputElement>
}) {
  const { reponse, rendu, modeRecu } = saisie
  return (
    <QuestionArgentRecu question={`Vous avez reçu ${montant}. Que devient cette somme ?`} choix={choixPour(recu.enIndemnite)} reponse={reponse} onReponse={(r) => onSaisie({ ...saisie, reponse: r })} erreur={erreur} premierChoix={premierChoix}>
      {demandeMode(saisie, recu) && (
        <div className="space-y-1.5">
          <ChoixMode libelle="Reçue par" sansMode="Choisir…" valeur={modeRecu} onChange={(m) => onSaisie({ ...saisie, modeRecu: m })} />
          <p className="text-xs text-muted-foreground">Vos comptes ne disent pas encore comment cette somme est entrée.</p>
        </div>
      )}
      {reponse === "fait" && <ChampsRendu rendu={rendu} onRendu={(r) => onSaisie({ ...saisie, rendu: r })} />}
    </QuestionArgentRecu>
  )
}
