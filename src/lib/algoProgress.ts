import { useCallback, useEffect, useState } from 'react'
import { readUserCache, writeUserCache } from './userScope'

/**
 * 算法通关村的学习进度（本机按账号隔离）。
 *
 * completed 的键是文档 id，值是完成日期（本地 YYYY-MM-DD）；
 * lastDocId 记录上次阅读的文档，用于「继续学习」。
 */

const ALGO_PROGRESS_KEY = 'algo-progress-v1'

export interface AlgoProgressState {
  completed: Record<string, string>
  lastDocId: string | null
}

const EMPTY_STATE: AlgoProgressState = { completed: {}, lastDocId: null }

function localDateKey(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

function sanitizeState(value: unknown): AlgoProgressState {
  const obj = (value ?? {}) as Partial<AlgoProgressState>
  const completed: Record<string, string> = {}
  if (obj.completed && typeof obj.completed === 'object' && !Array.isArray(obj.completed)) {
    for (const [id, date] of Object.entries(obj.completed)) {
      if (!id || typeof date !== 'string' || !date) continue
      completed[id] = date
    }
  }
  return {
    completed,
    lastDocId: typeof obj.lastDocId === 'string' && obj.lastDocId ? obj.lastDocId : null,
  }
}

export function loadAlgoProgress(userId?: string | null): AlgoProgressState {
  try {
    const raw = readUserCache(ALGO_PROGRESS_KEY, userId)
    return raw ? sanitizeState(JSON.parse(raw)) : { ...EMPTY_STATE, completed: {} }
  } catch {
    return { ...EMPTY_STATE, completed: {} }
  }
}

export function saveAlgoProgress(state: AlgoProgressState, userId?: string | null): void {
  try {
    writeUserCache(ALGO_PROGRESS_KEY, JSON.stringify(state), userId)
  } catch {
    /* 隐私模式 / 配额不足时保持内存态 */
  }
}

export function useAlgoProgress(userId: string | null): {
  completed: Record<string, string>
  lastDocId: string | null
  isCompleted: (id: string) => boolean
  markComplete: (id: string) => void
  setLastDoc: (id: string) => void
} {
  const [state, setState] = useState<AlgoProgressState>(() => loadAlgoProgress(userId))
  /** state 当前所属账号：切换账号的瞬间 state 仍停留在上一账号，禁止把它写进新账号 */
  const [owner, setOwner] = useState<string | null>(userId)

  /* 切换账号 / 登出：先切换到当前账号（或空）的本机进度 */
  useEffect(() => {
    setOwner(userId)
    setState(loadAlgoProgress(userId))
  }, [userId])

  /* 只持久化 state 自己所属的账号 */
  useEffect(() => {
    if (owner !== userId) return
    saveAlgoProgress(state, userId)
  }, [state, owner, userId])

  const isCompleted = useCallback((id: string) => !!state.completed[id], [state.completed])

  const markComplete = useCallback((id: string) => {
    setState((prev) => {
      const completed = { ...prev.completed }
      if (completed[id]) delete completed[id]
      else completed[id] = localDateKey()
      return { ...prev, completed }
    })
  }, [])

  const setLastDoc = useCallback((id: string) => {
    setState((prev) => (prev.lastDocId === id ? prev : { ...prev, lastDocId: id }))
  }, [])

  return {
    completed: state.completed,
    lastDocId: state.lastDocId,
    isCompleted,
    markComplete,
    setLastDoc,
  }
}
