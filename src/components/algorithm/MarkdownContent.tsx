import { isValidElement, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeRaw from 'rehype-raw'
import rehypeHighlight from 'rehype-highlight'
import rehypeSlug from 'rehype-slug'
import { Icon } from '../Icon'
import { resolveAlgoImage } from '../../lib/algo'

/** 代码块：从 code 节点的 className 里取语言，右上角提供复制 */
function CodeBlock({ children }: { children: ReactNode }) {
  const preRef = useRef<HTMLPreElement>(null)
  const timerRef = useRef<number | undefined>(undefined)
  const [copied, setCopied] = useState(false)

  useEffect(() => () => window.clearTimeout(timerRef.current), [])

  let language = 'code'
  const child = Array.isArray(children) ? children[0] : children
  if (isValidElement(child)) {
    const className = (child.props as { className?: string }).className ?? ''
    const match = /language-([\w-]+)/.exec(className)
    if (match) language = match[1]
  }

  const copy = async () => {
    const text = preRef.current?.innerText ?? ''
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      /* 剪贴板被拒绝时保持按钮原状 */
    }
  }

  return (
    <div className="algo-code">
      <div className="algo-code-head">
        <span className="algo-code-lang">{language}</span>
        <button type="button" className="algo-code-copy" onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} size={13} aria-hidden="true" />
          <span>{copied ? '已复制' : '复制'}</span>
        </button>
      </div>
      <pre ref={preRef}>{children}</pre>
    </div>
  )
}

interface MarkdownContentProps {
  content: string
  onImageClick: (src: string) => void
  /** 是否允许渲染原始 HTML（仅少数语雀导出文档需要，避免把 List<TreeNode> 之类文本误判成标签） */
  allowHtml?: boolean
}

/** 算法教程正文：react-markdown + GFM + 代码高亮 + 标题锚点 */
export function MarkdownContent({ content, onImageClick, allowHtml = false }: MarkdownContentProps) {
  const components = useMemo<Components>(
    () => ({
      pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
      img: ({ src, alt }) => {
        if (typeof src !== 'string') return null
        const resolved = resolveAlgoImage(src)
        return (
          <button
            type="button"
            className="algo-doc-image"
            onClick={() => onImageClick(resolved)}
            aria-label={`查看大图：${alt || '文档配图'}`}
          >
            <img src={resolved} alt={alt || ''} loading="lazy" decoding="async" />
          </button>
        )
      },
      a: ({ href, children }) => {
        if (href?.startsWith('#')) {
          return (
            <a
              href={href}
              onClick={(event) => {
                event.preventDefault()
                const target = document.getElementById(decodeURIComponent(href.slice(1)))
                target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }}
            >
              {children}
            </a>
          )
        }
        const external = Boolean(href && /^https?:/i.test(href))
        return (
          <a
            href={href}
            target={external ? '_blank' : undefined}
            rel={external ? 'noreferrer noopener' : undefined}
          >
            {children}
          </a>
        )
      },
      table: ({ children }) => (
        <div className="algo-table-wrap">
          <table>{children}</table>
        </div>
      ),
    }),
    [onImageClick],
  )

  return (
    <div className="algo-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={
          allowHtml
            ? [rehypeRaw, rehypeSlug, [rehypeHighlight, { detect: true, ignoreMissing: true }]]
            : [rehypeSlug, [rehypeHighlight, { detect: true, ignoreMissing: true }]]
        }
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}

export default MarkdownContent
