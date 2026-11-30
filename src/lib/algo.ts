import rawLibrary from '../data/algo/library.json'

/**
 * 算法通关村（编程导航第 3 期）的静态数据与纯函数工具。
 *
 * 数据由 scripts/import-algorithm-content.mjs 从源项目导入到
 * src/data/algo/library.json；图片统一放在 public/algo/images。
 * 这里只做类型收敛、索引和进度计算等无副作用逻辑。
 */

export type AlgoDocKind = 'bronze' | 'silver' | 'gold' | 'challenge' | 'extra' | 'lesson' | 'intro'

export interface AlgoDoc {
  id: string
  title: string
  levelKey: string
  levelLabel: string
  levelTitle: string
  kind: AlgoDocKind
  content: string
  plain: string
  chars: number
  imageCount: number
  readingMinutes: number
}

export interface AlgoLevel {
  key: string
  label: string
  title: string
  order: number
  docIds: string[]
}

export interface AlgoLibrary {
  book: { title: string; subtitle: string; edition: string; source: string }
  stats: { docs: number; chars: number; images: number; imageBytes: number }
  startDocId: string | null
  live: { label: string; title: string; docIds: string[] } | null
  levels: AlgoLevel[]
  readingOrder: string[]
  docs: AlgoDoc[]
}

/** vite-env.d.ts 把 *.json 声明为 unknown，这里统一收敛成算法库类型 */
export const algoLibrary = rawLibrary as unknown as AlgoLibrary
export const algoDocs = algoLibrary.docs
export const algoDocMap = new Map(algoDocs.map((doc) => [doc.id, doc]))
export const algoLevelMap = new Map(algoLibrary.levels.map((level) => [level.key, level]))
export const algoReadingIndex = new Map(algoLibrary.readingOrder.map((id, index) => [id, index]))

export const ALGO_KIND_META: Record<AlgoDocKind, { label: string; tone: string }> = {
  bronze: { label: '青铜', tone: 'bronze' },
  silver: { label: '白银', tone: 'silver' },
  gold: { label: '黄金', tone: 'gold' },
  challenge: { label: '挑战', tone: 'challenge' },
  extra: { label: '补充', tone: 'extra' },
  lesson: { label: '精讲', tone: 'lesson' },
  intro: { label: '导读', tone: 'intro' },
}

export function getAlgoDoc(id?: string | null): AlgoDoc | undefined {
  return id ? algoDocMap.get(id) : undefined
}

export function getAlgoLevel(key?: string | null): AlgoLevel | undefined {
  return key ? algoLevelMap.get(key) : undefined
}

export function getAlgoLevelDocs(level: AlgoLevel): AlgoDoc[] {
  return level.docIds
    .map((id) => algoDocMap.get(id))
    .filter((doc): doc is AlgoDoc => !!doc)
}

/** 按阅读顺序取上一篇 / 下一篇 */
export function getAlgoNeighbors(id: string): { prev?: AlgoDoc; next?: AlgoDoc } {
  const index = algoReadingIndex.get(id)
  if (index === undefined) return {}
  const { readingOrder } = algoLibrary
  return {
    prev: getAlgoDoc(readingOrder[index - 1]),
    next: getAlgoDoc(readingOrder[index + 1]),
  }
}

export function getAlgoLevelProgress(
  level: AlgoLevel,
  completed: Record<string, string>,
): { done: number; total: number; percent: number } {
  const docs = getAlgoLevelDocs(level)
  const total = docs.length
  const done = docs.filter((doc) => !!completed[doc.id]).length
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 }
}

export function getAlgoOverallProgress(
  completed: Record<string, string>,
): { done: number; total: number; percent: number } {
  const total = algoDocs.length
  let done = 0
  for (const id of Object.keys(completed)) {
    if (algoDocMap.has(id)) done += 1
  }
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 }
}

/**
 * 找「继续学习」的文档：
 * 1. 上次打开的文档还没完成，直接继续；
 * 2. 否则从它之后按阅读顺序循环找第一篇未完成；
 * 3. 全部完成时回到上次打开的文档（没有则第一篇）。
 */
export function getAlgoContinueDoc(
  completed: Record<string, string>,
  lastDocId: string | null | undefined,
): AlgoDoc | undefined {
  const lastDoc = getAlgoDoc(lastDocId)
  if (lastDoc && !completed[lastDoc.id]) return lastDoc

  const { readingOrder } = algoLibrary
  const start = lastDoc ? (algoReadingIndex.get(lastDoc.id) ?? -1) : -1
  for (let step = 1; step <= readingOrder.length; step += 1) {
    const index = start >= 0 ? (start + step) % readingOrder.length : step - 1
    const doc = getAlgoDoc(readingOrder[index])
    if (doc && !completed[doc.id]) return doc
  }
  return lastDoc ?? algoDocs[0]
}

/** 把内容里的图片引用解析到实际部署基址 */
export function resolveAlgoImage(src: string): string {
  const value = src.trim()
  if (!value) return value
  if (/^(?:https?:|data:|blob:|\/\/)/i.test(value)) return value

  const base = (import.meta.env.VITE_ALGO_IMAGE_BASE || '/algo/images').replace(/\/+$/, '')
  const match = value.match(/^(?:\/?content\/images|\/?algo\/images|images)\/(.+)$/)
  return match ? `${base}/${match[1]}` : value
}

/** 数字展示：一万以上用「万」，其它加千分位 */
export function formatAlgoNumber(n: number): string {
  if (!Number.isFinite(n)) return '0'
  if (n >= 10000) return `${Number((n / 10000).toFixed(1))} 万`
  return n.toLocaleString('zh-CN')
}
