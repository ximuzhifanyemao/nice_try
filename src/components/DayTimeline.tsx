import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { DailyLogSubject } from '../lib/dailyLogs'
import { todayStr } from '../lib/dailyLogs'
import { formatActivityLabel, formatSubjectLabel, getSubjectById } from '../lib/subjects'
import { getSubjectHex } from '../lib/colors'
import { formatDateCompact, formatPauseMs } from '../lib/format'
import { Icon } from './Icon'
import {
  getRecordsChartStyle,
  getRecordsTimelineEnabled,
  subscribeRecordsChartStyle,
  subscribeRecordsTimeline,
  type RecordsChartStyle,
} from '../lib/recordsChart'

/**
 * 当日学习可视化，两种形态（由「记录」页的「24 小时视图」开关决定）：
 *
 * 1. 默认：每小时学习时长图（柱状 / 折线），纵轴分钟、横轴固定 24 格，
 *    参照手机「屏幕使用时间 / 健康使用」的小时分布图，适合看强度分布。
 * 2. 开启 24 小时视图后：每日卡片显示 6 × 4 的「24 格小时卡」，
 *    一格一小时，格内给该小时的分钟数与进度条；点任意格子弹出精细时间轴——
 *    按真实起止时间画出色条，带整点标尺、暂停斜纹、片段明细列表。
 *
 * 小时卡与精细时间轴都固定按 0–24 点排布，每天的图可以上下直接对比，
 * 同样 10 点的数据永远落在同一个位置。
 *
 * 只画有起止时间的时段：手工补录的记录没有时间段时不渲染可视化。
 */

/** HH:mm → 距 00:00 的分钟数；解析失败返回 null */
function parseMinutes(t?: string): number | null {
  if (!t) return null
  const m = /^(\d{1,2}):(\d{2})$/.exec(t)
  if (!m) return null
  const hour = Number(m[1])
  const minute = Number(m[2])
  if (hour > 23 || minute > 59) return null
  return hour * 60 + minute
}

/** 距 00:00 的分钟数 → HH:mm（24:00 用于跨零点时段的轴尾） */
function formatMinutes(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
}

const DAY_MINUTES = 24 * 60
/** 横轴固定格数：24 格 = 每小时一格 */
const SLOT_COUNT = 24
/** 整点刻度与分隔线间距（每 3 小时一根：00/03/…/21/24） */
const AXIS_STEP = 3
/** 纵轴满格：60 分钟 */
const Y_MAX_MIN = 60

/** 绘图区与横轴标签高度（px） */
const PLOT_H = 100
const AXIS_H = 18
/** 折线上下各留 1px：0 分钟的点落在基线上时不会被绘图区边界切掉一半 */
const LINE_INSET = 1

/** 时间轴刻度：0/3/…/24，两端分别贴左、贴右 */
const AXIS_TICKS = Array.from({ length: DAY_MINUTES / (AXIS_STEP * 60) + 1 }, (_, i) => i * AXIS_STEP)

interface Block {
  /** 稳定标识：时间轴色条与明细列表互相高亮时使用 */
  key: string
  start: number
  /** 距 00:00 的分钟数；跨零点的时段截到 24:00 */
  end: number
  label: string
  /** 科目名（不带学习内容）：色条太窄时只显示它 */
  shortLabel: string
  /** 科目色（时间轴色条） */
  color: string
  hours: number
  /** 暂停区间（距 00:00 的分钟数）：暂停不算学习时长，画图时要扣掉 */
  pauseSpans: { from: number; to: number }[]
}

/** 一段时间内实际学习的分钟数：与 [from,to) 的重叠扣除落在其中的暂停区间 */
function studiedMinutes(block: Block, from: number, to: number): number {
  let minutes = Math.max(0, Math.min(block.end, to) - Math.max(block.start, from))
  for (const p of block.pauseSpans) {
    minutes -= Math.max(0, Math.min(p.to, to) - Math.max(p.from, from))
  }
  return Math.max(0, minutes)
}

/** 四个时段：用来给「哪个时间段状态更好」一个可对比的数字 */
const BANDS = [
  { label: '凌晨', from: 0, to: 6 * 60 },
  { label: '上午', from: 6 * 60, to: 12 * 60 },
  { label: '下午', from: 12 * 60, to: 18 * 60 },
  { label: '晚上', from: 18 * 60, to: DAY_MINUTES },
]

/** 今天才需要「当前时刻线」：每分钟刷新一次位置 */
function useNowMinutes(enabled: boolean): number | null {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    if (!enabled) return
    const timer = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(timer)
  }, [enabled])
  if (!enabled) return null
  return now.getHours() * 60 + now.getMinutes()
}

/** 测量轨道实际像素宽度：色条太窄时不塞文字（否则会截成一个个白点） */
function useRailWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    setWidth(el.clientWidth)
    const observer = new ResizeObserver((entries) => {
      setWidth(entries[0]?.contentRect.width ?? 0)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

/** 重叠的分段分到不同车道：按开始时间排序后贪心放入「尾部已结束」的车道 */
function laneize(blocks: Block[]): Block[][] {
  const lanes: Block[][] = []
  for (const b of blocks) {
    const lane = lanes.find((l) => l[l.length - 1].end <= b.start)
    if (lane) lane.push(b)
    else lanes.push([b])
  }
  return lanes
}

/** 片段里的暂停总分钟数 */
function pauseMinutes(block: Block): number {
  return Math.round(block.pauseSpans.reduce((sum, p) => sum + (p.to - p.from), 0))
}

/* ────────────── 24 格小时卡（卡片内） ────────────── */

/** 给十六进制科目色加透明度：用于小时卡底色与描边（不依赖 color-mix） */
function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = parseInt(m[1], 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

interface HourCell {
  hour: number
  /** 该小时内的学习分钟数（按起止时间跨度计算，封顶 60） */
  minutes: number
  /** 该小时占比最大的科目色 */
  color: string | null
  /** 该小时占比最大的片段：点格子时用它打开精细时间轴并高亮 */
  blockKey: string | null
  /** 悬浮说明里的分段明细 */
  parts: string[]
}

/** 卡片内的 24 格小时卡：一格一小时，点格子看该小时的精细时间轴 */
function HourGridPreview({
  blocks,
  untimed,
  date,
  onOpen,
  onOpenHour,
}: {
  blocks: Block[]
  untimed: { label: string; color: string; hours: number }[]
  date?: string
  onOpen: () => void
  onOpenHour: (blockKey: string | null) => void
}) {
  const first = Math.min(...blocks.map((b) => b.start))
  const last = Math.max(...blocks.map((b) => b.end))
  const isToday = date === todayStr()
  const nowMinutes = useNowMinutes(isToday)
  const nowHour = nowMinutes === null ? null : Math.floor(nowMinutes / 60)

  /** 24 个小时各自的学习分钟数与主色 */
  const hourly = useMemo<HourCell[]>(() => {
    return Array.from({ length: 24 }, (_, hour) => {
      const from = hour * 60
      const to = from + 60
      let minutes = 0
      let best = 0
      let color: string | null = null
      let blockKey: string | null = null
      const parts: string[] = []
      for (const b of blocks) {
        const m = Math.max(0, Math.min(b.end, to) - Math.max(b.start, from))
        if (m <= 0) continue
        minutes += m
        parts.push(`${b.shortLabel} ${Math.round(m)} 分钟`)
        if (m > best) {
          best = m
          color = b.color
          blockKey = b.key
        }
      }
      return { hour, minutes: Math.min(60, Math.round(minutes)), color, blockKey, parts }
    })
  }, [blocks])

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className="text-xs font-medium text-gray-500 dark:text-slate-400">每小时学习</p>
        <p className="text-[11px] tabular-nums text-gray-400 dark:text-slate-500">
          {formatMinutes(first)}–{formatMinutes(last)} · {blocks.length} 段
        </p>
        <button
          type="button"
          onClick={onOpen}
          className="ml-auto inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-indigo-600 transition-colors hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-500/10"
        >
          精细时间轴
          <Icon name="chevronRight" size={11} />
        </button>
      </div>

      <div className="grid grid-cols-6 gap-1.5">
        {hourly.map((cell) => {
          const isNow = cell.hour === nowHour
          const hh = String(cell.hour).padStart(2, '0')
          const rangeEnd =
            cell.hour === 23 ? '24:00' : `${String(cell.hour + 1).padStart(2, '0')}:00`
          const title =
            cell.minutes > 0
              ? `${hh}:00–${rangeEnd} · ${cell.minutes} 分钟\n${cell.parts.join('，')}`
              : `${hh}:00–${rangeEnd} · 无记录`
          return (
            <button
              key={cell.hour}
              type="button"
              onClick={() => onOpenHour(cell.blockKey)}
              title={isNow ? `${title} · 现在` : title}
              aria-label={isNow ? `${title} · 现在` : title}
              className={`relative h-11 overflow-hidden rounded-lg border px-1.5 pt-1 text-left transition-[background-color,border-color,filter,box-shadow] ${
                cell.minutes > 0
                  ? 'hover:brightness-110'
                  : 'border-gray-100 bg-gray-50/70 hover:bg-gray-100 dark:border-slate-800 dark:bg-slate-800/30 dark:hover:bg-slate-800/50'
              } ${isNow ? 'ring-1 ring-inset ring-indigo-400/80 dark:ring-indigo-400/70' : ''}`}
              style={
                cell.minutes > 0 && cell.color
                  ? {
                      backgroundColor: withAlpha(cell.color, 0.12),
                      borderColor: withAlpha(cell.color, 0.32),
                    }
                  : undefined
              }
            >
              <span className="flex items-center justify-between gap-1">
                <span
                  className={`text-[10px] leading-none tabular-nums ${
                    cell.minutes > 0
                      ? 'text-gray-600 dark:text-slate-200'
                      : 'text-gray-400 dark:text-slate-500'
                  }`}
                >
                  {hh}
                </span>
                {cell.minutes > 0 && cell.color && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: cell.color }}
                  />
                )}
              </span>

              {cell.minutes > 0 && cell.color ? (
                <>
                  <span className="absolute bottom-2 right-1.5 text-[9px] leading-none tabular-nums text-gray-500 dark:text-slate-300">
                    {cell.minutes}m
                  </span>
                  <span className="absolute inset-x-1.5 bottom-1 h-[3px] overflow-hidden rounded-full bg-gray-200/70 dark:bg-slate-700/70">
                    <span
                      className="block h-full rounded-full"
                      style={{
                        width: `${Math.min(100, (cell.minutes / 60) * 100)}%`,
                        backgroundColor: cell.color,
                      }}
                    />
                  </span>
                </>
              ) : isNow ? (
                <span className="absolute bottom-2 right-1.5 text-[9px] leading-none text-indigo-500 dark:text-indigo-300">
                  现在
                </span>
              ) : null}
            </button>
          )
        })}
      </div>

      <UntimedChips untimed={untimed} />
    </div>
  )
}

/** 没有时间段的手工记录：单独列出，避免在时间轴里看不到 */
function UntimedChips({ untimed }: { untimed: { label: string; color: string; hours: number }[] }) {
  if (untimed.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-gray-400 dark:text-slate-500">
      <span className="shrink-0">未记时段</span>
      {untimed.map((u, i) => (
        <span
          key={`${u.label}-${i}`}
          className="inline-flex max-w-[180px] items-center gap-1 rounded-full bg-gray-100 px-1.5 py-0.5 dark:bg-slate-800/70"
        >
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: u.color }} />
          <span className="truncate text-gray-500 dark:text-slate-400">{u.label}</span>
          <span className="shrink-0 tabular-nums">{u.hours.toFixed(1)}h</span>
        </span>
      ))}
    </div>
  )
}

/* ────────────── 精细时间轴（弹窗内） ────────────── */

/** 大号 24 小时时间轴：空间足够时显示科目文字，暂停用斜纹标出 */
function DetailedAxis({
  blocks,
  date,
  activeKey,
  onActivate,
}: {
  blocks: Block[]
  date?: string
  activeKey: string | null
  onActivate: (key: string) => void
}) {
  const [railRef, railWidth] = useRailWidth()
  const lanes = useMemo(() => laneize(blocks), [blocks])
  const nowMinutes = useNowMinutes(date === todayStr())

  return (
    <div>
      {/* 整点刻度：0/3/…/24 */}
      <div className="relative mb-1.5 h-4">
        {AXIS_TICKS.map((h) => (
          <span
            key={h}
            className="absolute top-0 text-[10px] leading-none tabular-nums text-gray-400 dark:text-slate-500"
            style={{
              left: `${(h / 24) * 100}%`,
              transform: h === 0 ? undefined : h === 24 ? 'translateX(-100%)' : 'translateX(-50%)',
            }}
          >
            {String(h).padStart(2, '0')}
          </span>
        ))}
      </div>

      <div ref={railRef} className="relative">
        <div className="space-y-1">
          {lanes.map((lane, laneIndex) => (
            <div
              key={laneIndex}
              className="relative h-11 overflow-hidden rounded-xl bg-gray-50 ring-1 ring-inset ring-gray-200/70 dark:bg-slate-800/50 dark:ring-slate-700/70"
            >
              {/* 车道内的整点虚线：先从属于底色，色条会盖住它 */}
              {AXIS_TICKS.filter((h) => h > 0 && h < 24).map((h) => (
                <span
                  key={h}
                  aria-hidden="true"
                  className="absolute inset-y-0 border-l border-dashed border-gray-200/80 dark:border-slate-700/50"
                  style={{ left: `${(h / 24) * 100}%` }}
                />
              ))}

              {lane.map((b) => {
                const span = Math.max(1, b.end - b.start)
                const widthPx = (span / DAY_MINUTES) * railWidth
                const showFullLabel = widthPx >= 110
                const showShortLabel = widthPx >= 58
                const active = b.key === activeKey
                return (
                  <button
                    key={b.key}
                    type="button"
                    onClick={() => onActivate(b.key)}
                    onMouseEnter={() => onActivate(b.key)}
                    onFocus={() => onActivate(b.key)}
                    title={`${b.label} · ${formatMinutes(b.start)}–${formatMinutes(b.end)} · ${b.hours.toFixed(2)}h`}
                    className={`absolute inset-y-1.5 flex items-center overflow-hidden rounded-lg px-2 text-[10px] font-medium text-white shadow-sm transition-[filter,box-shadow] duration-150 hover:brightness-110 focus:outline-none ${
                      active ? 'ring-2 ring-white/90 ring-offset-2 ring-offset-white dark:ring-indigo-300/90 dark:ring-offset-slate-900' : ''
                    }`}
                    style={{
                      left: `${(b.start / DAY_MINUTES) * 100}%`,
                      width: `${(span / DAY_MINUTES) * 100}%`,
                      minWidth: 6,
                      backgroundColor: b.color,
                      textShadow: '0 1px 1px rgba(15,23,42,0.3)',
                    }}
                  >
                    {/* 暂停区间：白色斜纹，表示这段时间没有在学习。
                        太窄的暂停（不足 10px）不画，否则整块只剩白噪点 */}
                    {b.pauseSpans.map((p, k) => {
                      const from = Math.max(b.start, p.from)
                      const to = Math.min(b.end, p.to)
                      if (to <= from) return null
                      if (((to - from) / DAY_MINUTES) * railWidth < 10) return null
                      return (
                        <span
                          key={k}
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0"
                          style={{
                            left: `${((from - b.start) / span) * 100}%`,
                            width: `${((to - from) / span) * 100}%`,
                            background:
                              'repeating-linear-gradient(45deg, rgba(255,255,255,0.42) 0 2px, rgba(255,255,255,0) 2px 6px)',
                          }}
                        />
                      )
                    })}
                    {(showFullLabel || showShortLabel) && (
                      <span className="relative truncate">{showFullLabel ? b.label : b.shortLabel}</span>
                    )}
                  </button>
                )
              })}
            </div>
          ))}
        </div>

        {/* 当前时刻线（仅今天的记录） */}
        {nowMinutes !== null && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 z-20"
            style={{ left: `${(nowMinutes / DAY_MINUTES) * 100}%` }}
          >
            <span className="absolute -top-1.5 bottom-0 w-px bg-indigo-500/80 dark:bg-indigo-400/80" />
            <span className="absolute -top-2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-indigo-500 dark:bg-indigo-400" />
          </div>
        )}
      </div>
    </div>
  )
}

/** 单日精细时间轴弹窗：大号时间轴 + 片段明细列表，块与列表互相高亮 */
function DayTimelineDialog({
  open,
  date,
  blocks,
  untimed,
  initialActiveKey = null,
  onClose,
}: {
  open: boolean
  date?: string
  blocks: Block[]
  untimed: { label: string; color: string; hours: number }[]
  /** 从某个小时卡打开时，直接高亮该小时里的主片段；从标题打开则为空 */
  initialActiveKey?: string | null
  onClose: () => void
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null)

  // 每次打开时按入口决定是否直接高亮某个片段
  useEffect(() => {
    if (open) setActiveKey(initialActiveKey ?? null)
  }, [open, initialActiveKey])

  // Esc 关闭
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open || blocks.length === 0) return null

  const totalHours = blocks.reduce((sum, b) => sum + b.hours, 0)
  const first = Math.min(...blocks.map((b) => b.start))
  const last = Math.max(...blocks.map((b) => b.end))
  const active = blocks.find((b) => b.key === activeKey) ?? null
  const activePause = active ? pauseMinutes(active) : 0

  // portal 到 body：桌面全功能模式的 ScaleToFit 会给内容加 transform，
  // 变成 fixed 子元素的包含块，弹窗会被定位到整页中部而不是视口中间
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 py-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="24 小时时间轴"
    >
      <div
        className="card flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-3.5 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-gray-900 dark:text-slate-100">24 小时时间轴</h3>
            <p className="mt-0.5 truncate text-xs text-gray-400 dark:text-slate-500">
              {date ? `${formatDateCompact(date)} · ` : ''}共 {totalHours.toFixed(2)}h · {blocks.length} 段
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-300"
          >
            <Icon name="x" size={15} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div>
            {/* 悬停/点击色条时，这一行显示对应片段的明细 */}
            <div className="mb-2 flex min-h-[18px] flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
              {active ? (
                <>
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: active.color }} />
                  <span className="min-w-0 truncate font-medium text-gray-700 dark:text-slate-200">
                    {active.label}
                  </span>
                  <span className="tabular-nums text-gray-400 dark:text-slate-500">
                    {formatMinutes(active.start)}–{formatMinutes(active.end)}
                  </span>
                  <span className="font-semibold tabular-nums text-gray-600 dark:text-slate-300">
                    {active.hours.toFixed(2)}h
                  </span>
                  {activePause > 0 && (
                    <span className="text-amber-600 dark:text-amber-400">
                      暂停 {formatPauseMs(activePause * 60000)}
                    </span>
                  )}
                </>
              ) : (
                <span className="text-gray-400 dark:text-slate-500">
                  最早 {formatMinutes(first)} · 最晚 {formatMinutes(last)} · 点击色条查看片段明细
                </span>
              )}
            </div>

            <DetailedAxis
              blocks={blocks}
              date={date}
              activeKey={activeKey}
              onActivate={setActiveKey}
            />
          </div>

          <UntimedChips untimed={untimed} />

          {/* 片段明细：时间轴看不清的起止时间与暂停，在这里给全 */}
          <div>
            <p className="text-xs font-medium text-gray-600 dark:text-slate-300">时间明细</p>
            <div className="mt-2 overflow-hidden rounded-xl border border-gray-100 dark:border-slate-800">
              {blocks.map((b) => {
                const pause = pauseMinutes(b)
                const active = b.key === activeKey
                return (
                  <button
                    key={b.key}
                    type="button"
                    onClick={() => setActiveKey(b.key)}
                    onMouseEnter={() => setActiveKey(b.key)}
                    className={`flex w-full cursor-pointer items-center gap-2.5 border-b border-gray-100 px-3 py-2.5 text-left transition-colors last:border-b-0 dark:border-slate-800 ${
                      active
                        ? 'bg-indigo-50/70 dark:bg-indigo-500/10'
                        : 'hover:bg-gray-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: b.color }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-medium text-gray-700 dark:text-slate-200">
                        {b.label}
                      </span>
                      {pause > 0 && (
                        <span className="mt-0.5 block text-[10px] text-amber-600 dark:text-amber-400">
                          暂停 {formatPauseMs(pause * 60000)}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-[11px] tabular-nums text-gray-500 dark:text-slate-400">
                        {formatMinutes(b.start)}–{formatMinutes(b.end)}
                      </span>
                      <span className="mt-0.5 block text-[11px] font-semibold tabular-nums text-gray-600 dark:text-slate-300">
                        {b.hours.toFixed(2)}h
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        <footer className="border-t border-gray-100 px-5 py-2.5 text-[11px] text-gray-400 dark:border-slate-800 dark:text-slate-500">
          斜纹表示暂停区间，暂停不计入学习时长
        </footer>
      </div>
    </div>,
    document.body,
  )
}

/** 卡片内的时间轴区块：24 格小时卡 + 精细弹窗 */
function TimelineSection({
  blocks,
  untimed,
  date,
}: {
  blocks: Block[]
  untimed: { label: string; color: string; hours: number }[]
  date?: string
}) {
  const [open, setOpen] = useState(false)
  const [focusKey, setFocusKey] = useState<string | null>(null)

  const openDetail = (blockKey: string | null) => {
    setFocusKey(blockKey)
    setOpen(true)
  }

  return (
    <>
      <HourGridPreview
        blocks={blocks}
        untimed={untimed}
        date={date}
        onOpen={() => openDetail(null)}
        onOpenHour={openDetail}
      />
      <DayTimelineDialog
        open={open}
        date={date}
        blocks={blocks}
        untimed={untimed}
        initialActiveKey={focusKey}
        onClose={() => setOpen(false)}
      />
    </>
  )
}

/* ────────────── 默认视图：每小时学习时长图 ────────────── */

function HourlyChart({ blocks }: { blocks: Block[] }) {
  /** 图表类型偏好（柱状 / 折线）：由「记录」页设置，改动即时同步到已挂载的卡片 */
  const [chartStyle, setChartStyle] = useState<RecordsChartStyle>(() => getRecordsChartStyle())
  useEffect(() => subscribeRecordsChartStyle(setChartStyle), [])

  /** 固定 24 个整点的学习分钟数：跨整点的时段按重叠分钟数分摊（扣除暂停），单格封顶 60 */
  const slots = useMemo(
    () =>
      Array.from({ length: SLOT_COUNT }, (_, hour) => {
        const from = hour * 60
        const to = from + 60
        let minutes = 0
        const parts: string[] = []
        for (const b of blocks) {
          const learned = Math.round(studiedMinutes(b, from, to))
          if (learned <= 0) continue
          minutes += learned
          parts.push(`${b.label} ${learned} 分钟`)
        }
        return { hour, minutes: Math.min(Y_MAX_MIN, minutes), parts }
      }),
    [blocks],
  )

  /** 各时段合计（凌晨 / 上午 / 下午 / 晚上），用于一眼对比哪个时间段效率高 */
  const bands = useMemo(() => {
    return BANDS.map((band) => {
      let minutes = 0
      for (const b of blocks) {
        minutes += studiedMinutes(b, band.from, band.to)
      }
      return { label: band.label, hours: minutes / 60 }
    }).filter((b) => b.hours > 0)
  }, [blocks])

  const peak = slots.reduce((best, s) => (s.minutes > best.minutes ? s : best), slots[0])
  const bestBand = bands.reduce((best, b) => (b.hours > best.hours ? b : best), bands[0])

  /** 折线各点坐标：x 用百分比（0–100，对应 24 格中心），y 用像素（与绘图区同单位） */
  const linePoints = slots
    .map((s, i) => {
      const x = ((i + 0.5) / SLOT_COUNT) * 100
      const y = PLOT_H - LINE_INSET - (s.minutes / Y_MAX_MIN) * (PLOT_H - LINE_INSET * 2)
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')

  /** 折线点的纵向位置（距绘图区底部的像素）：与 SVG 里的 y 同一套算法 */
  const dotBottom = (minutes: number) => LINE_INSET + (minutes / Y_MAX_MIN) * (PLOT_H - LINE_INSET * 2)

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <p className="text-xs font-medium text-gray-500 dark:text-slate-400">每小时学习时长</p>
        <p className="text-[11px] text-gray-400 dark:text-slate-500">
          峰值 {String(peak.hour).padStart(2, '0')}:00 · {peak.minutes} 分钟
        </p>
      </div>

      <div className="mt-3 flex gap-2">
        {/* 绘图区 */}
        <div className="relative min-w-0 flex-1" style={{ height: PLOT_H + AXIS_H }}>
          {/* 分钟网格线（实线，与手机健康使用一致） */}
          {[Y_MAX_MIN, 30].map((m) => (
            <div
              key={m}
              aria-hidden="true"
              className="absolute inset-x-0 border-t border-gray-200/90 dark:border-slate-700/60"
              style={{ bottom: AXIS_H + (m / Y_MAX_MIN) * PLOT_H }}
            />
          ))}
          {/* 整点分隔虚线（与下方刻度标签同一位置） */}
          {slots.map((s, i) =>
            i > 0 && i % AXIS_STEP === 0 ? (
              <div
                key={`sep-${s.hour}`}
                aria-hidden="true"
                className="absolute border-l border-dashed border-gray-200/70 dark:border-slate-700/50"
                style={{ left: `${(i / SLOT_COUNT) * 100}%`, bottom: AXIS_H, height: PLOT_H }}
              />
            ) : null,
          )}
          {/* 折线：24 个整点各一个点，连成一条线。
              viewBox 横向 0–100、纵向与绘图区同像素；preserveAspectRatio=none 只横向拉伸，
              配合 non-scaling-stroke 保证线宽不被压扁。
              （SVG 是替换元素，绝对定位下 width:auto 会用 100px 的内在宽度，
              所以必须显式 w-full 才能铺满绘图区。） */}
          {chartStyle === 'line' && (
            <svg
              aria-hidden="true"
              className="absolute inset-x-0 w-full text-indigo-500 dark:text-indigo-400"
              style={{ bottom: AXIS_H, height: PLOT_H }}
              viewBox={`0 0 100 ${PLOT_H}`}
              preserveAspectRatio="none"
            >
              <polyline
                points={linePoints}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          )}
          {/* 柱状：每小时一根细柱；折线：每小时一个数据点（0 分钟的点不画） */}
          <div className="absolute inset-x-0 flex items-end" style={{ bottom: AXIS_H, height: PLOT_H }}>
            {slots.map((s) => (
              <div
                key={s.hour}
                className="relative flex h-full flex-1 items-end justify-center"
                title={
                  s.minutes > 0
                    ? `${String(s.hour).padStart(2, '0')}:00–${String((s.hour + 1) % 24).padStart(2, '0')}:00 · ${s.minutes} 分钟\n${s.parts.join('，')}`
                    : `${String(s.hour).padStart(2, '0')}:00–${String((s.hour + 1) % 24).padStart(2, '0')}:00 · 无记录`
                }
              >
                {chartStyle === 'bar' ? (
                  <span
                    className="w-[34%] max-w-[13px] rounded-full bg-indigo-500 transition-[height] duration-500 ease-out dark:bg-indigo-400"
                    style={{ height: `${(s.minutes / Y_MAX_MIN) * 100}%`, minHeight: s.minutes > 0 ? 3 : 0 }}
                  />
                ) : (
                  s.minutes > 0 && (
                    <span
                      className="absolute left-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-500 ring-2 ring-white dark:bg-indigo-400 dark:ring-slate-900"
                      style={{ bottom: dotBottom(s.minutes) }}
                    />
                  )
                )}
              </div>
            ))}
          </div>
          {/* 横轴整点标签（稀疏显示） */}
          <div className="absolute inset-x-0 flex items-end" style={{ bottom: 0, height: AXIS_H }}>
            {slots.map((s, i) => (
              <div key={s.hour} className="flex-1 text-center">
                {i % AXIS_STEP === 0 && (
                  <span className="text-[10px] leading-none tabular-nums text-gray-400 dark:text-slate-500">
                    {String(s.hour).padStart(2, '0')}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
        {/* 纵轴刻度（分钟） */}
        <div className="relative w-12 shrink-0" style={{ height: PLOT_H + AXIS_H }}>
          {[Y_MAX_MIN, 30].map((m) => (
            <span
              key={m}
              className="absolute right-0 -translate-y-1/2 whitespace-nowrap text-[10px] leading-none tabular-nums text-gray-400 dark:text-slate-500"
              style={{ bottom: AXIS_H + (m / Y_MAX_MIN) * PLOT_H }}
            >
              {m} 分钟
            </span>
          ))}
        </div>
      </div>

      {/* 时段合计：哪个时间段状态更好，直接给数字 */}
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[11px]">
        {bands.map((b) => (
          <span key={b.label} className="inline-flex items-baseline gap-1">
            <span
              className={
                b === bestBand
                  ? 'font-semibold text-indigo-600 dark:text-indigo-300'
                  : 'text-gray-500 dark:text-slate-400'
              }
            >
              {b.label}
            </span>
            <span className="font-semibold tabular-nums text-gray-700 dark:text-slate-200">
              {b.hours.toFixed(1)}h
            </span>
          </span>
        ))}
      </div>
    </div>
  )
}

/* ────────────── 主组件 ────────────── */

export default function DayTimeline({
  subjects,
  date,
}: {
  subjects: DailyLogSubject[]
  /** 记录日期（yyyy-MM-dd）：用于判断是否画「当前时刻线」 */
  date?: string
}) {
  /** 有时段的条目 → 归一化的时间块；无时段的条目单独留给时间轴尾注 */
  const { blocks, untimed } = useMemo(() => {
    const timed: Block[] = []
    const without: { label: string; color: string; hours: number }[] = []
    for (const s of subjects ?? []) {
      if (!(s.hours > 0)) continue
      const subject = getSubjectById(s.id)
      const label = `${formatSubjectLabel(subject)}${
        s.activity ? ` · ${formatActivityLabel(s.activity)}` : ''
      }`
      const shortLabel = subject ? subject.name : '已删除科目'
      const color = getSubjectHex(s.id, subject?.category)
      const start = parseMinutes(s.startTime)
      const end = parseMinutes(s.endTime)
      if (start === null || end === null) {
        without.push({ label, color, hours: s.hours })
        continue
      }
      // 结束早于开始视为跨零点，画到轴末尾（时长仍以记录里的 hours 为准）
      const endMin = end > start ? end : DAY_MINUTES
      // 暂停明细只有起点和时长，换算成区间后从中扣除（裁到本片段内）
      const pauseSpans = (s.pauses ?? [])
        .map((p) => {
          const at = parseMinutes(p.at)
          if (at === null || !(p.ms > 0)) return null
          const from = Math.max(start, at)
          const to = Math.min(endMin, at + p.ms / 60000)
          return to > from ? { from, to } : null
        })
        .filter((p): p is { from: number; to: number } => p !== null)
      timed.push({
        key: `${s.id}-${s.activity ?? ''}-${start}-${endMin}-${timed.length}`,
        start,
        end: endMin,
        label,
        shortLabel,
        color,
        hours: s.hours,
        pauseSpans,
      })
    }
    timed.sort((a, b) => a.start - b.start || a.end - b.end)
    return { blocks: timed, untimed: without }
  }, [subjects])

  /** 是否启用「24 小时时间轴」：默认关闭，开启后卡片显示精简时段条 */
  const [timelineOn, setTimelineOn] = useState(() => getRecordsTimelineEnabled())
  useEffect(() => subscribeRecordsTimeline(setTimelineOn), [])

  if (blocks.length === 0) return null

  if (timelineOn) {
    return <TimelineSection blocks={blocks} untimed={untimed} date={date} />
  }

  return <HourlyChart blocks={blocks} />
}
