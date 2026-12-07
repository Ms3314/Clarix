import { cn } from "@/lib/utils"

// On/off setting that applies to the form it sits in.
export function Switch({ checked, onChange, label, className }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        checked ? "bg-primary" : "bg-input",
        className
      )}
    >
      <span className={cn("absolute left-0.5 top-0.5 size-5 rounded-full bg-primary-foreground shadow-card transition-transform", checked && "translate-x-5")} />
    </button>
  )
}
