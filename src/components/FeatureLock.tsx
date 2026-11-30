import { useState, type FormEvent } from 'react'
import { useToast } from '../lib/Toast'
import { useFeatureAccess } from '../lib/featureAccess'

/**
 * 未解锁时的兑换门禁。
 *
 * 按产品要求只展示「请输入兑换码」和输入框，不介绍功能内容、名称或卖点；
 * 兑换成功后 FeatureAccessProvider 更新权益，FeatureGate 会把这里换成真正的页面。
 */
export default function FeatureLock() {
  const { redeem } = useFeatureAccess()
  const { show } = useToast()

  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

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

    show('解锁成功', { icon: '✅' })
  }

  return (
    <div className="mx-auto flex min-h-[50vh] w-full max-w-sm items-center justify-center px-4 py-10">
      <form onSubmit={handleSubmit} className="card w-full space-y-3 p-5">
        <div>
          <label htmlFor="feature-redeem-code" className="label">
            请输入兑换码
          </label>
          <input
            id="feature-redeem-code"
            type="text"
            value={code}
            onChange={(event) => {
              setCode(event.target.value.toUpperCase())
              setError(null)
            }}
            autoComplete="off"
            spellCheck={false}
            placeholder="兑换码"
            className="input font-mono tracking-wide"
          />
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-500 dark:text-red-400">
            {error}
          </p>
        )}

        <button type="submit" disabled={submitting} className="btn-primary w-full">
          {submitting ? '兑换中…' : '兑换'}
        </button>
      </form>
    </div>
  )
}
