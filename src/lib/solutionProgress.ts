/**
 * 「解题手册」的作答进度：本机保存每一题选过哪些选项、是否答对、作答时间。
 *
 * 只存选项字母，不存题目内容：题库更新后旧记录仍然可用，
 * 题号不存在的记录在读取时保留，但页面统计只按当前题库计算。
 */
import { readUserCache, writeUserCache } from './userScope'

export interface SolutionAnswer {
  /** 用户选择的选项字母，按 A→D 排序 */
  picked: string[]
  /** 提交时是否与标准答案一致 */
  correct: boolean
  /** 提交时间戳（毫秒） */
  at: number
}

export type SolutionProgress = Record<string, SolutionAnswer>

/**
 * 错题次数：题号 → 累计答错次数。
 * 与作答记录分开存，重做（清除作答）不会把累计次数清零。
 */
export type SolutionWrongCounts = Record<string, number>

/** 单题累计答错次数上限，防止异常数据把展示撑坏 */
const MAX_WRONG_TIMES = 999

const STORAGE_KEY = 'kaoyan_solution_progress_v1'
const RESUME_KEY = 'kaoyan_solution_resume_v1'
const LETTERS = ['A', 'B', 'C', 'D']

/** 把任意来源的选择收敛成 A–D 的去重升序数组 */
export function normalizePicked(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const picked = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string') continue
    const letter = item.trim().toUpperCase()
    if (LETTERS.includes(letter)) picked.add(letter)
  }
  return LETTERS.filter((letter) => picked.has(letter))
}

/** 判断一组选择是否与标准答案完全一致（多选必须不多不少） */
export function isSolutionCorrect(picked: string[], answer: string): boolean {
  const right = normalizePicked(answer.split(''))
  const mine = normalizePicked(picked)
  return mine.length === right.length && mine.every((letter, index) => letter === right[index])
}

/** 把任意来源（本机旧键 / 云端 JSON）的作答记录收敛成合法形状 */
export function sanitizeSolutionProgress(value: unknown): SolutionProgress {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: SolutionProgress = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!/^\d+$/.test(key)) continue
    if (!entry || typeof entry !== 'object') continue
    const item = entry as Partial<SolutionAnswer>
    const picked = normalizePicked(item.picked)
    if (!picked.length) continue
    result[key] = {
      picked,
      correct: item.correct === true,
      at: typeof item.at === 'number' && Number.isFinite(item.at) ? item.at : 0,
    }
  }
  return result
}

/**
 * 合并两端的作答记录：同一题按作答时间取较新的一份。
 * 用来处理「手机做一半、电脑做一半」以及重做后换设备的情况。
 */
export function mergeSolutionProgress(
  a: SolutionProgress,
  b: SolutionProgress,
): SolutionProgress {
  const merged: SolutionProgress = { ...a }
  for (const [key, answer] of Object.entries(b)) {
    const current = merged[key]
    if (!current || answer.at >= current.at) merged[key] = answer
  }
  return merged
}

/** 把任意来源（本机旧数据 / 云端 JSON）的错题次数收敛成「题号 → 正整数」 */
export function sanitizeWrongCounts(value: unknown): SolutionWrongCounts {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: SolutionWrongCounts = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!/^\d+$/.test(key)) continue
    if (typeof entry !== 'number' || !Number.isFinite(entry)) continue
    const count = Math.floor(entry)
    if (count > 0) result[key] = Math.min(count, MAX_WRONG_TIMES)
  }
  return result
}

/**
 * 老数据补齐：已有作答且答错的题至少记 1 次。
 * 早期版本没有错题次数，读取时补上，展示和统计就不会出现「错题 0 次」。
 */
export function hydrateWrongCounts(
  counts: SolutionWrongCounts,
  progress: SolutionProgress,
): SolutionWrongCounts {
  let next: SolutionWrongCounts | null = null
  for (const [key, answer] of Object.entries(progress)) {
    if (answer.correct || (counts[key] ?? 0) > 0) continue
    next ??= { ...counts }
    next[key] = 1
  }
  return next ?? counts
}

/** 两端错题次数合并：逐题取较大值，累计次数不会因为同步被改小 */
export function mergeWrongCounts(
  a: SolutionWrongCounts,
  b: SolutionWrongCounts,
): SolutionWrongCounts {
  const merged: SolutionWrongCounts = { ...a }
  for (const [key, count] of Object.entries(b)) {
    merged[key] = Math.max(merged[key] ?? 0, count)
  }
  return merged
}

/** 记录一次答错：该题累计次数 +1 */
export function recordWrongTimes(counts: SolutionWrongCounts, no: number): SolutionWrongCounts {
  const key = String(no)
  return { ...counts, [key]: Math.min((counts[key] ?? 0) + 1, MAX_WRONG_TIMES) }
}

/**
 * 读取本机旧键里的作答记录（按账号隔离）。
 * 现在作答记录并入政治学习状态（onepaper.state.v1）统一保存 / 同步，
 * 这里只用于把老版本的 kaoyan_solution_progress_v1 迁移过来。
 */
export function loadSolutionProgress(userId?: string | null): SolutionProgress {
  try {
    const raw = readUserCache(STORAGE_KEY, userId)
    if (!raw) return {}
    return sanitizeSolutionProgress(JSON.parse(raw) as unknown)
  } catch {
    return {}
  }
}

/** 记录一道题的作答结果，返回新的进度对象 */
export function recordSolutionAnswer(
  progress: SolutionProgress,
  no: number,
  picked: string[],
  answer: string,
): SolutionProgress {
  const normalized = normalizePicked(picked)
  if (!normalized.length) return progress
  return {
    ...progress,
    [String(no)]: {
      picked: normalized,
      correct: isSolutionCorrect(normalized, answer),
      at: Date.now(),
    },
  }
}

/** 「上一次做题的位置」：哪个专题、做到哪一题（只看专题没做题时 no 为 null） */
export interface SolutionResume {
  chapterId: string
  no: number | null
  at: number
}

/** 读取上一次做题的位置（按账号隔离，只在本机保存） */
export function loadSolutionResume(userId?: string | null): SolutionResume | null {
  try {
    const raw = readUserCache(RESUME_KEY, userId)
    if (!raw) return null
    const obj = JSON.parse(raw) as Partial<SolutionResume>
    if (typeof obj.chapterId !== 'string' || !obj.chapterId) return null
    return {
      chapterId: obj.chapterId,
      no: typeof obj.no === 'number' && Number.isFinite(obj.no) ? obj.no : null,
      at: typeof obj.at === 'number' && Number.isFinite(obj.at) ? obj.at : 0,
    }
  } catch {
    return null
  }
}

/** 保存上一次做题的位置 */
export function saveSolutionResume(resume: SolutionResume, userId?: string | null): void {
  try {
    writeUserCache(RESUME_KEY, JSON.stringify(resume), userId)
  } catch {
    /* 隐私模式 / 配额不足时忽略 */
  }
}

/** 清除一道题的作答（重做），返回新的进度对象 */
export function clearSolutionAnswer(progress: SolutionProgress, no: number): SolutionProgress {
  if (!(String(no) in progress)) return progress
  const next = { ...progress }
  delete next[String(no)]
  return next
}

export interface SolutionSummary {
  done: number
  correct: number
  rate: number
}

/** 按一组题号统计已做 / 正确 / 正确率（0–100 的整数） */
export function summarizeSolution(progress: SolutionProgress, questionNos: number[]): SolutionSummary {
  let done = 0
  let correct = 0
  for (const no of questionNos) {
    const item = progress[String(no)]
    if (!item) continue
    done += 1
    if (item.correct) correct += 1
  }
  return {
    done,
    correct,
    rate: done > 0 ? Math.round((correct / done) * 100) : 0,
  }
}
