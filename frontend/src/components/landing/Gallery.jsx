// "See it in action": screenshots of the demo classroom. To add one, put <name>-light.webp and
// <name>-dark.webp in src/assets/shots, import both here and add an entry to SHOTS.
import { useTheme } from "@/components/theme-provider";
import tutorLight from "@/assets/shots/tutor-light.webp";
import tutorDark from "@/assets/shots/tutor-dark.webp";
import dashboardLight from "@/assets/shots/dashboard-light.webp";
import dashboardDark from "@/assets/shots/dashboard-dark.webp";
import classroomLight from "@/assets/shots/classroom-light.webp";
import classroomDark from "@/assets/shots/classroom-dark.webp";
import quizLight from "@/assets/shots/quiz-light.webp";
import quizDark from "@/assets/shots/quiz-dark.webp";

const SHOTS = [
  { name: "tutor", light: tutorLight, dark: tutorDark, title: "Answers with sources", text: "Ask a question and see exactly where in the notes it came from." },
  { name: "dashboard", light: dashboardLight, dark: dashboardDark, title: "Everything in one place", text: "Your classes and resources at a glance." },
  { name: "classroom", light: classroomLight, dark: classroomDark, title: "A classroom that runs itself", text: "Notes, announcements and quizzes, shared with one code." },
  { name: "quiz", light: quizLight, dark: quizDark, title: "Quizzes from your notes", text: "Review, edit and share in minutes." },
];

export default function Gallery() {
  const { theme } = useTheme();
  const mode = theme === "dark" ? "dark" : "light";
  const items = SHOTS.map((s) => ({ ...s, src: s[mode] }));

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
