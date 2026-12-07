import { Check, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

// Small selector inside the message box. options: [{ id, name }]; an id of null is allowed.
export default function PickerMenu({ label, icon, options, value, onChange }) {
  const Icon = icon
  const current = options.find((o) => o.id === value) || options[0]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={`${label}: ${current?.name}`} className="min-w-0 max-w-[50%]">
          <Icon />
          <span className="truncate">{current?.name}</span>
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="max-h-72 w-64 overflow-y-auto rounded-xl border-border bg-card shadow-float">
        <DropdownMenuLabel className="text-2xs uppercase tracking-widest text-muted-foreground">{label}</DropdownMenuLabel>
        {options.map((o) => (
          <DropdownMenuItem key={String(o.id)} onSelect={() => onChange(o.id)} className="cursor-pointer gap-2 rounded-lg">
            <Icon className="size-4 shrink-0 text-brand" />
            <span className="min-w-0 flex-1 truncate">{o.name}</span>
            {o.id === value && <Check className="size-4 shrink-0" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
