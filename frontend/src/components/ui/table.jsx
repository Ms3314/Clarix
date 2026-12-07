import { cn } from "@/lib/utils"

// A table in a card that scrolls sideways on narrow screens.
export function Table({ columns, children, className }) {
  return (
    <div className={cn("overflow-x-auto rounded-xl border border-border bg-card shadow-card", className)}>
      <table className="w-full text-left text-sm">
        <thead className="bg-surface">
          <tr>
            {columns.map((c) => (
              <th key={c} className="px-4 py-3 text-2xs font-semibold uppercase tracking-widest text-muted-foreground">{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

export function Td({ className, ...props }) {
  return <td className={cn("border-t border-border px-4 py-3", className)} {...props} />
}
