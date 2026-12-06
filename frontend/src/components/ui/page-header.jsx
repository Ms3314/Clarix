import { cn } from "@/lib/utils"

// Page title in the serif display face, with an optional subtitle and right-aligned actions.
export function PageHeader({ title, description, actions, className }) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5 mb-6", className)}>
      <div className="min-w-0">
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-foreground">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  )
}
