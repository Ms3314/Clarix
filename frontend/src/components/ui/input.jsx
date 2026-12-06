import * as React from "react"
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
const Select = React.forwardRef(({ className, children, ...props }, ref) => (
  <select ref={ref} className={cn(fieldBase, "h-10 pl-3 pr-8 appearance-none cursor-pointer bg-no-repeat bg-[right_0.6rem_center] bg-[length:1rem] bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%23999%22 stroke-width=%222%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22><path d=%22m6 9 6 6 6-6%22/></svg>')]", className)} {...props}>
    {children}
  </select>
))
Select.displayName = "Select"

const Label = React.forwardRef(({ className, ...props }, ref) => (
  <label ref={ref} className={cn("block text-sm font-medium text-soft mb-1.5", className)} {...props} />
))
Label.displayName = "Label"

export { Input, Textarea, Select, Label }
