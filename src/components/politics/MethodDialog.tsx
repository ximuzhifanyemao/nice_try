import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import type { PoliticsMethod } from '../../lib/politicsMethods'

/**
 * 方法论详情：判断题作答后，从解析里的「查看方法论 / 墓碑词」打开。
 *
 * 内容按原书换行拆段；`[[IMG:n]]` 占位会还原成条目自带的配图。
 * 与原网页一致：以 ✅ / ❌ 标注的示例行做浅色底提示。
 */

type MethodBlock = { type: 'text'; text: string; tone: '' | 'ok' | 'bad' } | { type: 'image'; src: string }

function buildBlocks(method: PoliticsMethod): MethodBlock[] {
  const lines: string[] = []
  for (const raw of method.text.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    /* 原书里以标点开头的续行，接回上一段 */
    if (lines.length && /^[，。、；：？！）】」』%]/.test(line)) lines[lines.length - 1] += line
    else lines.push(line)
  }

  const blocks: MethodBlock[] = []
  for (const line of lines) {
    const image = /^\[\[IMG:(\d+)\]\]$/.exec(line)
    if (image) {
      const src = method.images?.[Number(image[1])]
      if (src) blocks.push({ type: 'image', src })
      continue
    }
    const tone = line.includes('❌') ? 'bad' : line.includes('✅') ? 'ok' : ''
    blocks.push({ type: 'text', text: line, tone })
  }
  return blocks
}

export default function MethodDialog({
  method,
  matchedKw,
  onClose,
}: {
  method: PoliticsMethod
  /** 关键词命中时展示的墓碑词 */
  matchedKw?: string
  onClose: () => void
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const blocks = buildBlocks(method)

  return createPortal(
    <div className="pp-root pp-layer">
      <div className="layer-backdrop" onClick={onClose} />
      <div className="search-modal method-modal" role="dialog" aria-modal="true" aria-label="方法论详情">
        <header className="method-modal-head">
          <div className="method-modal-title">
            <p className="method-modal-eyebrow">
              {method.group}
              {matchedKw ? ` · 命中「${matchedKw}」` : ''}
            </p>
            <h2>{method.title}</h2>
          </div>
          <button type="button" className="modal-close" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="method-modal-body">
          {blocks.map((block, index) =>
            block.type === 'image' ? (
              <img key={index} src={block.src} alt="原书配图" />
            ) : (
              <p key={index} className={`method-modal-line${block.tone ? ` is-${block.tone}` : ''}`}>
                {block.text}
              </p>
            ),
          )}
        </div>
        <div className="method-modal-foot">来自《2027 这就是一页纸 · 考研政治解题方法手册》</div>
      </div>
    </div>,
    document.body,
  )
}
