import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type JSX,
  type ReactNode,
} from 'react'
import { useAuth } from '../contexts/AuthContext'
import { supabase, isSupabaseConfigured } from './supabase'
import { readUserCache, writeUserCache } from './userScope'

/** 可兑换/可访问的功能键；数据库 user_features.feature 只接受这两个值 */
export type FeatureKey = 'politics' | 'algorithm'

export interface FeatureMeta {
  key: FeatureKey
  name: string
  shortName: string
  tagline: string
  highlights: string[]
  path: string
  accent: 'indigo' | 'red'
}

/**
 * 门禁页与入口卡片共用的功能元信息。
 * 放在这里而不是各页面里，避免「算法/政治」的名称、卖点、入口路径出现多份而漂移。
 */
export const FEATURE_META: Record<FeatureKey, FeatureMeta> = {
  algorithm: {
    key: 'algorithm',
    name: '算法通关村',
    shortName: '算法',
    tagline: '编程导航算法通关村 · 第 3 期，从入门到进阶的完整算法教程',
    highlights: [
      '110 篇教程，覆盖 23 个关卡',
      'C / Java / Python 多语言代码示例',
      '按关卡记录学习进度，随时继续',
    ],
    path: '/algorithm',
    accent: 'indigo',
  },
  politics: {
    key: 'politics',
    name: '考研政治一页纸',
    shortName: '政治',
    tagline: '2027 考研政治一页纸，核心考点与解题手册一站备齐',
    highlights: [
      '马原 · 史纲 · 时政 100 个核心考点',
      '判断正误、错题复盘与会议速查',
      '解题手册按题型归类，随查随用',
    ],
    path: '/politics',
    accent: 'red',
  },
}

/** 管理员直通，无需兑换码；保留作者本人维护内容的入口 */
export const ADMIN_EMAILS: string[] = ['hs21by@gmail.com']

export function isAdminEmail(email?: string | null): boolean {
  const normalized = email?.trim().toLowerCase()
  if (!normalized) return false
  return ADMIN_EMAILS.includes(normalized)
}

export interface RedeemResult {
  ok: boolean
  feature?: FeatureKey
  error?: string
}

export interface FeatureAccessValue {
  features: FeatureKey[]
  loading: boolean
  error: string | null
  hasFeature: (feature: FeatureKey) => boolean
  isAdmin: boolean
  redeem: (code: string) => Promise<RedeemResult>
  refresh: () => Promise<void>
}

/** 本地缓存基名；实际键会带账号 id，避免换账号后串用权益 */
const CACHE_BASE = 'feature-access-v1'

/** RPC 返回结构（数据库里是 jsonb，这里按约定收窄） */
interface RedeemPayload {
  ok: boolean
  feature?: string
  error?: string
}

const REDEEM_ERROR_MESSAGES: Record<string, string> = {
  invalid: '兑换码无效',
  expired: '兑换码已过期',
  used: '兑换码已被使用',
  unauthorized: '请先登录后再兑换',
}

function mapRedeemError(code: string | undefined): string {
  return (code && REDEEM_ERROR_MESSAGES[code]) || '兑换失败，请稍后重试'
}

function isFeatureKey(value: unknown): value is FeatureKey {
  return value === 'politics' || value === 'algorithm'
}

/** 规范化缓存里的 JSON 数组，过滤历史脏数据与未知功能 */
function normalizeFeatures(value: unknown): FeatureKey[] {
  if (!Array.isArray(value)) return []
  const result: FeatureKey[] = []
  for (const item of value) {
    if (isFeatureKey(item) && !result.includes(item)) result.push(item)
  }
  return result
}

/** 云端返回的是 { feature }[]，只取合法功能键 */
function featuresFromRows(rows: unknown): FeatureKey[] {
  if (!Array.isArray(rows)) return []
  const result: FeatureKey[] = []
  for (const row of rows) {
    const feature = (row as { feature?: unknown } | null)?.feature
    if (isFeatureKey(feature) && !result.includes(feature)) result.push(feature)
  }
  return result
}

function readCachedFeatures(userId: string): FeatureKey[] {
  const raw = readUserCache(CACHE_BASE, userId)
  if (!raw) return []
  try {
    return normalizeFeatures(JSON.parse(raw))
  } catch {
    return []
  }
}

function saveCachedFeatures(userId: string, features: FeatureKey[]): void {
  writeUserCache(CACHE_BASE, JSON.stringify(features), userId)
}

const FeatureAccessContext = createContext<FeatureAccessValue | undefined>(undefined)

export function FeatureAccessProvider({ children }: { children: ReactNode }): JSX.Element {
  const { user } = useAuth()
  const [features, setFeatures] = useState<FeatureKey[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  /** 当前渲染使用的账号；异步回调用它确认结果仍属于当前账号 */
  const userIdRef = useRef<string | null>(null)
  /** 与 features 同步的镜像，供 redeem 合并时读取最新值，避免依赖 state */
  const featuresRef = useRef<FeatureKey[]>([])
  /** 请求序号：账号切换或新请求发起时递增，旧请求返回后直接丢弃 */
  const requestIdRef = useRef(0)

  const applyFeatures = useCallback((next: FeatureKey[]) => {
    featuresRef.current = next
    setFeatures(next)
  }, [])

  /**
   * 从云端拉取权益。
   * 成功以云为准并回写缓存；失败保留本机缓存（离线仍可进入已解锁页面）。
   */
  const loadFromCloud = useCallback(
    async (userId: string) => {
      const requestId = ++requestIdRef.current

      if (!isSupabaseConfigured) {
        setError('后端服务未配置，暂无法同步权益')
        setLoading(false)
        return
      }

      try {
        const { data, error: queryError } = await supabase
          .from('user_features')
          .select('feature')
          .eq('user_id', userId)

        // 账号已切换：旧请求结果作废，绝不写进新账号的状态
        if (requestId !== requestIdRef.current || userIdRef.current !== userId) return

        if (queryError) {
          setError('权益校验失败，当前显示本机缓存')
          return
        }

        const next = featuresFromRows(data)
        applyFeatures(next)
        saveCachedFeatures(userId, next)
        setError(null)
      } catch {
        if (requestId !== requestIdRef.current || userIdRef.current !== userId) return
        setError('权益校验失败，当前显示本机缓存')
      } finally {
        if (requestId === requestIdRef.current && userIdRef.current === userId) {
          setLoading(false)
        }
      }
    },
    [applyFeatures],
  )

  useEffect(() => {
    const userId = user?.id ?? null
    userIdRef.current = userId
    // 账号变化先让在途请求失效，防止 A 的结果覆盖 B
    requestIdRef.current += 1

    if (!userId) {
      // 登出只清内存，不删缓存：同一账号再次登录可先离线恢复
      applyFeatures([])
      setError(null)
      setLoading(false)
      return
    }

    // 切换账号：先清空上一账号的内存状态，再立即读本账号缓存（断网也能用）
    applyFeatures([])
    applyFeatures(readCachedFeatures(userId))
    setError(null)
    setLoading(true)
    void loadFromCloud(userId)
  }, [user?.id, applyFeatures, loadFromCloud])

  const isAdmin = isAdminEmail(user?.email)

  const hasFeature = useCallback(
    (feature: FeatureKey) => {
      if (isAdmin) return true
      return features.includes(feature)
    },
    [features, isAdmin],
  )

  const refresh = useCallback(async () => {
    const userId = userIdRef.current
    if (!userId) return
    setLoading(true)
    await loadFromCloud(userId)
  }, [loadFromCloud])

  const redeem = useCallback(async (code: string): Promise<RedeemResult> => {
    const userId = userIdRef.current
    if (!userId) return { ok: false, error: '请先登录后再兑换' }

    const normalized = code.trim().toUpperCase()
    if (!normalized) return { ok: false, error: '请输入兑换码' }

    try {
      const { data, error: rpcError } = await supabase.rpc('redeem_feature_code', {
        p_code: normalized,
      })

      if (rpcError) {
        return { ok: false, error: '兑换服务暂时不可用，请确认数据库迁移已执行或稍后重试' }
      }

      const payload = (data ?? null) as RedeemPayload | null
      if (!payload || !payload.ok) {
        return { ok: false, error: mapRedeemError(payload?.error) }
      }
      if (!isFeatureKey(payload.feature)) {
        return { ok: false, error: '兑换服务返回了未知功能，请稍后重试' }
      }

      const feature = payload.feature
      // 兑换期间账号被切换：不要把这笔权益写进新账号的内存/缓存
      if (userIdRef.current !== userId) {
        return { ok: false, error: '登录状态已变更，请重试兑换' }
      }

      // 重复兑换同一功能是幂等的：已存在时不重复追加，但仍返回成功
      if (!featuresRef.current.includes(feature)) {
        const next = [...featuresRef.current, feature]
        applyFeatures(next)
        saveCachedFeatures(userId, next)
      }
      return { ok: true, feature }
    } catch {
      return { ok: false, error: '兑换服务暂时不可用，请确认数据库迁移已执行或稍后重试' }
    }
  }, [applyFeatures])

  const value: FeatureAccessValue = {
    features,
    loading,
    error,
    hasFeature,
    isAdmin,
    redeem,
    refresh,
  }

  // 本文件是 .ts（约定文件名），用 createElement 代替 JSX 语法
  return createElement(FeatureAccessContext.Provider, { value }, children)
}

export function useFeatureAccess(): FeatureAccessValue {
  const context = useContext(FeatureAccessContext)
  if (context === undefined) {
    throw new Error('useFeatureAccess must be used within a FeatureAccessProvider')
  }
  return context
}
