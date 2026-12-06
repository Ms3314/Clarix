import ThemeToggle from '@/components/ThemeToggle'

// Centered card used by the standalone auth screens (forgot / reset password).
export default function AuthCard({ title, children }) {
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background px-4">
      <div className="absolute right-4 top-4"><ThemeToggle /></div>
      <div className="w-full max-w-[420px] rounded-2xl border border-border bg-card px-8 py-9 shadow-float">
        <h1 className="font-serif text-3xl font-semibold tracking-tight text-foreground">{title}</h1>
        {children}
      </div>
    </div>
  )
}
