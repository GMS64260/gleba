import * as React from "react"

/** Une ressource graphique indisponible ne doit pas masquer le reste du plan. */
class Secours extends React.Component<React.PropsWithChildren<{ fallback: React.ReactNode }>> {
  state = { erreur: false }
  static getDerivedStateFromError() { return { erreur: true } }
  render() { return this.state.erreur ? this.props.fallback : this.props.children }
}

export function Ressource({ fallback, children }: React.PropsWithChildren<{ fallback: React.ReactNode }>) {
  return (
    <Secours fallback={fallback}>
      <React.Suspense fallback={fallback}>{children}</React.Suspense>
    </Secours>
  )
}
