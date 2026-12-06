import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

// Tutor answers are markdown. Styled with semantic tokens so light and dark both read well.
const components = {
  h1: ({ children }) => <h1 className="font-serif text-2xl font-semibold mt-5 mb-2 text-foreground">{children}</h1>,
  h2: ({ children }) => <h2 className="font-serif text-xl font-semibold mt-4 mb-2 text-foreground">{children}</h2>,
  h3: ({ children }) => <h3 className="text-lg font-semibold mt-3 mb-1 text-foreground">{children}</h3>,
  h4: ({ children }) => <h4 className="text-base font-semibold mt-2 mb-1 text-foreground">{children}</h4>,
  p: ({ children }) => <p className="text-base leading-relaxed mb-3 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="list-disc pl-5 mb-3 space-y-1 marker:text-muted-foreground">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pl-5 mb-3 space-y-1 marker:text-muted-foreground">{children}</ol>,
  li: ({ children }) => <li className="text-base leading-relaxed">{children}</li>,
  code: ({ children }) => <code className="rounded bg-muted px-1.5 py-0.5 text-sm font-mono text-foreground">{children}</code>,
  pre: ({ children }) => <pre className="mb-3 overflow-x-auto rounded-lg border border-border bg-muted p-3 text-sm font-mono [&_code]:bg-transparent [&_code]:p-0">{children}</pre>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 rounded-r-lg border-l-2 border-primary bg-primary/5 py-1 pl-3 text-soft italic">{children}</blockquote>
  ),
  hr: () => <hr className="my-4 border-border" />,
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">{children}</a>
  ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-lg border border-border">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="border-b border-border bg-muted">{children}</thead>,
  tr: ({ children }) => <tr className="border-b border-border last:border-0 even:bg-surface">{children}</tr>,
  th: ({ children }) => <th className="px-3 py-2 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">{children}</th>,
  td: ({ children }) => <td className="px-3 py-2 text-soft">{children}</td>,
}

export default function Markdown({ children }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{children}</ReactMarkdown>
}
