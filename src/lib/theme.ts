const THEME_STORAGE_KEY = 'app_theme'

/** 主题：保留纸墨（暖纸书页）、晨光（渐变）和深色三套 */
export type ThemeMode = 'paper' | 'dawn' | 'dark'

export interface ThemeMeta {
  key: ThemeMode
  name: string
  desc: string
  /** 是否属于暗色系（决定 html.dark 是否启用） */
  dark: boolean
  /** 主题选择器里的渐变色块 */
  swatch: string
}

export const THEMES: ThemeMeta[] = [
  { key: 'paper', name: '纸墨', desc: '暖纸 · 朱印', dark: false, swatch: 'linear-gradient(135deg,#f4efe6,#a6342a)' },
  { key: 'dawn', name: '晨光', desc: '晨曦渐变', dark: false, swatch: 'linear-gradient(135deg,#fdf4ff,#c7d2fe,#a5f3fc)' },
  { key: 'dark', name: '深色', desc: '深夜蓝', dark: true, swatch: 'linear-gradient(135deg,#1e293b,#0f172a)' },
]

const DARK_THEMES = new Set<ThemeMode>(['dark'])
const VALID: ThemeMode[] = THEMES.map((theme) => theme.key)

function isTheme(v: unknown): v is ThemeMode {
  return typeof v === 'string' && (VALID as string[]).includes(v)
}

/** 读取持久化主题；无记录时默认「纸墨」（系统深色偏好则用「深色」） */
export function getInitialTheme(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY)
    // 已下线的主题迁到最接近的保留主题，避免老用户落回默认而丢失明暗偏好
    if (raw === 'ink' || raw === 'dusk' || raw === 'starry') {
      localStorage.setItem(THEME_STORAGE_KEY, 'dark')
      return 'dark'
    }
    if (raw === 'light') {
      localStorage.setItem(THEME_STORAGE_KEY, 'paper')
      return 'paper'
    }
    if (isTheme(raw)) return raw
  } catch {
    /* ignore */
  }
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'paper'
  }
  return 'paper'
}

/** 当前生效的主题（供组件初始化显示） */
export function getCurrentTheme(): ThemeMode {
  const attr = document.documentElement.getAttribute('data-theme')
  if (isTheme(attr)) return attr
  return document.documentElement.classList.contains('dark') ? 'dark' : 'paper'
}

/** 应用主题到 <html>：data-theme 标识主题，dark class 决定 dark: 变体是否生效 */
export function applyTheme(mode: ThemeMode) {
  const root = document.documentElement
  root.classList.toggle('dark', DARK_THEMES.has(mode))
  root.setAttribute('data-theme', mode)
  // 同步移动端状态栏/浏览器地址栏底色（否则纸墨主题下仍是深蓝）
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) {
    meta.setAttribute(
      'content',
      mode === 'paper' ? '#f4efe6' : DARK_THEMES.has(mode) ? '#0f172a' : '#f8fafc',
    )
  }
}

/** 设置并持久化主题 */
export function setTheme(mode: ThemeMode): ThemeMode {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode)
  } catch {
    /* ignore */
  }
  applyTheme(mode)
  return mode
}

/** 依次轮换主题（顺序与 THEMES 一致，末位回到首位） */
export function nextTheme(): ThemeMode {
  const current = getCurrentTheme()
  const idx = VALID.indexOf(current)
  const next = VALID[(idx + 1) % VALID.length]
  return setTheme(next)
}