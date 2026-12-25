"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  EVENEMENT_CHOIX_COOKIES,
  enregistrerChoixCookies,
  lireChoixCookies,
  mesureAudienceRefusee,
  mesureDetailleeAcceptee,
} from "@/lib/consentement-cookies"

/** Le même choix local que le bandeau, sans aucun appel au service de mesure. */
export function OppositionMesureAudience() {
  const [refus, setRefus] = useState<boolean | null>(null)
  const [detaillee, setDetaillee] = useState(false)
  const [erreur, setErreur] = useState("")
  useEffect(() => {
    const actualiser = () => {
      setRefus(mesureAudienceRefusee())
      setDetaillee(mesureDetailleeAcceptee())
    }
    actualiser()
    window.addEventListener(EVENEMENT_CHOIX_COOKIES, actualiser)
    window.addEventListener("storage", actualiser)
    return () => {
      window.removeEventListener(EVENEMENT_CHOIX_COOKIES, actualiser)
      window.removeEventListener("storage", actualiser)
    }
  }, [])

  const modifier = () => {
    try {
      // Lever l'opposition ne rend que la mesure sans cookie : l'accord à la mesure
      // détaillée se donne dans le bandeau, qui dit en quoi elle consiste.
      enregistrerChoixCookies({
        ...lireChoixCookies(),
        analytics: refus === true ? undefined : false,
        mesure: undefined,
      })
      setErreur("")
    } catch {
      setErreur("Votre navigateur ne permet pas d’enregistrer ce choix. Activez « Ne pas me pister » dans ses réglages.")
    }
  }

  return (
    <div className="my-4">
      <p aria-live="polite">
        {refus === true ? "Vous vous opposez à la mesure d’audience sur ce navigateur : vos visites ne sont pas comptées."
          : detaillee ? "Vous avez accepté la mesure détaillée sur ce navigateur. Vous pouvez refuser toute mesure d’audience."
            : "Vous pouvez refuser la mesure d’audience sur ce navigateur."}
      </p>
      <Button type="button" variant="outline" disabled={refus === null} onClick={modifier}>
        {refus ? "Autoriser la mesure sans cookie" : "M’opposer à la mesure d’audience"}
      </Button>
      {erreur && <p role="alert">{erreur}</p>}
    </div>
  )
}
