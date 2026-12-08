import { Link } from "react-router-dom";
import { ArrowRight, ArrowUpRight, Check } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";
import Gallery from "@/components/landing/Gallery";
import TutorPreview from "@/components/landing/TutorPreview";
import { Button } from "@/components/ui/button";
import Wordmark from "@/components/Wordmark";

// The only place that explains how Clarix is built and tested; keep this page about what people get.
const BUILD_STORY_URL = "https://samilab.pages.dev/projects/clarix/";

const NAV = [
  { href: "#teachers", label: "For teachers" },
  { href: "#students", label: "For students" },
  { href: "#gallery", label: "See it in action" },
];

function Feature({ title, text, points, reverse, children }) {
  return (
    <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
      <div className={reverse ? "lg:order-2" : undefined}>
        <h3 className="text-balance text-2xl font-semibold tracking-tight text-foreground">{title}</h3>
        <p className="mt-3 text-base leading-relaxed text-soft">{text}</p>
        <ul className="mt-5 space-y-2.5">
          {points.map((p) => (
            <li key={p} className="flex gap-2.5 text-sm text-soft">
              <Check className="mt-0.5 size-4 shrink-0 text-brand" />
              {p}
            </li>
          ))}
        </ul>
      </div>
      <div className="rounded-2xl border border-border bg-surface p-5 sm:p-8" aria-hidden="true">{children}</div>
    </div>
  );
}

function Audience({ id, eyebrow, title, className = "", children }) {
  return (
    <section id={id} className={`scroll-mt-24 px-6 py-20 ${className}`}>
      <div className="mx-auto max-w-2xl text-center">
        <p className="text-2xs font-semibold uppercase tracking-widest text-brand">{eyebrow}</p>
        <h2 className="mt-3 text-balance text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{title}</h2>
      </div>
      <div className="mx-auto mt-14 flex max-w-5xl flex-col gap-20">{children}</div>
    </section>
  );
}

function ClassroomMock() {
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-foreground">Data Structures and Algorithms</p>
          <p className="text-xs text-muted-foreground">Computer Science</p>
        </div>
        <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium tracking-widest text-brand">K7QX2M</span>
      </div>
      <div className="mt-4 flex gap-4 border-b border-border text-xs text-muted-foreground">
        <span className="border-b-2 border-primary pb-2 font-medium text-foreground">Resources</span>
        <span className="pb-2">Announcements</span>
        <span className="pb-2">Quizzes</span>
      </div>
      <ul className="mt-3 space-y-2">
        {["Unit 1: Lecture notes.pdf", "Unit 2: Trees and graphs.pdf", "Question paper 2023.pdf"].map((file) => (
          <li key={file} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
            <span className="truncate text-xs text-foreground">{file}</span>
            <span className="shrink-0 text-2xs font-medium text-brand">Ready</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TutorMock() {
  const cards = [
    ["From your class", "Answers come from the notes your teacher shared."],
    ["Easy to check", "See the page or past-paper question, and open it."],
    ["Stays on subject", "Off-topic questions are politely turned down."],
  ];
  return (
    <div className="space-y-3">
      {cards.map(([title, text]) => (
        <div key={title} className="rounded-xl border border-border bg-card p-5 shadow-card">
          <p className="text-2xs font-semibold uppercase tracking-widest text-muted-foreground">{title}</p>
          <p className="mt-2 text-sm text-foreground">{text}</p>
        </div>
      ))}
    </div>
  );
}

function QuizMock() {
  const options = ["Queue", "Stack", "Linked list", "Heap"];
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-card">
      <p className="text-2xs font-semibold uppercase tracking-widest text-muted-foreground">Teacher view</p>
      <p className="mt-2 text-sm font-medium text-foreground">Which data structure follows last in, first out?</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {options.map((o) => (
          <span
            key={o}
            className={o === "Stack"
              ? "flex items-center justify-between rounded-lg border border-primary bg-primary/10 px-3 py-2 text-xs font-medium text-brand"
              : "rounded-lg border border-border px-3 py-2 text-xs text-soft"}
          >
            {o}
            {o === "Stack" && <Check className="size-3.5" />}
          </span>
        ))}
      </div>
      <div className="mt-3 rounded-lg bg-surface px-3 py-2.5 text-xs leading-relaxed text-soft">
        <p>A stack removes the most recently added element first.</p>
        <p className="mt-1 italic text-muted-foreground">“A stack is last in, first out (LIFO).”</p>
      </div>
    </div>
  );
}

export default function Landing() {
  return (
    <div className="landing min-h-screen overflow-x-clip bg-background">
      <header className="sticky top-0 z-40 px-3 pt-3">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 rounded-2xl border border-border bg-card/85 py-2 pl-4 pr-2 shadow-card backdrop-blur">
          <Link to="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight text-foreground">
            <Wordmark className="h-7" />
          </Link>
          <nav className="hidden gap-7 md:flex" aria-label="Page sections">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className="text-sm text-soft transition-colors hover:text-foreground">{n.label}</a>
            ))}
          </nav>
          <div className="flex items-center gap-1.5">
            <ThemeToggle />
            <Button asChild variant="ghost" size="sm"><Link to="/login">Sign in</Link></Button>
            <Button asChild size="sm"><Link to="/demo">Try the demo</Link></Button>
          </div>
        </div>
      </header>

      <main>
        <section className="relative px-6 pb-20 pt-16 text-center sm:pt-24">
          <div className="landing-wash pointer-events-none absolute inset-x-0 -top-24 bottom-0" aria-hidden="true" />
          <div className="relative">
            <p className="inline-flex rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-soft">
              AI classroom platform for teachers and students
            </p>
            <h1 className="mx-auto mt-6 max-w-3xl text-balance text-4xl font-semibold leading-tight tracking-tight text-foreground sm:text-6xl sm:leading-[1.08]">
              A tutor that studies <span className="text-brand">your class notes</span>
            </h1>
            <p className="mx-auto mt-5 max-w-xl text-pretty text-base leading-relaxed text-soft sm:text-lg">
              Teachers upload notes and past papers. Students ask questions and get answers from that material,
              with the sources shown.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Button asChild size="lg" className="rounded-full">
                <Link to="/demo">Try the demo <ArrowRight /></Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="rounded-full">
                <a href="#teachers">See what you get</a>
              </Button>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">We email you a one-time link. No password needed.</p>
            <div className="mt-14">
              <TutorPreview />
            </div>
          </div>
        </section>

        <Audience id="teachers" eyebrow="For teachers" title="Spend less time repeating yourself">
          <Feature
            title="Your whole class in one place"
            text="Add your notes and past papers once, share a code, and your students are in."
            points={[
              "Invite with a code, and approve who joins if you like",
              "Announcements, folders and co-teachers",
              "Students can ask about your material at any hour",
            ]}
          >
            <ClassroomMock />
          </Feature>
          <Feature
            reverse
            title="A quiz from your notes in minutes"
            text="Pick a topic, a difficulty and a length. Review the questions, edit anything, and share it."
            points={[
              "Each generated question comes with the line it is based on",
              "Write your own questions whenever you want",
              "Marked automatically, with a class leaderboard",
            ]}
          >
            <QuizMock />
          </Feature>
        </Audience>

        <Audience id="students" eyebrow="For students" title="Study with a tutor that knows your syllabus" className="border-y border-border bg-surface/60">
          <Feature
            title="Ask what you did not catch in class"
            text="Get a clear answer from your own course material, not from somewhere on the internet."
            points={[
              "Sources under the answer, one tap from the page",
              "See which past exam questions cover the topic",
              "Your conversations are saved for revision",
            ]}
          >
            <TutorMock />
          </Feature>
        </Audience>

        <Gallery />

        <section className="px-6 py-20">
          <div className="mx-auto max-w-5xl rounded-2xl bg-primary px-6 py-14 text-center text-primary-foreground">
            <h2 className="text-balance text-3xl font-semibold tracking-tight">Try it as a teacher or a student</h2>
            <p className="mx-auto mt-3 max-w-lg text-base leading-relaxed text-primary-foreground/85">
              The demo has a sample classroom ready: notes, a past paper, a quiz and the tutor. It resets every night.
            </p>
            <Button asChild size="lg" className="mt-7 rounded-full bg-white text-primary hover:bg-white/90">
              <Link to="/demo">Try the demo <ArrowRight /></Link>
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t border-border px-6 py-8">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 text-sm text-muted-foreground">
          <p className="flex flex-wrap items-center gap-3"><Wordmark className="h-6 text-foreground" /> Where teachers teach, and AI amplifies.</p>
          <div className="flex flex-wrap gap-6">
            <Link to="/demo" className="hover:text-foreground">Demo</Link>
            <Link to="/login" className="hover:text-foreground">Sign in</Link>
            <a href={BUILD_STORY_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand hover:underline">
              How Clarix works <ArrowUpRight className="size-3.5" />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
