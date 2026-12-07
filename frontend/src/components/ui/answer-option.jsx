import { cn } from "@/lib/utils"

const STATES = {
  idle: { box: "border-input", dot: "bg-muted text-muted-foreground", tag: "text-muted-foreground" },
  selected: { box: "border-primary bg-primary/10", dot: "bg-primary text-primary-foreground", tag: "text-brand" },
  correct: { box: "border-success bg-success/10", dot: "bg-primary text-primary-foreground", tag: "text-success" },
  wrong: { box: "border-destructive bg-destructive/10", dot: "bg-destructive text-destructive-foreground", tag: "text-destructive" },
}

// One quiz answer. A button when `onClick` is given, otherwise read-only.
// `tag` says in words what the colour means ("Correct answer", "Your answer").
export function AnswerOption({ letter, state = "idle", tag, onClick, children }) {
  const styles = STATES[state]
  const Comp = onClick ? "button" : "div"
  return (
    <Comp
      {...(onClick && { type: "button", onClick, "aria-pressed": state === "selected" })}
      className={cn(
        "flex min-h-11 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm text-foreground",
        styles.box,
        onClick && "cursor-pointer transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      )}
    >
      <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full text-2xs font-semibold", styles.dot)}>{letter}</span>
      <span className="min-w-0 break-words">{children}</span>
      {tag && <span className={cn("ml-auto shrink-0 text-xs font-semibold", styles.tag)}>{tag}</span>}
    </Comp>
  )
}
