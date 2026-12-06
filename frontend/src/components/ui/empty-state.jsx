import { cn } from "@/lib/utils"

// Icon, title, optional description and action: the one empty state used everywhere.
export function EmptyState({ icon: Icon, title, description, action, className }) {
  return (
    <div className={cn("flex flex-col items-center justify-center text-center gap-3 px-6 py-12", className)}>
      {Icon && (
        <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-brand">
          <Icon className="size-6" strokeWidth={1.75} />
        </div>
      )}
      <h3 className="font-serif text-xl font-semibold text-foreground">{title}</h3>
      {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action}
    </div>
  )
}
