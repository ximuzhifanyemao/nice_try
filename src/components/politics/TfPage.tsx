import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { TF_GROUPS, TF_META, TF_TOTAL, findTfGroup } from '../../lib/politicsTf'
import { summarizeSolution, type SolutionProgress } from '../../lib/solutionProgress'
import QuestionCard from './QuestionCard'

/**
 * 判断题：把原书里的「一句话表述」集中成组，点选项立即判对错。
 *
 * 每 20 题一组，和解题手册的专题卡片保持同一套交互；
 * 作答记录仍写进政治的同一份进度（题号从 1001 起），错题会同步到错题本。
 */
export default function TfPage({
  progress,
  onAnswer,
  onClear,
}: {
  progress: SolutionProgress
  onAnswer: (no: number, picked: string[], answer: string) => void
  onClear: (no: number) => void
}) {
  const [groupId, setGroupId] = useState<string | null>(null)
  const pageRef = useRef<HTMLElement>(null)
  const group = groupId ? findTfGroup(groupId) : undefined

  const scrollTop = useCallback(() => {
    let el: HTMLElement | null = pageRef.current?.parentElement ?? null
    while (el) {
      const style = window.getComputedStyle(el)
      if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight) {
        el.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }
      el = el.parentElement
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  useEffect(() => {
    scrollTop()
  }, [groupId, scrollTop])

  const allNos = useMemo(() => TF_GROUPS.flatMap((item) => item.questions.map((question) => question.no)), [])
  const summary = useMemo(() => summarizeSolution(progress, allNos), [progress, allNos])

  if (group) {
    const index = TF_GROUPS.findIndex((item) => item.id === group.id)
    const prev = index > 0 ? TF_GROUPS[index - 1] : undefined
    const next = index >= 0 && index < TF_GROUPS.length - 1 ? TF_GROUPS[index + 1] : undefined
    const groupSummary = summarizeSolution(
      progress,
      group.questions.map((question) => question.no),
    )
    return (
      <section ref={pageRef} className="page solution-page">
        <div className="solution-detail-top">
          <button type="button" className="solution-back" onClick={() => setGroupId(null)}>
            <Icon name="arrowLeft" size={14} />
            <span>全部题目</span>
          </button>
          <span className="solution-detail-count">
            共 {group.questions.length} 题
            {groupSummary.done > 0 &&
              ` · 已做 ${groupSummary.done} 题 · 正确 ${groupSummary.correct} 题 · 正确率 ${groupSummary.rate}%`}
          </span>
        </div>

        <header className="solution-detail-head">
          <p className="eyebrow">判断题 · 第 {group.id} 组</p>
          <h1 className="page-title">判断 {group.title}</h1>
          <p className="page-desc">
            点「正确 / 错误」直接判分；拿不准的先跳过，做完再展开答案与解析。
          </p>
        </header>

        <div className="solution-question-head">
          <div>
            <h2>本组题目</h2>
            <p>题干按原书顺序排列，答错的题会自动收进错题本。</p>
          </div>
          <span>{group.questions.length} 题</span>
        </div>

        <div className="solution-question-list">
          {group.questions.map((question) => (
            <QuestionCard
              key={question.no}
              question={question}
              saved={progress[String(question.no)]}
              onAnswer={onAnswer}
              onClear={onClear}
            />
          ))}
        </div>

        <nav className="tf-group-nav" aria-label="切换判断题组">
          <button
            type="button"
            className="solution-back"
            disabled={!prev}
            onClick={() => prev && setGroupId(prev.id)}
          >
            <Icon name="arrowLeft" size={14} />
            <span>上一组</span>
          </button>
          <span>
            第 {index + 1} / {TF_GROUPS.length} 组
          </span>
          <button
            type="button"
            className="solution-back"
            disabled={!next}
            onClick={() => next && setGroupId(next.id)}
          >
            <span>下一组</span>
            <Icon name="arrowRight" size={14} />
          </button>
        </nav>
      </section>
    )
  }

  return (
    <section ref={pageRef} className="page solution-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">判断题</p>
          <h1 className="page-title">一句话，判断对错</h1>
          <p className="page-desc">
            整理自《2027 这就是一页纸 · 考研政治解题方法手册》V1.6：每道题取自原书的一句表述，
            点「正确 / 错误」立即判分，答错的题会记进错题本。
          </p>
        </div>
        <div className="solution-stats">
          <b>{TF_TOTAL}</b>
          <span>道判断 · {TF_GROUPS.length} 组</span>
        </div>
      </header>

      <div className="solution-progress">
        <div className="solution-progress-text">
          <span>
            已做 <b>{summary.done}</b> / {TF_TOTAL} 题
          </span>
          <span>
            {summary.done > 0
              ? `答对 ${summary.correct} 题 · 正确率 ${summary.rate}%`
              : `每组 ${TF_META.groupSize} 题，选一组开始`}
          </span>
        </div>
        <div className="solution-progress-track" aria-hidden="true">
          <span style={{ width: `${TF_TOTAL > 0 ? (summary.done / TF_TOTAL) * 100 : 0}%` }} />
        </div>
      </div>

      <div className="solution-chapters">
        {TF_GROUPS.map((item) => {
          const groupSummary = summarizeSolution(
            progress,
            item.questions.map((question) => question.no),
          )
          return (
            <button
              key={item.id}
              type="button"
              className="solution-chapter-card"
              onClick={() => setGroupId(item.id)}
            >
              <span className="solution-chapter-no">{item.id}</span>
              <span className="solution-chapter-main">
                <b>判断 {item.title}</b>
                <small>点选项直接判对错</small>
              </span>
              <span className={`solution-chapter-count${groupSummary.done > 0 ? ' is-done' : ''}`}>
                {groupSummary.done > 0 ? (
                  <>
                    <b>{groupSummary.rate}%</b>
                    <small>
                      正确率 · {groupSummary.done}/{item.questions.length} 题
                    </small>
                  </>
                ) : (
                  <small>{item.questions.length} 题</small>
                )}
              </span>
              <Icon name="chevronRight" size={15} />
            </button>
          )
        })}
      </div>

      <p className="solution-footnote">
        题目与答案整理自《2027 这就是一页纸 · 考研政治解题方法手册》V1.6。
        判断题只标原书的正误结论，解析以原书为准；做错的题建议回到知识库对应考点再读一遍。
      </p>
    </section>
  )
}
