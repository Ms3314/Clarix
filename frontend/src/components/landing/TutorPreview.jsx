import { useState } from "react";
import { FileText, ScrollText } from "lucide-react";
import { cn } from "@/lib/utils";

// Static examples based on the demo classroom's sample notes (backend/demo_seed.py). Nothing here calls the API.
const NOTES = "DSA lecture notes (sample).pdf";
const PAPER = "DSA question paper 2023 (sample).pdf";

const EXAMPLES = [
  {
    tab: "Quicksort",
    question: "When does quicksort become O(n²) and how do I avoid it?",
    answer: [
      "Quicksort degrades to O(n²) when the pivot is bad on every step. Your notes give the example of already sorted input, where each partition removes only one element.",
      "To avoid it, pick the pivot more carefully, for example a random element or the median of three.",
    ],
    sources: [
      { kind: "notes", label: `${NOTES}, p. 4`, passage: "Quicksort picks a pivot, partitions the array and sorts each side. It is O(n log n) on average and O(n²) in the worst case, for example with a poor pivot on already sorted input." },
      { kind: "pyq", label: `${PAPER} (2023, Q4)`, passage: "Q4. (10 marks) Explain quicksort. When does it degrade to O(n²) and how can that be avoided?" },
    ],
  },
  {
    tab: "Stack vs queue",
    question: "What is the difference between a stack and a queue?",
    answer: [
      "A stack is last in, first out: the newest element comes out first. A queue is first in, first out: the oldest comes out first.",
      "Stacks handle function calls and undo. Queues handle scheduling and breadth-first search.",
    ],
    sources: [
      { kind: "notes", label: `${NOTES}, p. 2`, passage: "A stack is last in, first out (LIFO). Its operations are push, pop and peek, each in O(1). A queue is first in, first out (FIFO)." },
      { kind: "pyq", label: `${PAPER} (2023, Q1)`, passage: "Q1. (5 marks) Explain the difference between a stack and a queue. Give one use of each." },
    ],
  },
  {
    tab: "Off topic",
    question: "Who won the cricket final last night?",
    answer: [
      "That is outside what this class covers, so I will leave it. I can help with arrays, linked lists, stacks, queues, trees and sorting.",
    ],
    sources: [],
  },
];

export default function TutorPreview() {
  const [active, setActive] = useState(0);
  const [source, setSource] = useState(0);
  const example = EXAMPLES[active];
  const passage = example.sources[source];

  const pick = (i) => {
    setActive(i);
    setSource(0);
  };

  return (
    <figure className="mx-auto max-w-3xl">
      <div className="overflow-hidden rounded-2xl border border-border bg-card text-left shadow-float">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <img src="/icon.png" alt="" className="size-6 rounded-md object-contain" />
            <span className="text-sm font-medium text-foreground">Data Structures and Algorithms</span>
          </div>
          <div className="flex gap-1.5" role="group" aria-label="Example questions">
            {EXAMPLES.map((e, i) => (
              <button
                key={e.tab}
                type="button"
                aria-pressed={i === active}
                onClick={() => pick(i)}
                className={cn(
                  "cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  i === active ? "border-primary bg-primary text-primary-foreground" : "border-border text-soft hover:border-primary hover:text-brand",
                )}
              >
                {e.tab}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-96 space-y-4 px-4 py-5 sm:px-6" aria-live="polite">
          <div className="flex justify-end">
            <p className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm leading-relaxed text-primary-foreground">{example.question}</p>
          </div>
          <div className="space-y-2.5 text-sm leading-relaxed text-foreground">
            {example.answer.map((line) => <p key={line}>{line}</p>)}
          </div>

          {passage && (
            <div>
              <p className="mb-1.5 text-2xs font-semibold uppercase tracking-widest text-muted-foreground">Sources</p>
              <div className="flex flex-wrap gap-1.5">
                {example.sources.map((s, i) => {
                  const Icon = s.kind === "pyq" ? ScrollText : FileText;
                  return (
                    <button
                      key={s.label}
                      type="button"
                      aria-pressed={i === source}
                      onClick={() => setSource(i)}
                      className={cn(
                        "inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        i === source ? "border-primary bg-primary/10 text-brand" : "border-border text-soft hover:border-primary",
                      )}
                    >
                      <Icon className="size-3 shrink-0" />
                      <span className="truncate">{s.label}</span>
                    </button>
                  );
                })}
              </div>
              <blockquote className="mt-3 rounded-xl border border-border bg-surface px-4 py-3 text-xs leading-relaxed text-soft">
                {passage.passage}
              </blockquote>
            </div>
          )}
        </div>
      </div>
      <figcaption className="mt-3 text-center text-xs text-muted-foreground">
        Example answers from the demo classroom's sample notes. Click a question or a source.
      </figcaption>
    </figure>
  );
}
