import { useCallback, useEffect, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { User } from '@supabase/supabase-js'
import { useAuth } from '../contexts/AuthContext'
import {
  abandonPomo,
  loadPomoState,
  pausePomo,
  resumePomo,
  savePomoState,
} from '../lib/pomodoro'
import {
  finishSharedTimer,
  loadSharedTimer,
  pauseSharedTimer,
  resumeSharedTimer,
  saveOrStashSession,
} from '../lib/timerSync'

/** 外部（任务栏按钮）改了计时状态后通知各界面重新读取共享存储 */
function notifyExternalChange() {
  window.dispatchEvent(new Event('kaoyan-timer-external'))
}

/** 当前计时阶段：与 Rust 侧按钮状态一一对应 */
function readPhase(): 'idle' | 'running' | 'paused' | 'pomo-running' | 'pomo-paused' {
  const pomo = loadPomoState()
  if (pomo) return pomo.paused ? 'pomo-paused' : 'pomo-running'
  const running = loadSharedTimer()
  if (!running) return 'idle'
  return running.paused ? 'paused' : 'running'
}

/** 暂停/继续当前计时（番茄钟优先，其次正计时） */
function toggleTimer() {
  const pomo = loadPomoState()
  if (pomo) {
    const now = Date.now()
    savePomoState(pomo.paused ? resumePomo(pomo, now) : pausePomo(pomo, now))
    notifyExternalChange()
    return
  }
  const running = loadSharedTimer()
  if (!running) return
  if (running.paused) resumeSharedTimer()
  else pauseSharedTimer()
  notifyExternalChange()
}

/** 结束当前计时：番茄钟按已专注时长入账，正计时走「先落队列再补传」 */
async function stopTimer(user: User | null) {
  const pomo = loadPomoState()
  if (pomo) {
    const session = abandonPomo(pomo, Date.now())
    savePomoState(null)
    if (session) await saveOrStashSession(user, session)
    notifyExternalChange()
    return
  }
  if (!loadSharedTimer()) return
  await finishSharedTimer(user)
  notifyExternalChange()
}

/**
 * 把 Windows 任务栏缩略图按钮接到计时状态上：
 * - Rust 侧点击按钮发 `taskbar:toggle|stop|expand` 事件，这里落到共享计时状态；
 * - 每秒把最新阶段回写给 Rust，切换「暂停/继续」图标与按钮可用状态。
 *
 * 只在 Tauri 桌面版挂载；预览台的假 invoke 会静默吞掉状态回写。
 */
export function useTaskbarBridge(fullMode: boolean, onToggleMode: () => void) {
  const { user } = useAuth()
  const userRef = useRef(user)
  userRef.current = user
  const fullModeRef = useRef(fullMode)
  fullModeRef.current = fullMode
  const toggleModeRef = useRef(onToggleMode)
  toggleModeRef.current = onToggleMode

  /** 只在阶段变化时跨 IPC 回写，避免每秒都打扰 Rust */
  const lastPhaseRef = useRef('')
  const syncPhase = useCallback(() => {
    const phase = readPhase()
    if (phase === lastPhaseRef.current) return
    lastPhaseRef.current = phase
    void invoke('taskbar_set_state', { state: phase }).catch(() => {})
  }, [])

  // 任务栏按钮点击 → 共享计时状态
  useEffect(() => {
    let disposed = false
    const unlisteners: Array<() => void> = []
    const bind = (event: string, handler: () => void) => {
      void listen(event, () => {
        if (disposed) return
        handler()
        syncPhase()
      }).then((un) => {
        if (disposed) un()
        else unlisteners.push(un)
      })
    }

    bind('taskbar:toggle', () => toggleTimer())
    bind('taskbar:stop', () => void stopTimer(userRef.current))
    bind('taskbar:expand', () => {
      // Rust 已经把窗口还原到前台；精简模式下再切到全部功能
      if (!fullModeRef.current) toggleModeRef.current()
    })

    return () => {
      disposed = true
      unlisteners.forEach((un) => un())
    }
  }, [syncPhase])

  // 阶段变化 → 任务栏按钮图标/可用状态（挂载时先同步一次）
  useEffect(() => {
    syncPhase()
    const id = window.setInterval(syncPhase, 1000)
    return () => window.clearInterval(id)
  }, [syncPhase])
}
