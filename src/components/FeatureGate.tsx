import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useFeatureAccess, type FeatureKey } from '../lib/featureAccess'
import FeatureLock from './FeatureLock'

/**
 * 付费功能门禁：未登录去登录，未解锁展示兑换页，已解锁/管理员直接放行。
 *
 * 兑换成功后 FeatureAccessProvider 会更新 features，这里随之重新渲染 children，
 * 因此不需要在兑换处手动跳转。
 */
export default function FeatureGate({
  feature,
  children,
}: {
  feature: FeatureKey
  children: ReactNode
}) {
  const { user, loading: authLoading } = useAuth()
  const { loading: accessLoading, isAdmin, hasFeature } = useFeatureAccess()
  const location = useLocation()

  if (authLoading || (user && accessLoading)) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-200 dark:border-slate-700 border-t-blue-600 dark:border-t-blue-500" />
      </div>
    )
  }

  if (!user) {
    // HashRouter 下 location.pathname 已是 #/ 之后的路径，登录页读取 redirect 后回跳
    const redirect = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?redirect=${redirect}`} replace />
  }

  if (isAdmin || hasFeature(feature)) return <>{children}</>

  return <FeatureLock />
}
