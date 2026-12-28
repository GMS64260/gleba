"use client"

/**
 * Composant d'édition inline pour les planches
 * Click sur valeur → devient éditable → Save automatique
 */

import * as React from "react"
import { Check, X } from "lucide-react"
import { Combobox, type ComboboxOption } from "@/components/ui/combobox"
import { ChampNombre } from "@/components/ui/champ-decimal"
import { saisieInvalide } from "@/lib/saisie/saisies-invalides"

interface InlineEditFieldProps {
  value: string | number | null
  onSave: (value: string | null) => Promise<void>
  type?: 'text' | 'number' | 'select' | 'combobox'
  options?: string[]
  comboboxOptions?: ComboboxOption[]
  unit?: string
  placeholder?: string
  className?: string
  /** Pas d'un champ numérique (0.1 par défaut ; 1 pour une année). */
  step?: string
  /** Libellé affiché d'une valeur (liste et lecture), la valeur enregistrée restant inchangée. */
  libelle?: (valeur: string) => string
  /** Membre en consultation : la valeur se lit, sans commande d'édition. */
  lectureSeule?: boolean
}

export function InlineEditField({
  value,
  onSave,
  type = 'text',
  options,
  comboboxOptions,
  unit = '',
  placeholder = '-',
  className = '',
  step,
  libelle,
  lectureSeule = false,
}: InlineEditFieldProps) {
  const [isEditing, setIsEditing] = React.useState(false)
  const [editValue, setEditValue] = React.useState('')
  const [isSaving, setIsSaving] = React.useState(false)
  const inputRef = React.useRef<HTMLInputElement | HTMLSelectElement>(null)

  // Nombre écrit à la française (« 1,2 m »), sans séparateur de milliers : une année reste « 2027 ».
  const texte = typeof value === 'number' ? String(value).replace('.', ',') : String(value ?? '')
  const displayValue = value !== null && value !== '' ? `${libelle ? libelle(String(value)) : texte}${unit}` : placeholder

  React.useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus()
    }
  }, [isEditing])

  const handleEdit = () => {
    setEditValue(value?.toString() || '')
    setIsEditing(true)
  }

  const handleSave = async () => {
    if (saisieInvalide(inputRef.current?.parentElement)) return
    setIsSaving(true)
    try {
      const finalValue = editValue.trim() === '' ? null : editValue
      await onSave(finalValue)
      setIsEditing(false)
    } catch (error) {
      console.error('Erreur sauvegarde:', error)
    } finally {
      setIsSaving(false)
    }
  }

  const handleCancel = () => {
    setIsEditing(false)
    setEditValue('')
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleSave()
    } else if (e.key === 'Escape') {
      handleCancel()
    }
  }

  if (lectureSeule) {
    return <span className={`inline-block px-2 py-1 ${className}`}>{displayValue}</span>
  }

  if (!isEditing) {
    return (
      // D425 — un vrai bouton : la cellule se modifie aussi au clavier et se
      // présente comme une commande aux lecteurs d'écran.
      <button
        type="button"
        onClick={handleEdit}
        // PROMPT 20c — Indicateur visuel d'édition rapide :
        // underline dotted en hover + curseur "text", tooltip explicite
        className={`cursor-text text-left hover:bg-yellow-50 hover:ring-1 hover:ring-yellow-400 hover:underline hover:decoration-dotted hover:decoration-yellow-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-500 rounded px-2 py-1 transition-all ${className}`}
        title="Cliquez pour éditer (Entrée = valider, Échap = annuler)"
      >
        {displayValue}
      </button>
    )
  }

  if (type === 'select' && options) {
    return (
      <div className="flex items-center gap-1">
        <select
          ref={inputRef as React.RefObject<HTMLSelectElement>}
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isSaving}
          className="w-full rounded border border-green-500 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
        >
          <option value="">-</option>
          {options.map(opt => (
            <option key={opt} value={opt}>{libelle ? libelle(opt) : opt}</option>
          ))}
        </select>
        <button
          onClick={handleSave}
          disabled={isSaving}
          className="text-green-600 hover:text-green-700 disabled:opacity-50"
          title="Enregistrer"
        >
          <Check className="h-4 w-4" />
        </button>
        <button
          onClick={handleCancel}
          disabled={isSaving}
          className="text-slate-400 hover:text-slate-600"
          title="Annuler"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    )
  }

  if (type === 'combobox' && comboboxOptions) {
    return (
      <div className="flex items-center gap-1">
        <Combobox
          value={editValue}
          onValueChange={(v) => setEditValue(v)}
          options={comboboxOptions}
          placeholder={placeholder}
          disabled={isSaving}
          className="w-full rounded border border-green-500 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
        />
        <button
          onClick={handleSave}
          disabled={isSaving}
          className="text-green-600 hover:text-green-700 disabled:opacity-50"
          title="Enregistrer (Entrée)"
        >
          <Check className="h-4 w-4" />
        </button>
        <button
          onClick={handleCancel}
          disabled={isSaving}
          className="text-slate-400 hover:text-slate-600"
          title="Annuler (Échap)"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    )
  }

  return (
    <div className="flex items-center gap-1">
      {type === 'number' ? (
        // Champ en texte : la virgule se tape, la valeur gardée reste en notation à point.
        <ChampNombre
          brut
          ref={inputRef as React.RefObject<HTMLInputElement>}
          entier={step === '1'}
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isSaving}
          className="w-full rounded border border-green-500 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
        />
      ) : (
        <input
          ref={inputRef as React.RefObject<HTMLInputElement>}
          type="text"
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={isSaving}
          className="w-full rounded border border-green-500 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
        />
      )}
      <button
        onClick={handleSave}
        disabled={isSaving}
        className="text-green-600 hover:text-green-700 disabled:opacity-50"
        title="Enregistrer (Entrée)"
      >
        <Check className="h-4 w-4" />
      </button>
      <button
        onClick={handleCancel}
        disabled={isSaving}
        className="text-slate-400 hover:text-slate-600"
        title="Annuler (Échap)"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
