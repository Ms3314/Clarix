import * as React from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"

const fieldBase =
  "w-full rounded-lg border border-input bg-card text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive"

const Input = React.forwardRef(({ className, type, ...props }, ref) => (
  <input ref={ref} type={type} className={cn(fieldBase, "h-10 px-3 file:border-0 file:bg-transparent file:text-sm file:font-medium", className)} {...props} />
))
Input.displayName = "Input"

const Textarea = React.forwardRef(({ className, ...props }, ref) => (
  <textarea ref={ref} className={cn(fieldBase, "min-h-[80px] px-3 py-2 leading-relaxed resize-y", className)} {...props} />
))
Textarea.displayName = "Textarea"

// Native select, styled to match the other fields (keeps mobile pickers and avoids another dependency).
const Select = React.forwardRef(({ className, wrapperClassName, children, ...props }, ref) => (
  <div className={cn("relative", wrapperClassName)}>
    <select ref={ref} className={cn(fieldBase, "h-10 appearance-none cursor-pointer pl-3 pr-9", className)} {...props}>
      {children}
    </select>
    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
  </div>
))
Select.displayName = "Select"

const Label = React.forwardRef(({ className, ...props }, ref) => (
  <label ref={ref} className={cn("block text-sm font-medium text-soft mb-1.5", className)} {...props} />
))
Label.displayName = "Label"

export { Input, Textarea, Select, Label }

export function Checkbox({ children, className, ...props }) {
  return (
    <label className={cn("flex items-center gap-2 text-sm text-soft cursor-pointer", className)}>
      <input type="checkbox" className="size-4 shrink-0 cursor-pointer accent-primary" {...props} />
      <span>{children}</span>
    </label>
  )
}
