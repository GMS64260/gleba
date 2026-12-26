import * as React from "react"

interface GardeFocusProps {
  zone: React.RefObject<HTMLElement | null>
  /** Donne le focus à un élément qui reste. */
  rendre: () => void
}

/**
 * Rend le focus quand un rendu retire l'élément de la zone qui le portait
 * (étape dépassée par la lecture, « Réessayer »…) : sans quoi le clavier
 * repart du haut de la page. Une classe : seule `getSnapshotBeforeUpdate`
 * voit le focus juste avant le retrait.
 */
export class GardeFocus extends React.Component<GardeFocusProps> {
  getSnapshotBeforeUpdate() {
    const actif = document.activeElement
    return this.props.zone.current?.contains(actif) ? actif : null
  }

  componentDidUpdate(_props: GardeFocusProps, _etat: unknown, avant: Element | null) {
    if (avant && !avant.isConnected && document.activeElement === document.body) this.props.rendre()
  }

  render() {
    return null
  }
}
