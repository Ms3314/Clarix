// "See it in action": screenshots of the demo classroom. Drop files into src/assets/shots as
// <name>-light.webp and <name>-dark.webp; each name listed in SHOTS shows up automatically.
import { useTheme } from "@/components/theme-provider";

const files = import.meta.glob("@/assets/shots/*.{webp,png}", { eager: true, import: "default" });

const SHOTS = [
  { name: "tutor", title: "Answers with sources", text: "Ask a question and see exactly where in the notes it came from." },
  { name: "dashboard", title: "Everything in one place", text: "Your classes and resources at a glance." },
  { name: "classroom", title: "A classroom that runs itself", text: "Notes, announcements and quizzes, shared with one code." },
  { name: "quiz", title: "Quizzes from your notes", text: "Review, edit and share in minutes." },
];

const find = (name, mode) =>
  Object.entries(files).find(([path]) => path.endsWith(`/${name}-${mode}.webp`) || path.endsWith(`/${name}-${mode}.png`))?.[1];

export default function Gallery() {
  const { theme } = useTheme();
  const mode = theme === "dark" ? "dark" : "light";
  const items = SHOTS.map((s) => ({ ...s, src: find(s.name, mode) || find(s.name, "light") })).filter((s) => s.src);
  if (!items.length) return null;

  return (
    <section id="gallery" className="scroll-mt-24 px-6 py-20">
      <div className="mx-auto max-w-2xl text-center">
        <p className="text-2xs font-semibold uppercase tracking-widest text-brand">See it in action</p>
        <h2 className="mt-3 text-balance text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
          A look inside a Clarix classroom
        </h2>
      </div>
      <div className="mx-auto mt-14 grid max-w-5xl gap-10 md:grid-cols-2">
        {items.map((s) => (
          <figure key={s.name}>
            <img
              src={s.src}
              alt={`${s.title}: screenshot of the Clarix demo classroom`}
              width={1800}
              height={1125}
              loading="lazy"
              decoding="async"
              className="w-full rounded-2xl border border-border shadow-card"
            />
            <figcaption className="mt-3">
              <p className="text-base font-semibold text-foreground">{s.title}</p>
              <p className="text-sm text-soft">{s.text}</p>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
