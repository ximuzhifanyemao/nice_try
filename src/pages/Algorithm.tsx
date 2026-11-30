import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { Icon } from '../components/Icon'
import { useAlgoProgress } from '../lib/algoProgress'
import {
  ALGO_KIND_META,
  algoDocs,
  algoLibrary,
  formatAlgoNumber,
  getAlgoContinueDoc,
  getAlgoDoc,
  getAlgoLevelDocs,
  getAlgoOverallProgress,
  type AlgoDoc,
  type AlgoDocKind,
} from '../lib/algo'
import { useWideLayout } from '../App'
import './algorithm.css'

/** 难度标签配色：只在本页使用的 Tailwind 映射 */
const KIND_TONE: Record<AlgoDocKind, string> = {
  bronze: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300',
  silver: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-500/30 dark:bg-slate-500/15 dark:text-slate-300',
  gold: 'border-yellow-200 bg-yellow-50 text-yellow-700 dark:border-yellow-500/30 dark:bg-yellow-500/10 dark:text-yellow-300',
  challenge: 'border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300',
  extra: 'border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-500/30 dark:bg-teal-500/10 dark:text-teal-300',
  lesson: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300',
  intro: 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-300',
}

/** 单篇文档行：完成状态 + 标题 + 难度标签 + 阅读时长 */
function DocRow({ doc, done }: { doc: AlgoDoc; done: boolean }) {
  return (
    <Link
      to={`/algorithm/doc/${doc.id}`}
      className="group flex items-center gap-2.5 px-3 py-2.5 transition-colors hover:bg-gray-50 dark:hover:bg-slate-800/60"
    >
      <span className={`shrink-0 ${done ? 'text-emerald-500' : 'text-gray-300 dark:text-slate-600'}`}>
        <Icon name="check" size={17} />
      </span>
      <span
        className={`min-w-0 flex-1 truncate text-[13.5px] ${
          done ? 'text-gray-400 line-through dark:text-slate-500' : 'text-gray-700 dark:text-slate-200'
        }`}
      >
        {doc.title}
      </span>
      <span
        className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${KIND_TONE[doc.kind]}`}
      >
        {ALGO_KIND_META[doc.kind].label}
      </span>
      <span className="flex shrink-0 items-center gap-0.5 text-[11px] text-gray-400 dark:text-slate-500">
        <Icon name="clock" size={11} />
        {doc.readingMinutes}
      </span>
    </Link>
  )
}

/** 关卡 / 分组卡片：标题 + 完成数 + 小进度条 + 文档清单 */
function LevelGroup({
  label,
  title,
  docs,
  completed,
}: {
  label: string
  title: string
  docs: AlgoDoc[]
  completed: Record<string, string>
}) {
  const done = docs.filter((doc) => !!completed[doc.id]).length
  const total = docs.length
  const percent = total ? Math.round((done / total) * 100) : 0

  return (
    <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900/40 dark:shadow-none">
      <header className="flex items-center gap-3 border-b border-gray-100 px-3.5 py-2.5 dark:border-slate-800">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-gray-400 dark:text-slate-500">{label}</p>
          <h2 className="truncate text-sm font-semibold text-gray-800 dark:text-slate-100">{title}</h2>
        </div>
        <span className="num shrink-0 text-xs tabular-nums text-gray-400 dark:text-slate-500">
          {done} / {total}
        </span>
      </header>
      <div className="h-1 w-full bg-gray-100 dark:bg-slate-800">
        <div
          className="h-full rounded-r-full bg-emerald-500 transition-all duration-300 dark:bg-emerald-400"
          style={{ width: `${percent}%` }}
        />
      </div>
      <ul className="divide-y divide-gray-100 dark:divide-slate-800">
        {docs.map((doc) => (
          <li key={doc.id}>
            <DocRow doc={doc} done={!!completed[doc.id]} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * 算法通关村总览：书名、总进度、继续学习、搜索与 23 个关卡分组。
 *
 * 数据全部来自静态 algoLibrary；进度用 useAlgoProgress 存在本机并跟随账号。
 */
export default function Algorithm() {
  const { user } = useAuth()
  const wide = useWideLayout()
  const { completed, lastDocId } = useAlgoProgress(user?.id ?? null)
  const [query, setQuery] = useState('')

  const overall = getAlgoOverallProgress(completed)
  const continueDoc = getAlgoContinueDoc(completed, lastDocId)

  /** 分组顺序：新手指引 → 23 个关卡 → 直播课笔记 */
  const groups = useMemo(() => {
    const list: { key: string; label: string; title: string; docs: AlgoDoc[] }[] = []
    const startDoc = getAlgoDoc(algoLibrary.startDocId)
    if (startDoc) list.push({ key: 'start', label: '开始', title: '新手指引', docs: [startDoc] })
    for (const level of algoLibrary.levels) {
      list.push({ key: level.key, label: level.label, title: level.title, docs: getAlgoLevelDocs(level) })
    }
    if (algoLibrary.live) {
      const liveDocs = algoLibrary.live.docIds
        .map((id) => getAlgoDoc(id))
        .filter((doc): doc is AlgoDoc => !!doc)
      list.push({ key: 'live', label: algoLibrary.live.label, title: algoLibrary.live.title, docs: liveDocs })
    }
    return list
  }, [])

  const keyword = query.trim().toLowerCase()
  /** 命中标题或正文；null 表示当前没有搜索 */
  const matches = useMemo(() => {
    if (!keyword) return null
    return algoDocs.filter(
      (doc) => doc.title.toLowerCase().includes(keyword) || doc.plain.toLowerCase().includes(keyword),
    )
  }, [keyword])
  const matchIds = useMemo(() => new Set((matches ?? []).map((doc) => doc.id)), [matches])

  const visibleGroups = matches
    ? groups
        .map((group) => ({ ...group, docs: group.docs.filter((doc) => matchIds.has(doc.id)) }))
        .filter((group) => group.docs.length > 0)
    : groups

  return (
    <div className={`mx-auto w-full ${wide ? 'max-w-[1180px]' : 'max-w-6xl'} px-4 py-3 sm:py-4`}>
      {/* 页头 */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <Link
            to="/"
            className="inline-flex items-center gap-1 text-xs text-gray-500 transition-colors hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400"
          >
            <Icon name="arrowLeft" size={14} />
            返回首页
          </Link>
          <h1 className="mt-1.5 flex flex-wrap items-center gap-2 text-xl font-bold text-gray-900 dark:text-slate-50 sm:text-2xl">
            {algoLibrary.book.title}
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
              {algoLibrary.book.subtitle}
            </span>
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-gray-500 dark:text-slate-400">
            按关卡从青铜到挑战循序渐进，配合直播课笔记与拓展内容，把算法模板练成肌肉记忆。
          </p>
        </div>
        <div className="shrink-0 rounded-xl border border-gray-100 bg-white px-3 py-2 text-xs text-gray-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
          <span className="num font-semibold text-gray-700 dark:text-slate-200">
            {algoLibrary.stats.docs} 篇
          </span>
          <span className="mx-1.5 text-gray-300 dark:text-slate-600">·</span>
          <span className="num font-semibold text-gray-700 dark:text-slate-200">
            {algoLibrary.levels.length} 个分组
          </span>
          <span className="mx-1.5 text-gray-300 dark:text-slate-600">·</span>
          <span className="num font-semibold text-gray-700 dark:text-slate-200">
            {formatAlgoNumber(algoLibrary.stats.chars)}字
          </span>
        </div>
      </header>

      {/* 总体进度 */}
      <section className="mt-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900/40 dark:shadow-none">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-xs text-gray-500 dark:text-slate-400">总体进度</p>
            <p className="mt-1 text-sm text-gray-600 dark:text-slate-300">
              已完成{' '}
              <span className="num text-lg font-bold text-indigo-600 dark:text-indigo-400">{overall.done}</span>
              <span className="num text-gray-400 dark:text-slate-500"> / {overall.total}</span>
            </p>
          </div>
          <span className="num text-2xl font-bold leading-none text-indigo-600 dark:text-indigo-400">
            {overall.percent}%
          </span>
        </div>
        <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-slate-700">
          <div
            className="h-full rounded-full bg-indigo-500 transition-all duration-300 dark:bg-indigo-400"
            style={{ width: `${overall.percent}%` }}
          />
        </div>
      </section>

      {/* 继续学习 */}
      {continueDoc && (
        <section className="mt-3 overflow-hidden rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/80 to-white p-4 dark:border-indigo-500/25 dark:from-indigo-500/10 dark:to-slate-900/40">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
              <Icon name="book" size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium tracking-wide text-indigo-500 dark:text-indigo-300">继续学习</p>
              <p className="mt-0.5 truncate text-sm font-semibold text-gray-800 dark:text-slate-100">
                {continueDoc.title}
              </p>
              <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-slate-400">
                {continueDoc.levelLabel} · {continueDoc.levelTitle}
              </p>
            </div>
            <Link to={`/algorithm/doc/${continueDoc.id}`} className="btn-primary shrink-0">
              继续学习
              <Icon name="arrowRight" size={15} />
            </Link>
          </div>
        </section>
      )}

      {/* 搜索 */}
      <div className="mt-4">
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-slate-500">
            <Icon name="search" size={16} />
          </span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索教程标题或正文…"
            aria-label="搜索算法教程"
            className="input pl-9 pr-10"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="清空搜索"
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
            >
              <Icon name="x" size={14} />
            </button>
          )}
        </div>
        {matches && (
          <p className="mt-2 text-xs text-gray-500 dark:text-slate-400">
            找到 <span className="num font-semibold text-indigo-600 dark:text-indigo-400">{matches.length}</span> 篇
          </p>
        )}
      </div>

      {/* 分组清单 */}
      {visibleGroups.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-gray-200 py-12 text-center dark:border-slate-700">
          <p className="text-sm text-gray-500 dark:text-slate-400">没有找到匹配的教程</p>
          <button type="button" onClick={() => setQuery('')} className="btn-ghost mt-3 text-xs">
            清空搜索
          </button>
        </div>
      ) : (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {visibleGroups.map((group) => (
            <LevelGroup
              key={group.key}
              label={group.label}
              title={group.title}
              docs={group.docs}
              completed={completed}
            />
          ))}
        </div>
      )}
    </div>
  )
}
