/**
 * 桌面端「关闭按钮」行为偏好：
 * - exit：点 ✕ 直接退出程序（默认，保持原有行为）
 * - tray：点 ✕ 隐藏到系统托盘，计时继续在后台跑；托盘图标可恢复窗口
 *
 * 与「简洁模式方向」同一套同步方式：设置页改一次，
 * 挂件窗口（WidgetApp）收到 CustomEvent / storage 后立即把偏好同步给 Rust。
 */
export type CloseBehavior = 'exit' | 'tray'

const STORAGE_KEY = 'kaoyan_desktop_close_behavior'
const CHANGE_EVENT = 'kaoyan:desktop-close-behavior'

/** 读取关闭行为偏好；无记录 / 非法值回退「直接退出」 */
export function getCloseBehavior(): CloseBehavior {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'tray' ? 'tray' : 'exit'
  } catch {
    return 'exit'
  }
}

/** 设置并持久化关闭行为，同时通知同页订阅者 */
export function setCloseBehavior(behavior: CloseBehavior): CloseBehavior {
  try {
    localStorage.setItem(STORAGE_KEY, behavior)
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: behavior }))
  } catch {
    /* ignore */
  }
  return behavior
}

/** 订阅关闭行为变化：同页 CustomEvent + 跨窗口 storage + focus 兜底 */
export function subscribeCloseBehavior(cb: (behavior: CloseBehavior) => void): () => void {
  const sync = () => cb(getCloseBehavior())
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === STORAGE_KEY) sync()
  }
  window.addEventListener(CHANGE_EVENT, sync)
  window.addEventListener('storage', onStorage)
  window.addEventListener('focus', sync)
  return () => {
    window.removeEventListener(CHANGE_EVENT, sync)
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('focus', sync)
  }
}
