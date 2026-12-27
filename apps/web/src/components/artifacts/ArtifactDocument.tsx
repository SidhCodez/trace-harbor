import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { confidenceTags, type ConfidenceTag } from '@trace-harbor/contracts'
import { ConfidenceBadge } from '@/components/confidence'

/** Repository text is untrusted. Render documents, never embedded HTML or remote media. */
export function ArtifactDocument({ markdown }: { markdown: string }) {
  return <article className="artifact-document" aria-label="Original engine document">
    <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={{
      img: () => null,
      a: ({ href, children }) => href && /^https?:\/\//i.test(href)
        ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
        : <span>{children}</span>,
      h1: ({ children }) => <h2 className="artifact-title">{children}</h2>,
      h2: ({ children }) => <h3 className="artifact-section">{children}</h3>,
      h3: ({ children }) => <h4>{children}</h4>,
      h4: ({ children }) => <h5>{children}</h5>,
      h5: ({ children }) => <h6>{children}</h6>,
      table: ({ children }) => <div className="artifact-table-scroll" role="region" aria-label="Document table" tabIndex={0}><table>{children}</table></div>,
      pre: ({ children }) => <pre tabIndex={0} aria-label="Code block">{children}</pre>,
      code: ({ children, className, node }) => {
        const text = String(children)
        const tag = text.startsWith('[') && text.endsWith(']') ? text.slice(1, -1) : text
        const inline = node?.position && node.position.start.line === node.position.end.line
        return inline && confidenceTags.includes(tag as ConfidenceTag)
          ? <ConfidenceBadge tag={tag as ConfidenceTag} />
          : <code className={className}>{children}</code>
      },
    }}>{markdown}</ReactMarkdown>
  </article>
}
