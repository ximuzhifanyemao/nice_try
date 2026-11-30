import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { createPortal } from 'react-dom'
import GithubSlugger from 'github-slugger'
import { useAuth } from '../contexts/AuthContext'
import { Icon } from '../components/Icon'
import { MarkdownContent } from '../components/algorithm/MarkdownContent'
import { useAlgoProgress } from '../lib/algoProgress'
import {
  ALGO_KIND_META,
  formatAlgoNumber,
  getAlgoDoc,
  getAlgoNeighbors,
  type AlgoDocKind,
} from '../lib/algo'
import './algorithm.css'

/** 阅读页难度标签配色（与总览页保持一致） */
const KIND_TONE: Record<AlgoDocKind, string> = {
  bronze: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300',
  silver: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-500/30 dark:bg-slate-500/15 dark:text-slate-300',
  gold: 'border-yellow-200 bg-yellow-50 text-yellow-700 dark:border-yellow-500/30 dark:bg-yellow-500/10 dark:text-yellow-300',
  challenge: 'border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300',
  extra: 'border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-500/30 dark:bg-teal-500/10 dark:text-teal-300',
  lesson: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300',
  intro: 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-300',
}

interface TocItem {
  id: string
  text: string
  depth: 2 | 3
}

/** 去掉标题里的行内 Markdown 语法，得到 rehype 渲染后的纯文本 */
function headingPlainText(raw: string): string {
  return raw
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/~~([^~]*)~~/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|[\s(])\*([^*]+)\*(?=$|[\s).,，。])/g, '$1$2')
    .replace(/(^|[\s(])_([^_]+)_(?=$|[\s).,，。])/g, '$1$2')
    .replace(/\\([\\`*{}[\]()#+\-.!_><&])/g, '$1')
    .trim()
}

/**
 * 从 Markdown 提取 2-3 级标题。
 *
 * rehype-slug 会对全文所有标题按顺序调用 github-slugger，因此这里也必须
 * 对所有标题（含 h1/h4）依次 slug，只把 h2/h3 放进目录，保证 id 完全一致。
 */
function extractToc(markdown: string): TocItem[] {
  const slugger = new GithubSlugger()
  const items: TocItem[] = []
  let fence: string | null = null

  for (const line of markdown.split('\n')) {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1][0]
      else if (fence === fenceMatch[1][0]) fence = null
      continue
    }
    if (fence) continue

    const heading = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (!heading) continue

    const depth = heading[1].length
    const text = headingPlainText(heading[2])
    if (!text) continue
    const id = slugger.slug(text)
    if (depth === 2 || depth === 3) items.push({ id, text, depth })
  }

  return items
}

/**
 * 单篇算法教程阅读页：正文、右侧目录、完成标记、上一篇/下一篇与图片灯箱。
 *
 * 路由由后续任务注册（/algorithm/doc/:id）；id 不在库里时给出返回总览的出口。
 */
export default function AlgorithmDoc() {
  const { id } = useParams<{ id: string }>()
  const doc = getAlgoDoc(id)
  const { user } = useAuth()
  const { completed, markComplete, setLastDoc } = useAlgoProgress(user?.id ?? null)
  const [lightbox, setLightbox] = useState<string | null>(null)
  const topRef = useRef<HTMLDivElement>(null)

  /* 进入文档：记录「上次阅读」，并把页面顶部滚回可见（兼容桌面内层滚动容器） */
  useEffect(() => {
    if (!doc) return
    setLastDoc(doc.id)
    const raf = requestAnimationFrame(() => {
      topRef.current?.scrollIntoView({ block: 'start' })
    })
    return () => cancelAnimationFrame(raf)
  }, [doc, setLastDoc])

  /* 灯箱打开时锁定页面滚动；Esc 关闭 */
  useEffect(() => {
    if (!lightbox) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLightbox(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previous
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [lightbox])

  const toc = useMemo(() => extractToc(doc?.content ?? ''), [doc?.content])
  /** 仅语雀导出的富文本折叠块需要解析原始 HTML；普通文档保持纯 Markdown 渲染 */
  const allowHtml = Boolean(doc && (doc.content.includes('<details') || doc.content.includes('class="ne-')))

  if (!doc) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <p className="text-lg font-semibold text-gray-800 dark:text-slate-100">这篇教程不在课程里</p>
        <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">链接可能已失效，或者文档已被移除。</p>
        <Link to="/algorithm" className="btn-primary mt-5">
          返回总览
        </Link>
      </div>
    )
  }

  const done = !!completed[doc.id]
  const meta = ALGO_KIND_META[doc.kind]
  const { prev, next } = getAlgoNeighbors(doc.id)

  return (
    <div ref={topRef} className="mx-auto w-full max-w-6xl px-4 py-3 sm:py-4">
      <Link
        to="/algorithm"
        className="inline-flex items-center gap-1 text-xs text-gray-500 transition-colors hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
      >
        <Icon name="arrowLeft" size={14} />
        返回总览
      </Link>

      <header className="mt-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
            {doc.levelLabel}
          </span>
          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${KIND_TONE[doc.kind]}`}>
            {meta.label}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
              done
                ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300'
                : 'bg-gray-100 text-gray-500 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            {done && <Icon name="check" size={12} />}
            {done ? '已完成' : '未完成'}
          </span>
        </div>
        <h1 className="mt-2 text-xl font-bold leading-snug text-gray-900 dark:text-slate-50 sm:text-2xl">
          {doc.title}
        </h1>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <Icon name="clock" size={13} />
            {doc.readingMinutes} 分钟
          </span>
          <span className="num">{formatAlgoNumber(doc.chars)} 字</span>
          {doc.imageCount > 0 && <span className="num">{doc.imageCount} 张图</span>}
        </p>
        <p className="mt-0.5 truncate text-xs text-gray-400 dark:text-slate-500">
          {doc.levelLabel} · {doc.levelTitle}
        </p>
      </header>

      <div className="mt-4 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_220px]">
        <div className="min-w-0">
          <article className="rounded-2xl border border-gray-100 bg-white px-4 py-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900/40 dark:shadow-none sm:px-7 sm:py-7">
            <MarkdownContent content={doc.content} onImageClick={setLightbox} allowHtml={allowHtml} />
          </article>

          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={() => markComplete(doc.id)}
              className={`${done ? 'btn-ghost' : 'btn-primary'} w-full sm:w-auto`}
            >
              <Icon name="check" size={16} />
              {done ? '取消完成' : '标记完成'}
            </button>
          </div>

          {(prev || next) && (
            <nav className="mt-4 grid gap-3 sm:grid-cols-2">
              {prev && (
                <Link to={`/algorithm/doc/${prev.id}`} className="card-hover block p-3">
                  <span className="flex items-center gap-1 text-[11px] text-gray-400 dark:text-slate-500">
                    <Icon name="arrowLeft" size={12} />
                    上一篇
                  </span>
                  <span className="mt-0.5 block truncate text-xs font-medium text-gray-700 dark:text-slate-200">
                    {prev.title}
                  </span>
                </Link>
              )}
              {next && (
                <Link
                  to={`/algorithm/doc/${next.id}`}
                  className={`card-hover block p-3 ${prev ? '' : 'sm:col-start-2 sm:text-right'}`}
                >
                  <span className="flex items-center gap-1 text-[11px] text-gray-400 dark:text-slate-500 sm:justify-end">
                    下一篇
                    <Icon name="arrowRight" size={12} />
                  </span>
                  <span className="mt-0.5 block truncate text-xs font-medium text-gray-700 dark:text-slate-200">
                    {next.title}
                  </span>
                </Link>
              )}
            </nav>
          )}
        </div>

        {toc.length > 0 && (
          <aside className="hidden xl:block">
            <div className="sticky top-4 rounded-2xl border border-gray-100 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/40">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-slate-200">
                <Icon name="list" size={14} />
                本篇目录
              </p>
              <nav className="mt-2 max-h-[calc(100vh-180px)] overflow-y-auto">
                {toc.map((item) => (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={(event) => {
                      event.preventDefault()
                      document.getElementById(item.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }}
                    title={item.text}
                    className={`block truncate rounded-md py-1 pr-1 text-xs text-gray-500 transition-colors hover:bg-gray-50 hover:text-indigo-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-300 ${
                      item.depth === 3 ? 'pl-5' : 'pl-2 font-medium'
                    }`}
                  >
                    {item.text}
                  </a>
                ))}
              </nav>
            </div>
          </aside>
        )}
      </div>

      {lightbox &&
        createPortal(
          <div
            className="fixed inset-0 z-[95] flex items-center justify-center bg-black/80 p-4"
            onClick={() => setLightbox(null)}
            role="dialog"
            aria-modal="true"
            aria-label="查看大图"
          >
            <button
              type="button"
              onClick={() => setLightbox(null)}
              aria-label="关闭"
              className="absolute right-4 top-4 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
            >
              <Icon name="x" size={18} strokeWidth={2.2} />
            </button>
            <img
              src={lightbox}
              alt="教程大图"
              onClick={(event) => event.stopPropagation()}
              className="max-h-full max-w-full rounded-xl object-contain"
            />
          </div>,
          document.body,
        )}
    </div>
  )
}
