import { cn } from "@/lib/utils"

// Simple controlled tab strip: <Tabs value onChange tabs={[{ key, label, count }]} />
export function Tabs({ value, onChange, tabs, className }) {
  return (
    <div role="tablist" className={cn("flex gap-1 overflow-x-auto border-b border-border", className)}>
      {tabs.map((t) => {
        const key = t.key ?? t
        const active = key === value
        return (
          <button
            key={key}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(key)}
            className={cn(
              "relative whitespace-nowrap px-4 py-2.5 text-sm font-medium cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-t-lg",
              active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {t.label ?? t}
            {t.count != null && <span className="ml-1.5 text-xs text-muted-foreground">{t.count}</span>}
            {active && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary" />}
          </button>
        )
      })}
    </div>
  )
}
