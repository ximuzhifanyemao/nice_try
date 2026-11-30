import rawData from '../data/politics-methods.json'

/**
 * 「方法论 / 墓碑词」条目：判断题作答后，从解析里可以点开对应的原文。
 *
 * 数据来自《2027 这就是一页纸 · 考研政治解题方法手册》V1.6 的 methods 部分，
 * 每条包含所属大类、标题与正文；个别条目带原书截图。
 */

export interface PoliticsMethod {
  id: string
  no: number
  title: string
  group: string
  path: string
  text: string
  images?: string[]
}

interface PoliticsMethodsRaw {
  meta: { title: string; source: string; total: number }
  methods: PoliticsMethod[]
}

const RAW = rawData as PoliticsMethodsRaw

export const POLITICS_METHODS = RAW.methods
export const METHOD_META = RAW.meta
export const METHOD_BY_ID = new Map(POLITICS_METHODS.map((method) => [method.id, method]))

/** 解析里的入口文案：墓志词组的条目叫「墓碑词」，其余叫「方法论」 */
export function methodLinkText(method: PoliticsMethod, tombKw?: string): string {
  const prefix = method.group === '墓碑词' ? '查看墓碑词：' : '查看方法论：'
  return prefix + (tombKw || method.title)
}
