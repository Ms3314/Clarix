import { cn } from "@/lib/utils"

// One choice among a few, with an icon and an optional line of explanation.
export function OptionCard({ icon: Icon, title, description, selected, onClick, className }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "flex w-full cursor-pointer items-center gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-primary bg-primary/10" : "border-input bg-card hover:bg-muted",
        className
      )}
    >
      {Icon && (
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", selected ? "bg-primary/10 text-brand" : "bg-muted text-muted-foreground")}>
          <Icon className="size-4" />
        </span>
      )}
      <span className="min-w-0">
        <span className={cn("block text-sm font-medium", selected ? "text-brand" : "text-foreground")}>{title}</span>
        {description && <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span>}
      </span>
    </button>
  )
}
