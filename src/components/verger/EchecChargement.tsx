import { Button } from "@/components/ui/button"

/** Une lecture en échec ne se lit pas « rien » : elle se dit, et se relance. */
export function EchecChargement({ message, onReessayer }: { message: string; onReessayer: () => void }) {
  return (
    <div role="alert" className="space-y-3 p-8 text-center text-muted-foreground">
      <p className="text-sm">{message}</p>
      <Button type="button" variant="outline" size="sm" onClick={onReessayer}>Réessayer</Button>
    </div>
  )
}
