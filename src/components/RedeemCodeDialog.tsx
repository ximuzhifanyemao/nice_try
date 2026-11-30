import { useEffect, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useToast } from '../lib/Toast'
import { FEATURE_META, useFeatureAccess } from '../lib/featureAccess'
import { Icon } from './Icon'

/**
 * 通用兑换码弹窗（「我的」页等入口复用）。
 * 与 FeatureLock 共用同一个 redeem()，不重复实现兑换逻辑。
 */
export default function RedeemCodeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { features, redeem, isAdmin } = useFeatureAccess()
  const { show } = useToast()

  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // 每次打开都从空白状态开始，避免上次的错误/兑换码残留
  useEffect(() => {
    if (!open) return
    setCode('')
    setError(null)
    setSubmitting(false)
  }, [open])

  // 打开时锁定页面滚动，Esc 关闭；关闭/卸载时恢复
  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, onClose])

  if (!open) return null

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting) return

    const normalized = code.trim()
    if (!normalized) {
      setError('请输入兑换码')
      return
    }

    setSubmitting(true)
    setError(null)
    const result = await redeem(normalized)
    setSubmitting(false)

    if (!result.ok) {
      setError(result.error ?? '兑换失败，请稍后重试')
      return
    }

    const unlockedFeature = result.feature
    show(unlockedFeature ? `已解锁：${FEATURE_META[unlockedFeature].name}` : '兑换成功', { icon: '✅' })
    onClose()
  }

  // portal 到 body：桌面 ScaleToFit 的 transform 会让 fixed 元素相对整页定位
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="redeem-dialog-title"
        className="w-full max-w-md rounded-xl border border-gray-100 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-800"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <h3 id="redeem-dialog-title" className="text-lg font-semibold text-gray-900 dark:text-slate-100">
            兑换码
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="cursor-pointer rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-200"
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <p className="mt-2 text-sm leading-relaxed text-gray-600 dark:text-slate-300">
          输入兑换码解锁算法通关村或考研政治一页纸。
        </p>

        <div className="mt-4 rounded-xl bg-gray-50 px-3 py-2.5 dark:bg-slate-900/40">
          <p className="text-xs font-medium text-gray-500 dark:text-slate-400">当前已解锁</p>
          {isAdmin ? (
            <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">管理员账号：全部功能已解锁</p>
          ) : features.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {features.map((feature) => (
                <span
                  key={feature}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                >
                  <Icon name="check" size={12} />
                  {FEATURE_META[feature].name}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">尚未解锁任何付费内容</p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label htmlFor="redeem-dialog-code" className="label">
              请输入兑换码
            </label>
            <input
              id="redeem-dialog-code"
              type="text"
              value={code}
              onChange={(event) => {
                setCode(event.target.value.toUpperCase())
                setError(null)
              }}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              placeholder="ALGO-XXXX-XXXX"
              className="input font-mono tracking-wide"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-500 dark:text-red-400">
              {error}
            </p>
          )}

          <button type="submit" disabled={submitting} className="btn-primary w-full">
            {submitting ? '兑换中…' : '兑换并解锁'}
          </button>
        </form>
      </div>
    </div>,
    document.body,
  )
}
