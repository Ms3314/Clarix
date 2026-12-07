import { Link } from "react-router-dom";
import { ArrowRight, Check, FileUp, Layers, MessageSquareText, ScanText, Search } from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";
import TutorPreview from "@/components/landing/TutorPreview";
import { Button } from "@/components/ui/button";

const REPO_URL = "https://github.com/Ms3314/Clarix";
const EVALS_WRITEUP_URL = "https://samilab.pages.dev/projects/clarix/#how-it-is-evaluated";

const NAV = [
  { href: "#product", label: "Product" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#evals", label: "Evals" },
];

const STEPS = [
  { icon: FileUp, title: "Upload", text: "A teacher adds notes and past papers as PDFs to a classroom.", tech: "Supabase Storage" },
  { icon: ScanText, title: "Read", text: "Text is extracted, with OCR for scanned or handwritten pages.", tech: "PyMuPDF, Tesseract" },
  { icon: Layers, title: "Index", text: "Notes are split into passages and papers into questions, one index per classroom.", tech: "OpenAI embeddings, Chroma" },
  { icon: Search, title: "Retrieve", text: "Each question pulls the five closest passages from that class only.", tech: "Dense search, top 5" },
  { icon: MessageSquareText, title: "Answer", text: "The model answers within the teacher's syllabus and the sources are listed.", tech: "DeepSeek via OpenRouter" },
];

// Dev-split results; see evals/results and context/evals.md before changing any number.
const METRICS = [
  { value: "55% → 77%", label: "Right passage in the top 5", note: "Early retrieval setup against the one the app uses now." },
  { value: "0.87", label: "Answer correctness", note: "Scored by an LLM judge against reference answers, out of 1." },
  { value: "0.97", label: "Faithfulness", note: "Share of claims that do not contradict the retrieved passages." },
  { value: "6 of 6", label: "Unanswerable questions declined", note: "Questions the textbook cannot answer." },
];

function SectionHeading({ eyebrow, title, children }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-2xs font-semibold uppercase tracking-widest text-brand">{eyebrow}</p>
      <h2 className="mt-3 text-balance text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{title}</h2>
      {children && <p className="mt-4 text-base leading-relaxed text-soft">{children}</p>}
    </div>
  );
}

function Feature({ eyebrow, title, text, points, reverse, children }) {
  return (
    <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
      <div className={reverse ? "lg:order-2" : undefined}>
        <p className="text-sm font-medium text-brand">{eyebrow}</p>
        <h3 className="mt-2 text-balance text-2xl font-semibold tracking-tight text-foreground">{title}</h3>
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
            <span className="shrink-0 text-2xs font-medium text-brand">Indexed</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TutorMock() {
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-border bg-card p-5 shadow-card">
        <p className="text-2xs font-semibold uppercase tracking-widest text-muted-foreground">In the notes</p>
        <p className="mt-2 text-sm text-foreground">Answers from the class material and lists the page or past-paper question it used.</p>
      </div>
      <div className="rounded-xl border border-border bg-card p-5 shadow-card">
        <p className="text-2xs font-semibold uppercase tracking-widest text-muted-foreground">On syllabus, not in the notes</p>
        <p className="mt-2 text-sm text-foreground">Says so first, then gives a short answer labelled as general knowledge.</p>
      </div>
      <div className="rounded-xl border border-border bg-card p-5 shadow-card">
        <p className="text-2xs font-semibold uppercase tracking-widest text-muted-foreground">Off syllabus</p>
        <p className="mt-2 text-sm text-foreground">Declines politely and says what the class does cover.</p>
      </div>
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
            <img src="/icon.png" alt="" className="size-7 object-contain" />
            Clarix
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
                <a href="#how-it-works">See how it works</a>
              </Button>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">We email you a one-time link. No password needed.</p>
            <div className="mt-14">
              <TutorPreview />
            </div>
          </div>
        </section>

        <section id="product" className="scroll-mt-24 px-6 py-20">
          <SectionHeading eyebrow="What it does" title="One place to teach, ask and practise" />
          <div className="mx-auto mt-16 flex max-w-5xl flex-col gap-20">
            <Feature
              eyebrow="Classrooms"
              title="Set up a class and share one code"
              text="Material, announcements and students stay together, and each class has its own search index."
              points={[
                "Join by invite code, open or with teacher approval",
                "Co-teachers, folders and announcements",
                "A built-in PDF viewer with saved annotations",
              ]}
            >
              <ClassroomMock />
            </Feature>
            <Feature
              reverse
              eyebrow="AI tutor"
              title="Answers that stay inside the syllabus"
              text="The tutor reads the teacher's syllabus and the passages it retrieved before it replies."
              points={[
                "Source chips open the cited PDF at that page",
                "Past exam questions are cited by paper and number",
                "Saved conversations for every student",
              ]}
            >
              <TutorMock />
            </Feature>
            <Feature
              eyebrow="Quizzes"
              title="Questions written from the notes"
              text="Pick a topic, a difficulty and a length. A second model checks each answer key against the notes, and questions it cannot confirm are dropped."
              points={[
                "Teachers see an explanation and the quoted line for every AI question",
                "Write or edit questions by hand",
                "Server-side grading, one attempt each, with a leaderboard",
              ]}
            >
              <QuizMock />
            </Feature>
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-24 border-y border-border bg-surface px-6 py-20">
          <SectionHeading eyebrow="How it works" title="From a PDF to a cited answer">
            A retrieval pipeline on FastAPI and React. No model is trained on your material.
          </SectionHeading>
          <ol className="mx-auto mt-12 grid max-w-6xl gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {STEPS.map((step, i) => (
              <li key={step.title} className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-card">
                <div className="flex items-center justify-between">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-brand"><step.icon className="size-5" /></span>
                  <span className="text-xs font-medium text-muted-foreground">0{i + 1}</span>
                </div>
                <h3 className="mt-4 text-base font-semibold text-foreground">{step.title}</h3>
                <p className="mt-1.5 flex-1 text-sm leading-relaxed text-soft">{step.text}</p>
                <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">{step.tech}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="evals" className="scroll-mt-24 px-6 py-20">
          <SectionHeading eyebrow="Evals" title="Measured before it shipped">
            Retrieval settings, the model and the prompt were each chosen by running them against a fixed set of
            questions written from an operating systems textbook.
          </SectionHeading>
          <dl className="mx-auto mt-12 grid max-w-5xl gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
            {METRICS.map((m) => (
              <div key={m.label} className="flex flex-col bg-card p-6">
                <dt className="order-2 mt-3 text-sm font-medium text-foreground">{m.label}</dt>
                <dd className="order-1 text-3xl font-semibold tracking-tight text-brand">{m.value}</dd>
                <dd className="order-3 mt-1.5 text-xs leading-relaxed text-muted-foreground">{m.note}</dd>
              </div>
            ))}
          </dl>
          <p className="mx-auto mt-5 max-w-2xl text-center text-xs leading-relaxed text-muted-foreground">
            These are development-set results: the settings were tuned on the same questions, and the held-out set
            has not been run yet.{" "}
            <a href={EVALS_WRITEUP_URL} target="_blank" rel="noreferrer" className="font-medium text-brand hover:underline">
              Read how we tested it
            </a>
          </p>
        </section>

        <section className="px-6 pb-20">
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
          <p>Clarix. Where teachers teach, and AI amplifies.</p>
          <div className="flex gap-6">
            <Link to="/demo" className="hover:text-foreground">Demo</Link>
            <Link to="/login" className="hover:text-foreground">Sign in</Link>
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="hover:text-foreground">GitHub</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
