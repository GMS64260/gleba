"use client"

import * as React from "react"
import { defaultFilter } from "cmdk"
import { Check } from "lucide-react"
import { normalizeReferentielKey } from "@/lib/normalize"
import { cn } from "@/lib/utils"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"

/** Le classement habituel de la liste, sans tenir compte des accents ni des tirets. */
const classerSansAccent = (libelle: string, saisie: string) =>
  defaultFilter(normalizeReferentielKey(libelle), normalizeReferentielKey(saisie))

export interface ComboboxOption {
  value: string
  label: string
}

interface ComboboxProps {
  /** Posé sur le champ texte déclencheur, pour qu'un `<Label htmlFor>` le désigne. */
  id?: string
  value: string
  onValueChange: (value: string) => void
  options: ComboboxOption[]
  placeholder?: string
  emptyMessage?: string
  className?: string
  disabled?: boolean
}

export function Combobox({
  id,
  value,
  onValueChange,
  options,
  placeholder = "Rechercher...",
  emptyMessage = "Aucun résultat",
  className,
  disabled,
}: ComboboxProps) {
  const [open, setOpen] = React.useState(false)
  const [inputValue, setInputValue] = React.useState(value)
  const champRef = React.useRef<HTMLInputElement>(null)
  // Liste fermée au clavier (Entrée, Échap) : le focus revient au champ.
  const fermetureAuClavier = React.useRef(false)
  // Focus rendu au champ par la fermeture : il ne doit pas rouvrir la liste.
  const focusRendu = React.useRef(false)

  React.useEffect(() => {
    setInputValue(value)
  }, [value])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <input
          ref={champRef}
          id={id}
          type="text"
          value={inputValue}
          onChange={(e) => {
            setInputValue(e.target.value)
            onValueChange(e.target.value)
            if (!open) setOpen(true)
          }}
          onFocus={() => {
            if (focusRendu.current) { focusRendu.current = false; return }
            setOpen(true)
          }}
          placeholder={placeholder}
          disabled={disabled}
          className={cn(
            "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
            className
          )}
        />
      </PopoverTrigger>
      <PopoverContent
        className="p-0"
        style={{ width: "var(--radix-popover-trigger-width)" }}
        align="start"
        onOpenAutoFocus={(e) => e.preventDefault()}
        // Le déclencheur est le champ lui-même et il ouvre la liste au focus :
        // lui rendre le focus à la fermeture la rouvrait aussitôt après le
        // choix d'une suggestion au toucher, par-dessus le champ suivant.
        // Au clavier (Entrée, Échap), le focus revient au champ sans rouvrir
        // la liste, pour ne pas le laisser sur la page.
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Escape") fermetureAuClavier.current = true }}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          const auClavier = fermetureAuClavier.current
          fermetureAuClavier.current = false
          const champ = champRef.current
          if (!auClavier || !champ || document.activeElement === champ) return
          focusRendu.current = true
          champ.focus({ preventScroll: true })
        }}
      >
        <Command filter={classerSansAccent}>
          <CommandInput
            value={inputValue}
            onValueChange={(v) => {
              setInputValue(v)
              onValueChange(v)
            }}
            placeholder={placeholder}
            className="h-8 text-sm"
          />
          <CommandList>
            <CommandEmpty className="py-3 text-center text-xs">
              {emptyMessage}
            </CommandEmpty>
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={option.label}
                  onSelect={() => {
                    onValueChange(option.value)
                    setInputValue(option.value)
                    setOpen(false)
                  }}
                >
                  <span className="flex-1 truncate">{option.label}</span>
                  {value === option.value && (
                    <Check className="h-3 w-3 shrink-0 text-green-600" />
                  )}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
