/**
 * 「记录」页每日学习可视化的两项偏好：
 *
 * 1. 默认视图的图表类型（柱状 / 折线）——未开启时间轴时使用，默认柱状；
 * 2. 是否启用「24 小时视图」——默认关闭。开启后每日卡片显示 6 × 4 的
 *    24 格小时卡，点击任意小时可查看精细时间轴弹窗。
 *
 * 与进度条样式（lib/progressStyle）同一套做法：localStorage 持久化 +
 * CustomEvent 同页通知 + storage/focus 兜底同步。
 */
export type RecordsChartStyle = 'bar' | 'line'

const STYLE_KEY = 'kaoyan_records_chart'
const STYLE_EVENT = 'kaoyan:records-chart'
const TIMELINE_KEY = 'kaoyan_records_timeline'
const TIMELINE_EVENT = 'kaoyan:records-timeline'

function isStyle(v: unknown): v is RecordsChartStyle {
  return v === 'bar' || v === 'line'
}

/** 读取持久化的图表类型；无记录 / 非法值回退柱状图 */
export function getRecordsChartStyle(): RecordsChartStyle {
  try {
    const saved = localStorage.getItem(STYLE_KEY)
    if (isStyle(saved)) return saved
  } catch {
    /* ignore */
  }
  return 'bar'
}

/** 设置并持久化图表类型，同时通知同页订阅者（已挂载的日卡片立即重绘） */
export function setRecordsChartStyle(style: RecordsChartStyle): RecordsChartStyle {
  try {
    localStorage.setItem(STYLE_KEY, style)
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new CustomEvent(STYLE_EVENT, { detail: style }))
  } catch {
    /* ignore */
  }
  return style
}

/** 订阅图表类型变化（同页 CustomEvent + 跨窗口 storage + 回到窗口 focus 兜底） */
export function subscribeRecordsChartStyle(cb: (style: RecordsChartStyle) => void): () => void {
  const sync = () => cb(getRecordsChartStyle())
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === STYLE_KEY) sync()
  }
  window.addEventListener(STYLE_EVENT, sync)
  window.addEventListener('storage', onStorage)
  window.addEventListener('focus', sync)
  return () => {
    window.removeEventListener(STYLE_EVENT, sync)
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('focus', sync)
  }
}

/** 是否启用「24 小时视图」（24 格小时卡）；默认关闭，保持原来的每小时图表 */
export function getRecordsTimelineEnabled(): boolean {
  try {
    return localStorage.getItem(TIMELINE_KEY) === '1'
  } catch {
    return false
  }
}

/** 设置并持久化小时视图开关，同时通知同页订阅者（已挂载的日卡片立即切换） */
export function setRecordsTimelineEnabled(enabled: boolean): boolean {
  try {
    localStorage.setItem(TIMELINE_KEY, enabled ? '1' : '0')
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new CustomEvent(TIMELINE_EVENT, { detail: enabled }))
  } catch {
    /* ignore */
  }
  return enabled
}

/** 订阅小时视图开关变化（同页 CustomEvent + 跨窗口 storage + 回到窗口 focus 兜底） */
export function subscribeRecordsTimeline(cb: (enabled: boolean) => void): () => void {
  const sync = () => cb(getRecordsTimelineEnabled())
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === TIMELINE_KEY) sync()
  }
  window.addEventListener(TIMELINE_EVENT, sync)
  window.addEventListener('storage', onStorage)
  window.addEventListener('focus', sync)
  return () => {
    window.removeEventListener(TIMELINE_EVENT, sync)
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('focus', sync)
  }
}
