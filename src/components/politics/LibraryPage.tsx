import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../Icon'
import {
  POLITICS_CATEGORIES,
  POLITICS_TOTAL,
  catCls,
  catLabel,
  filterItems,
  padNo,
  previewHtml,
  type PoliticsFilters,
  type PoliticsItem,
  type PoliticsLocalState,
} from '../../lib/politics'

interface Props {
  state: PoliticsLocalState
  filters: PoliticsFilters
  onFiltersChange: (patch: Partial<PoliticsFilters>) => void
  onOpenItem: (no: number) => void
  onToggleMastered: (no: number) => void
  onToggleSave: (no: number) => void
}

const STATUS_OPTIONS: { value: PoliticsFilters['status']; label: string }[] = [
  { value: 'all', label: '全部状态' },
  { value: 'unmastered', label: '未掌握' },
  { value: 'mastered', label: '已掌握' },
  { value: 'saved', label: '已收藏' },
]

interface PickerOption {
  value: string
  label: string
  hint?: string
}

/**
 * 筛选选择器：用自绘的底部面板替代原生 select，
 * 避免手机上弹出浏览器那套老式单选列表，样式与纸墨主题保持一致。
 */
function FilterPicker({
  label,
  title,
  value,
  options,
  open,
  onToggle,
  onClose,
  onChange,
}: {
  label: string
  title: string
  value: string
  options: PickerOption[]
  open: boolean
  onToggle: () => void
  onClose: () => void
  onChange: (value: string) => void
}) {
  const current = options.find((option) => option.value === value) ?? options[0]
  /** 选项多时桌面端改成两列，保证不用滚动就能看全所有分组 */
  const multi = options.length > 6

  const layer = (
    <div className="picker-layer">
      <button type="button" className="picker-scrim" aria-label="关闭选择" onClick={onClose} />
      <div
        className={`picker-sheet${multi ? ' is-multi' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="picker-head">
          <b>{title}</b>
          <button type="button" className="picker-close" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </div>
        <div className={`picker-options${multi ? ' is-multi' : ''}`}>
          {options.map((option) => {
            const active = option.value === value
            return (
              <button
                key={option.value}
                type="button"
                className={`picker-option${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => {
                  onChange(option.value)
                  onClose()
                }}
              >
                <span className="picker-option-label">{option.label}</span>
                {option.hint && <span className="picker-option-hint">{option.hint}</span>}
                {active && <Icon name="check" size={14} />}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )

  return (
    <div className={`picker${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className="picker-trigger"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span>{current?.label ?? '全部'}</span>
        <Icon name="chevronDown" size={12} />
      </button>
      {/* portal 到 body：桌面全功能模式的 ScaleToFit 会给内容加 transform，
          挂在页面里会让 fixed 面板跟着整页高度居中，必须滚动才能看到 */}
      {open && createPortal(<div className="pp-root pp-layer">{layer}</div>, document.body)}
    </div>
  )
}

/** 知识库：搜索 + 科目/分组/状态筛选 + 卡片网格 */
export default function LibraryPage({
  state,
  filters,
  onFiltersChange,
  onOpenItem,
  onToggleMastered,
  onToggleSave,
}: Props) {
  const list = filterItems(filters, state)
  const groupOptions =
    filters.cat === '全部'
      ? []
      : (POLITICS_CATEGORIES.find((cat) => cat.name === filters.cat)?.groups ?? [])
  const [picker, setPicker] = useState<'group' | 'status' | null>(null)

  /* 选择面板打开时支持 Esc 关闭 */
  useEffect(() => {
    if (!picker) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPicker(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [picker])

  const hasFilter =
    filters.cat !== '全部' || filters.group !== '全部' || filters.status !== 'all' || !!filters.q
  const statusName =
    STATUS_OPTIONS.find((s) => s.value === filters.status)?.label ?? '当前范围'
  const resultLabel = filters.q ? `“${filters.q}” 的结果` : statusName

  const mastered = new Set(state.mastered)
  const saved = new Set(state.saved)

  return (
    <section className="page library-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">知识点库</p>
          <h1 className="page-title">100 个考点，按编号翻</h1>
          <p className="page-desc">
            支持搜索、按科目/分组筛选，标记已掌握和收藏。彩色文字是原书重点，灰字是补充说明。
          </p>
        </div>
        <div className="library-search">
          <Icon name="search" size={17} />
          <input
            type="search"
            placeholder="搜标题或正文关键词…"
            value={filters.q}
            autoComplete="off"
            aria-label="搜索知识点"
            onChange={(e) => onFiltersChange({ q: e.target.value.trim() })}
          />
          {filters.q && (
            <button type="button" className="clear-q" aria-label="清空搜索" onClick={() => onFiltersChange({ q: '' })}>
              ×
            </button>
          )}
        </div>
      </header>

      <div className="filterbar">
        <div className="chips">
          {[{ name: '全部', count: POLITICS_TOTAL }, ...POLITICS_CATEGORIES].map((cat) => (
            <button
              key={cat.name}
              type="button"
              className={`chip${filters.cat === cat.name ? ' active' : ''}`}
              onClick={() => onFiltersChange({ cat: cat.name, group: '全部' })}
            >
              {cat.name}
              <span className="n">{cat.count}</span>
            </button>
          ))}
        </div>
        <div className="filter-spacer" />
        {filters.cat !== '全部' && (
          <FilterPicker
            label="按分组筛选"
            title={`${filters.cat} · 分组`}
            value={filters.group}
            options={[
              {
                value: '全部',
                label: '全部分组',
                hint: `${groupOptions.reduce((sum, group) => sum + group.count, 0)} 个`,
              },
              ...groupOptions.map((group) => ({
                value: group.name,
                label: group.name,
                hint: `${group.count} 个`,
              })),
            ]}
            open={picker === 'group'}
            onToggle={() => setPicker((prev) => (prev === 'group' ? null : 'group'))}
            onClose={() => setPicker(null)}
            onChange={(group) => onFiltersChange({ group })}
          />
        )}
        <FilterPicker
          label="按掌握状态筛选"
          title="掌握状态"
          value={filters.status}
          options={STATUS_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
          open={picker === 'status'}
          onToggle={() => setPicker((prev) => (prev === 'status' ? null : 'status'))}
          onClose={() => setPicker(null)}
          onChange={(status) => onFiltersChange({ status: status as PoliticsFilters['status'] })}
        />
      </div>

      <div className="library-meta">
        <span>
          {resultLabel} · <b>{list.length}</b> 个考点
        </span>
        {hasFilter ? (
          <button
            type="button"
            className="link-btn"
            onClick={() => onFiltersChange({ cat: '全部', group: '全部', status: 'all', q: '' })}
          >
            清空筛选
          </button>
        ) : (
          <span>按编号排序</span>
        )}
      </div>

      <div className="kp-grid">
        {list.length ? (
          list.map((item: PoliticsItem) => {
            const isMastered = mastered.has(item.no)
            const isSaved = saved.has(item.no)
            return (
              <article
                key={item.no}
                className={`kp-card cat-${catCls(item.category)}${isMastered ? ' is-mastered' : ''}`}
              >
                <div className="kp-card-top">
                  <span className="kp-no">{padNo(item.no)}</span>
                  <span className="kp-tag">{catLabel(item)}</span>
                  <button
                    type="button"
                    className={`save-btn${isSaved ? ' active' : ''}`}
                    aria-label={isSaved ? '取消收藏' : '收藏'}
                    onClick={() => onToggleSave(item.no)}
                  >
                    <Icon name="star" size={15} />
                  </button>
                </div>
                <h3 className="kp-title">{item.title}</h3>
                <div className="kp-preview" dangerouslySetInnerHTML={{ __html: previewHtml(item) }} />
                <div className="kp-card-bottom">
                  <button
                    type="button"
                    className={`mastery-chip${isMastered ? ' on' : ''}`}
                    onClick={() => onToggleMastered(item.no)}
                  >
                    <Icon name="check" size={12} /> {isMastered ? '已掌握' : '标记掌握'}
                  </button>
                  <button type="button" className="kp-open" onClick={() => onOpenItem(item.no)}>
                    查看全文 <Icon name="arrowRight" size={12} />
                  </button>
                </div>
                {isMastered && <span className="mastered-seal">已掌握</span>}
              </article>
            )
          })
        ) : (
          <div className="empty-state kp-empty">
            <b>没有找到相关考点</b>
            换个关键词，或者清空筛选条件试试。
            <small>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => onFiltersChange({ cat: '全部', group: '全部', status: 'all', q: '' })}
              >
                清空筛选
              </button>
            </small>
          </div>
        )}
      </div>
    </section>
  )
}
