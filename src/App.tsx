import { lazy, Suspense, useEffect, useLayoutEffect, createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { HashRouter, Routes, Route, Link, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { UpdateProvider } from './contexts/UpdateContext'
import { LogsProvider } from './contexts/LogsContext'
import Navbar from './components/Navbar'
import BottomTab from './components/BottomTab'
import ProtectedRoute from './components/ProtectedRoute'
import UpdateChecker from './components/UpdateChecker'
import AchievementNotifier from './components/AchievementNotifier'
import CheckinReminder from './components/CheckinReminder'
import { ToastProvider } from './lib/Toast'
import { FeatureAccessProvider } from './lib/featureAccess'
import FeatureGate from './components/FeatureGate'
import { Capacitor } from '@capacitor/core'
import { App as CapacitorApp } from '@capacitor/app'
import { isTauri } from '@tauri-apps/api/core'

// 路由级代码分割：按需加载页面，减少首屏 bundle 体积
const Home = lazy(() => import('./pages/Home'))
const Login = lazy(() => import('./pages/Login'))
const Register = lazy(() => import('./pages/Register'))
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'))
const ResetPassword = lazy(() => import('./pages/ResetPassword'))
const MyRecords = lazy(() => import('./pages/MyRecords'))
const NewRecord = lazy(() => import('./pages/NewRecord'))
const EditRecord = lazy(() => import('./pages/EditRecord'))
const Summary = lazy(() => import('./pages/Summary'))
const TimerPage = lazy(() => import('./pages/TimerPage'))
const Profile = lazy(() => import('./pages/Profile'))
const Trash = lazy(() => import('./pages/Trash'))
const Achievements = lazy(() => import('./pages/Achievements'))
const GoalPage = lazy(() => import('./pages/GoalPage'))
const EnglishCheckin = lazy(() => import('./pages/EnglishCheckin'))
const Politics = lazy(() => import('./pages/Politics'))
const Algorithm = lazy(() => import('./pages/Algorithm'))
const AlgorithmDoc = lazy(() => import('./pages/AlgorithmDoc'))
const StudyNotes = lazy(() => import('./pages/StudyNotes'))
const QuestionBank = lazy(() => import('./pages/QuestionBank'))
const Settings = lazy(() => import('./pages/Settings'))
const WeeklySummary = lazy(() => import('./pages/WeeklySummary'))
const QrLogin = lazy(() => import('./pages/QrLogin'))
const ScanQr = lazy(() => import('./pages/ScanQr'))
const Download = lazy(() => import('./pages/Download'))

/** 首页布局上下文：桌面端「全部功能」全功能模式下强制双栏布局 */
export const HomeLayoutContext = createContext<{ twoCol: boolean; wide: boolean }>({ twoCol: false, wide: false })

/** 页面内容是否放宽到更宽的布局（桌面端全功能模式下） */
export function useWideLayout(): boolean {
  return useContext(HomeLayoutContext).wide
}

/** 自适应缩放的下限兜底：极端窄高窗口下也不至于缩到看不清 */
const MIN_FIT_SCALE = 0.4

/**
 * 桌面「全部功能」模式下，让页面内容按内容高度自适应缩放填满窗口。
 * 首页本身已用 forceTwoCol 双栏单屏，无需缩放，故跳过首页。
 *
 * 当内容高度超过视口 1.05 倍时按原始尺寸渲染并允许纵向滚动，不再继续缩小，
 * 保证桌面端读起来是「原尺寸的桌面页面」而不是被塞小的手机页面。
 *
 * 关键约束：内容层必须始终保持固定布局宽度（100%），绝不能用 `width: 100% / scale`
 * 反向补偿缩放后的视觉宽度。否则会形成正反馈——
 * scale 变小 → 布局变宽 → aspect-square / aspect-[5/4] 这类元素高度变大 → scrollHeight 变大
 * → scale 更小；再加上宽度兜底分支 `ow / scrollWidth` 恒 ≤ 当前 scale（因为
 * scrollWidth ≥ clientWidth = ow / scale），scale 就成了只能降不能升的单向棘轮，
 * 页面会一路缩小下去。固定布局宽度后，测量值与已应用的缩放无关，结果天然收敛。
 */
function ScaleToFit({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const location = useLocation()
  const outerRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)

  useLayoutEffect(() => {
    if (!enabled) {
      setScale(1)
      return
    }
    const outer = outerRef.current
    const inner = innerRef.current
    if (!outer || !inner) return

    let raf = 0
    let settleTimer: ReturnType<typeof setTimeout> | null = null
    // rAF 节流：合并同一帧内的多次回调，避免 ResizeObserver 抖动与循环告警
    const measure = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const ow = outer.clientWidth
        const oh = outer.clientHeight
        const ih = inner.scrollHeight
        const iw = inner.scrollWidth
        if (ow <= 0 || oh <= 0 || ih <= 0 || iw <= 0) return
        // 只对「刚刚超出一点」的高度做轻微缩放（避免为几像素高度差拉出滚动条）；
        // 明显超高（超过视口 5%）时按原始尺寸渲染并交给内容列滚动 ——
        // 桌面软件的常态是「原尺寸 + 滚动」，把页面整体缩小会读起来像被塞小的手机页面
        if (ih > oh * 1.05) {
          setScale(1)
          return
        }
        // 按高度缩放，同时用宽度兜底保证不横向溢出；不放大（上限 1）
        const next = Math.max(MIN_FIT_SCALE, Math.min(1, oh / ih, ow / iw))
        // 迟滞：微小变化保持原缩放，避免科目增删等瞬时高度波动引发整页跳动
        setScale((prev) => (Math.abs(prev - next) < 0.03 ? prev : next))
      })
    }
    const apply = () => {
      cancelAnimationFrame(raf)
      measure()
    }
    // 静默窗口：内容变化后等 200ms 稳定期再重算，避免交互过程中整页反复缩放
    const schedule = () => {
      if (settleTimer !== null) clearTimeout(settleTimer)
      settleTimer = setTimeout(apply, 200)
    }
    // 立即计算：首帧/启用、切换页面时马上测量，跳过静默窗口的 200ms 空白帧
    const flush = () => {
      if (settleTimer !== null) {
        clearTimeout(settleTimer)
        settleTimer = null
      }
      apply()
    }

    flush()
    const ro = new ResizeObserver(schedule)
    ro.observe(outer)
    ro.observe(inner)
    return () => {
      cancelAnimationFrame(raf)
      if (settleTimer !== null) clearTimeout(settleTimer)
      ro.disconnect()
    }
  }, [location.pathname, enabled])

  // 非桌面全功能模式，或首页已双栏单屏，直接渲染不缩放
  if (!enabled || location.pathname === '/') return <>{children}</>

  return (
    <div ref={outerRef} className="w-full h-full overflow-y-auto min-h-0">
      <div
        ref={innerRef}
        style={{
          transform: `scale(${scale})`,
          transformOrigin: 'top center',
          width: '100%', // 布局宽度固定，避免缩放正反馈循环（见上方注释）
          transition: 'transform 200ms ease', // 残余的再缩放做平滑过渡而非跳动
        }}
      >
        {children}
      </div>
    </div>
  )
}

function PageLoading() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-200 dark:border-slate-700 border-t-blue-600 dark:border-t-blue-500" />
    </div>
  )
}

/** 网页端公开路径：登录 / 注册 / 找回密码 / 扫码确认 / 下载落地页 */
const WEB_PUBLIC_PATHS = new Set(['/login', '/register', '/forgot-password', '/reset-password', '/qr-login', '/download'])

/**
 * 网页版登录门禁。
 *
 * 浏览器里除公开路径外，所有功能页都必须先登录；未登录访问首页等页面会直接跳到登录页。
 * 算法/政治需要登录后回到原页面，因此带上 redirect 查询参数；其余页面保持原有直接跳登录页的行为。
 * 桌面程序（Tauri）与手机 App（Capacitor）不走这道门禁，保留原有的游客首页与本地功能。
 */
function WebLoginGate({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  const isWeb = !isTauri() && !Capacitor.isNativePlatform()

  if (!isWeb) return <>{children}</>
  if (loading) return <PageLoading />
  if (!user && !WEB_PUBLIC_PATHS.has(location.pathname)) {
    const path = location.pathname + location.search
    // 算法/政治需要登录后回到原页面，因此带上 redirect 查询参数
    if (location.pathname === '/politics' || location.pathname.startsWith('/algorithm')) {
      return <Navigate to={`/login?redirect=${encodeURIComponent(path)}`} replace />
    }
    return <Navigate to="/login" replace state={{ from: path }} />
  }
  return <>{children}</>
}

function NotFound() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-16 text-center">
      <p className="text-6xl font-bold text-gray-200 dark:text-slate-700 mb-4">404</p>
      <p className="text-lg text-gray-600 dark:text-slate-300 mb-6">页面不存在或已被移除</p>
      <Link
        to="/"
        className="inline-block px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors cursor-pointer"
      >
        返回首页
      </Link>
    </div>
  )
}

/** 全局配置/认证错误横幅（如 Supabase 未配置时给出明确提示，避免无感知白屏） */
function ConfigBanner() {
  const { error } = useAuth()
  if (!error) return null
  return (
    <div className="bg-amber-100 dark:bg-amber-900/40 border-b border-amber-200 dark:border-amber-700/50 text-amber-800 dark:text-amber-200 text-center text-sm py-2 px-4">
      {error}
    </div>
  )
}

/** Capacitor 原生返回按钮处理：在 App 内导航回退，而非直接退出应用 */
function BackButtonHandler() {
  const navigate = useNavigate()
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const handler = CapacitorApp.addListener('backButton', () => {
      const hash = window.location.hash
      // 政治一页纸：系统返回键与页内「返回」保持一致，直接回首页；
      // 用 replace 避免首页再按一次返回又被送回政治页
      if (hash.startsWith('#/politics')) {
        navigate('/', { replace: true })
        return
      }
      // 如果当前页面不是首页，则导航回退；否则最小化应用
      if (hash !== '#/') {
        navigate(-1)
      } else {
        CapacitorApp.minimizeApp()
      }
    })
    return () => {
      handler.then((h) => h.remove())
    }
  }, [navigate])
  return null
}

/**
 * 页面切换淡入过渡：以路由 pathname 为 key 重新挂载子树，
 * 每次切页触发一次纯透明度淡入（无位移，避免干扰首页一屏布局）。
 * 需在 Router 内部使用（依赖 useLocation）。
 * fillHeight：桌面全功能模式下透传 100% 高度，保证首页 h-full 高度链不断。
 */
function PageFade({ children, fillHeight }: { children: ReactNode; fillHeight: boolean }) {
  const { pathname } = useLocation()
  return (
    <div key={pathname} className={`animate-[page-fade-in_0.25s_ease-out] ${fillHeight ? 'h-full min-h-0' : ''}`}>
      {children}
    </div>
  )
}

export default function App({
  hideBottomTab = false,
  hideNavbar = false,
  sidebar = null,
  topBar = null,
  fillHeight = false,
  forceTwoCol = false,
}: {
  hideBottomTab?: boolean
  hideNavbar?: boolean
  /** 需要侧边栏导航时传入（如桌面端展开模式）；必须在 Router 内部渲染，故由 App 接收）
   */ sidebar?: ReactNode | null
  /** 右侧内容列顶部的固定条（如桌面端窗口标题栏），不参与内容滚动，需与 fillHeight 搭配 */
  topBar?: ReactNode | null
  /** 桌面展开模式下用 100% 高度替代 100vh，让高度链条成立、内容列内部滚动 */
  fillHeight?: boolean
  /** 桌面「全部功能」全功能模式下强制首页双栏布局（无视视口宽度） */
  forceTwoCol?: boolean
}) {
  // 桌面展开模式（fillHeight）：用确定高度 h-full 替代 min-h，让百分比高度链条成立，
  // 侧边栏才能撑满整列高度并把底部按钮钉在可见区最底部；移动端保持 min-h-screen 原逻辑
  const pageHeight = fillHeight ? 'h-full' : 'min-h-screen'
  // 右侧主内容（全局横幅 + 路由页面）：侧边栏模式下整体放进内容滚动区
  const main = (
    <>
      <ConfigBanner />
      <UpdateChecker />
      <AchievementNotifier />
      <CheckinReminder />
      {!hideNavbar && <Navbar />}
      <Suspense fallback={<PageLoading />}>
        <HomeLayoutContext.Provider value={{ twoCol: forceTwoCol, wide: forceTwoCol }}>
        <WebLoginGate>
        <ScaleToFit enabled={forceTwoCol}>
        <PageFade fillHeight={fillHeight}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/qr-login" element={<QrLogin />} />
          {/* 公开下载落地页：分享图二维码扫码后打开，无需登录 */}
          <Route path="/download" element={<Download />} />
          {/* 考研政治一页纸：兑换权益解锁 */}
          <Route
            path="/politics"
            element={
              <FeatureGate feature="politics">
                <Politics />
              </FeatureGate>
            }
          />
          {/* 算法通关村：兑换权益解锁；文档阅读页同属算法权益 */}
          <Route
            path="/algorithm"
            element={
              <FeatureGate feature="algorithm">
                <Algorithm />
              </FeatureGate>
            }
          />
          <Route
            path="/algorithm/doc/:id"
            element={
              <FeatureGate feature="algorithm">
                <AlgorithmDoc />
              </FeatureGate>
            }
          />
          <Route element={<ProtectedRoute />}>
            <Route path="/my-records" element={<MyRecords />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/summary" element={<Summary />} />
            <Route path="/weekly-summary" element={<WeeklySummary />} />
            <Route path="/my-records/new" element={<NewRecord />} />
            <Route path="/my-records/:id/edit" element={<EditRecord />} />
            <Route path="/timer" element={<TimerPage />} />
            <Route path="/trash" element={<Trash />} />
            <Route path="/achievements" element={<Achievements />} />
            <Route path="/goal" element={<GoalPage />} />
            <Route path="/english-checkin" element={<EnglishCheckin />} />
            {/* 生词本已并入「记一记」：旧链接统一跳到生词分区，收藏的历史地址不会失效 */}
            <Route path="/vocabulary" element={<Navigate to="/study-notes?tab=vocab" replace />} />
            <Route path="/study-notes" element={<StudyNotes />} />
            {/* 题目：408 真题 + docs 中的真题变形题，按年份/关键词/题型检索 */}
            <Route path="/questions" element={<QuestionBank />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/scan-qr" element={<ScanQr />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
        </PageFade>
        </ScaleToFit>
        </WebLoginGate>
        </HomeLayoutContext.Provider>
      </Suspense>
    </>
  )
  return (
    <HashRouter>
      <ToastProvider>
        <BackButtonHandler />
        <UpdateProvider>
          <AuthProvider>
          <FeatureAccessProvider>
          <LogsProvider>
          {/* w-full：App 现在是桌面外壳里的 flex 行子项，不加宽度就会按内容收缩（右侧留出一条空白带） */}
          <div className={`relative isolate w-full overflow-x-clip ${pageHeight} theme-surface bg-gray-50 text-gray-900 dark:bg-slate-950 dark:text-slate-100 transition-colors duration-200 ${hideBottomTab ? '' : 'pb-16 sm:pb-0'}`}>
          {/* 顶部环境光：页面顶部分层淡出，增加呼吸感 */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-gradient-to-b from-indigo-100/70 via-indigo-50/40 to-transparent dark:from-indigo-500/10 dark:via-indigo-900/5 dark:to-transparent"
          />
          {sidebar ? (
            /* 桌面端：左侧边栏是与内容并列的独立整列，高度固定在窗口高度上且永不滚动；
               滚动职责全部交给右侧内容列内部的滚动区（滚轮上划下滑侧边栏都不动） */
            <div className={`relative flex ${pageHeight}`}>
              <div className={`${pageHeight} shrink-0`}>{sidebar}</div>
              <div className={`flex ${pageHeight} min-h-0 min-w-0 flex-1 flex-col`}>
                {topBar}
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                  {main}
                </div>
                {!hideBottomTab && <BottomTab />}
              </div>
            </div>
          ) : (
            <div className={`relative flex ${pageHeight}`}>
              <div className="flex-1 min-w-0">
                {main}
                {!hideBottomTab && <BottomTab />}
              </div>
            </div>
          )}
          </div>
          </LogsProvider>
          </FeatureAccessProvider>
      </AuthProvider>
      </UpdateProvider>
      </ToastProvider>
    </HashRouter>
  )
}