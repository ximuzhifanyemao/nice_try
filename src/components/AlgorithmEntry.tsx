import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import { useFeatureAccess } from '../lib/featureAccess'

/**
 * 首页的「算法通关村」入口卡片。
 * 用「算」字印章 + indigo/cyan 渐变承载，与政治卡片的暖纸色区分。
 * 未解锁时只保留「兑换解锁」按钮，点击进入算法页由 FeatureGate 展示兑换页。
 */
export default function AlgorithmEntry() {
  const { hasFeature } = useFeatureAccess()
  const unlocked = hasFeature('algorithm')

  return (
    <div className="group relative flex items-center gap-3 overflow-hidden rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50 via-white to-cyan-50 px-3.5 py-3 transition-all hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-[0_10px_28px_-18px_rgba(67,56,202,0.55)] dark:border-indigo-500/20 dark:from-indigo-500/10 dark:via-slate-900 dark:to-cyan-500/10 dark:hover:border-indigo-500/30">
      <span
        aria-hidden
        className="pointer-events-none absolute -right-6 -top-8 h-24 w-24 rounded-full bg-indigo-200/30 blur-2xl dark:bg-indigo-500/10"
      />
      <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 text-[15px] font-semibold tracking-widest text-white shadow-[0_8px_18px_-10px_rgba(67,56,202,0.8)]">
        算
      </span>
      <Link to="/algorithm" className="relative min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-semibold text-gray-800 dark:text-slate-100">算法通关村</span>
          <span className="shrink-0 rounded-full bg-indigo-100/80 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
            第 3 期
          </span>
          {!unlocked && (
            <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-500 dark:bg-slate-700/60 dark:text-slate-400">
              <Icon name="lock" size={10} />
              未解锁
            </span>
          )}
        </span>
        <span className="mt-0.5 block truncate text-[11px] text-gray-500 dark:text-slate-400">
          110 篇 · 23 个分组 · 41.6 万字
        </span>
      </Link>
      <span className="relative flex shrink-0 items-center gap-1.5">
        {unlocked ? (
          <Link
            to="/algorithm"
            className="flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white shadow-[0_6px_14px_-8px_rgba(67,56,202,0.7)] transition-colors hover:bg-indigo-500"
          >
            打开
            <Icon name="chevronRight" size={12} />
          </Link>
        ) : (
          <Link
            to="/algorithm"
            className="rounded-full bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white shadow-[0_6px_14px_-8px_rgba(67,56,202,0.7)] transition-colors hover:bg-indigo-500"
          >
            兑换解锁
          </Link>
        )}
      </span>
    </div>
  )
}
