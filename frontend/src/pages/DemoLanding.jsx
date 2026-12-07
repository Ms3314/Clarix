import { useState } from "react";
import { Link } from "react-router-dom";
import { BookOpenCheck, GraduationCap, Mail, MessageSquareQuote } from "lucide-react";
import api from "@/lib/api";
import ThemeToggle from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import Wordmark from "@/components/Wordmark";

const HIGHLIGHTS = [
  { icon: MessageSquareQuote, title: "A tutor that cites its sources", text: "Answers come from the class notes and past papers, with the pages and past-paper questions listed under each one." },
  { icon: BookOpenCheck, title: "Quizzes grounded in the notes", text: "Teachers generate questions from the uploaded material, each with an explanation and the line it came from." },
  { icon: GraduationCap, title: "Built for a real classroom", text: "Teachers, students, announcements, folders and invite codes, all in one place." },
];

export default function DemoLanding() {
  const [form, setForm] = useState({ email: "", name: "", company: "" });
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      await api.post("/demo/request", {
        email: form.email.trim(),
        name: form.name.trim() || null,
        company: form.company.trim() || null,
      });
      setSent(true);
    } catch (err) {
      setError(err.response?.status === 422 ? "That email address doesn't look right." : "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <Link to="/" className="text-foreground"><Wordmark /></Link>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Button asChild variant="outline" size="sm"><Link to="/login">Sign in</Link></Button>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl gap-10 px-6 pb-16 pt-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-start lg:pt-12">
        <section>
          <p className="text-sm font-medium text-brand">Live demo</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            An AI tutor that answers from your own class notes
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-soft">
            Clarix lets teachers upload notes and past papers, then lets students ask questions and get answers
            with the sources shown. Enter your email and we will send you a link to try it as a teacher or as a student.
          </p>
          <ul className="mt-8 space-y-5">
            {HIGHLIGHTS.map((h) => (
              <li key={h.title} className="flex gap-3">
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-brand"><h.icon className="size-5" /></span>
                <div>
                  <p className="text-sm font-medium text-foreground">{h.title}</p>
                  <p className="text-sm text-muted-foreground">{h.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border border-border bg-card p-7 shadow-float">
          {sent ? (
            <div role="status">
              <span className="flex size-11 items-center justify-center rounded-full bg-primary/10 text-brand"><Mail className="size-5" /></span>
              <h2 className="mt-4 text-xl font-semibold text-foreground">Check your inbox</h2>
              <p className="mt-2 text-sm leading-relaxed text-soft">
                If <span className="font-medium text-foreground">{form.email}</span> is a valid address, a demo link is on its way.
                It works for 30 minutes. Look in spam if you don't see it.
              </p>
            </div>
          ) : (
            <form onSubmit={submit} className="flex flex-col gap-4">
              <div>
                <h2 className="text-xl font-semibold text-foreground">Get demo access</h2>
                <p className="mt-1 text-sm text-muted-foreground">We email you a one-time link. No password needed.</p>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="demo-email">Email</Label>
                <Input id="demo-email" type="email" required placeholder="you@company.com" value={form.email} onChange={set("email")} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="demo-name">Name <span className="text-muted-foreground">(optional)</span></Label>
                  <Input id="demo-name" value={form.name} onChange={set("name")} maxLength={120} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="demo-company">Company <span className="text-muted-foreground">(optional)</span></Label>
                  <Input id="demo-company" value={form.company} onChange={set("company")} maxLength={120} />
                </div>
              </div>
              {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
              <Button type="submit" size="lg" disabled={loading || !form.email}>{loading ? "Sending…" : "Email me the demo link"}</Button>
              <p className="text-xs leading-relaxed text-muted-foreground">
                The demo uses sample data and resets every night. Tutor questions and quiz generation are limited each day.
                We only store your email, name and company so we know who looked.
              </p>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
