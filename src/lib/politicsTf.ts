import rawData from '../data/politics-tf.json'
import type { SolutionQuestion } from './politicsSolutions'
import type { SolutionProgress } from './solutionProgress'

/**
 * 「判断题」的静态数据与工具。
 *
 * 内容整理自《2027 这就是一页纸 · 考研政治解题方法手册》V1.6 的判断题部分：
 * 每道题是一句原文表述，只需判断它在原书里被标为正确还是错误。
 *
 * 题号从 1001 开始编号，与选择题（1–133）共用同一份作答进度但互不冲突，
 * 这样不用新增存储字段，登录后的云端同步也能直接复用。
 */

export interface TfMeta {
  title: string
  subtitle: string
  source: string
  usage: string
  total: number
  groupSize: number
}

export interface TfRawItem {
  id: string
  no: number
  ctx: string
  statement: string
  answer: 'A' | 'B'
  /** 与原书方法论条目的匹配结果 */
  methodId?: string
  tombKw?: string
}

interface TfRawData {
  meta: TfMeta
  items: TfRawItem[]
}

export const TF_DATA = rawData as TfRawData
export const TF_META = TF_DATA.meta
export const TF_TOTAL = TF_DATA.items.length

/** 判断题题号 = TF_NO_BASE + 序号，和选择题的 1–133 分开 */
export const TF_NO_BASE = 1000

/** 展示用序号：1001 → 1 */
export function tfDisplayNo(no: number): number {
  return no - TF_NO_BASE
}

export const TF_QUESTIONS: SolutionQuestion[] = TF_DATA.items.map((item) => ({
  no: item.no,
  type: 'tf',
  source: '',
  ctx: item.ctx,
  stem: item.statement,
  options: [
    { label: 'A', text: '正确' },
    { label: 'B', text: '错误' },
  ],
  answer: item.answer,
  explanation:
    item.answer === 'A'
      ? '这句话在原书中被标为正确。'
      : '这句话在原书中被标为错误。',
  methodId: item.methodId,
  tombKw: item.tombKw,
}))

export const TF_BY_NO = new Map(TF_QUESTIONS.map((question) => [question.no, question]))

export interface TfGroup {
  id: string
  /** 题号区间，如 001–020 */
  title: string
  questions: SolutionQuestion[]
}

function pad3(value: number): string {
  return String(value).padStart(3, '0')
}

function buildGroups(): TfGroup[] {
  const size = TF_META.groupSize > 0 ? TF_META.groupSize : 20
  const groups: TfGroup[] = []
  for (let start = 0; start < TF_QUESTIONS.length; start += size) {
    const questions = TF_QUESTIONS.slice(start, start + size)
    const first = tfDisplayNo(questions[0].no)
    const last = tfDisplayNo(questions[questions.length - 1].no)
    groups.push({
      id: String(groups.length + 1).padStart(2, '0'),
      title: `${pad3(first)}–${pad3(last)}`,
      questions,
    })
  }
  return groups
}

export const TF_GROUPS = buildGroups()

export function findTfGroup(id: string): TfGroup | undefined {
  return TF_GROUPS.find((group) => group.id === id)
}

/** 当前题库里答错的判断题数量（题库外的历史作答不计入） */
export function countWrongTf(progress: SolutionProgress): number {
  let count = 0
  for (const [no, answer] of Object.entries(progress)) {
    if (answer.correct) continue
    if (TF_BY_NO.has(Number(no))) count += 1
  }
  return count
}
