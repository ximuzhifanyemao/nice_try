import { useMemo, useState } from 'react'
import { Icon } from '../Icon'
import { SOLUTION_CHAPTERS, SOLUTION_QUESTION_MAP, type SolutionQuestion } from '../../lib/politicsSolutions'
import { TF_BY_NO } from '../../lib/politicsTf'
import type { SolutionProgress, SolutionWrongCounts } from '../../lib/solutionProgress'
import QuestionCard from './QuestionCard'

/** 收集当前题库里答错的题号（选择题 + 判断题），按题号排列 */
function collectWrongNos(progress: SolutionProgress): number[] {
  const nos: number[] = []
  for (const [key, answer] of Object.entries(progress)) {
    if (answer.correct) continue
    const no = Number(key)
    if (SOLUTION_QUESTION_MAP.has(no) || TF_BY_NO.has(no)) nos.push(no)
  }
  return nos.sort((a, b) => a - b)
}

interface WrongGroup {
  key: string
  tag: string
  title: string
  questions: SolutionQuestion[]
}

/**
 * 错题本：把答错的习题集中到一处，直接就地重做。
 *
 * 进入时对错题取一份快照，答对后卡片留在原位显示「回答正确」，
 * 避免列表当场抽走一行；真正的错题数（页头）会实时减少，
 * 离开后再次进入时答对的题已移出错题本。
 *
 * 专题分组默认收起，进来先看到「每个专题错了多少、累计错了几次」；
 * 展开后每道题都从空白开始重做，不回显上一次选过的答案。
 */
export default function WrongPage({
  progress,
  wrongCounts,
  onAnswer,
  onClear,
}: {
  progress: SolutionProgress
  wrongCounts: SolutionWrongCounts
  onAnswer: (no: number, picked: string[], answer: string) => void
  onClear: (no: number) => void
}) {
  const [nos] = useState<number[]>(() => collectWrongNos(progress))
  /** 已展开的专题，默认一个都不展开 */
  const [expanded, setExpanded] = useState<string[]>([])

  const groups = useMemo(() => {
    const result: WrongGroup[] = SOLUTION_CHAPTERS.map((chapter) => ({
      key: chapter.id,
      tag: `专题 ${chapter.id}`,
      title: chapter.title,
      questions: nos.flatMap((no) => {
        const ref = SOLUTION_QUESTION_MAP.get(no)
        return ref && ref.chapter.id === chapter.id ? [ref.question] : []
      }),
    })).filter((group) => group.questions.length > 0)

    const tfQuestions = nos.flatMap((no) => {
      const question = TF_BY_NO.get(no)
      return question ? [question] : []
    })
    if (tfQuestions.length > 0) {
      result.push({ key: 'tf', tag: '专项', title: '判断题', questions: tfQuestions })
    }
    return result
  }, [nos])

  const remaining = useMemo(
    () => nos.filter((no) => !progress[String(no)]?.correct).length,
    [nos, progress],
  )

  const toggle = (id: string) => {
    setExpanded((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  return (
    <section className="page solution-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">错题本</p>
          <h1 className="page-title">错的题，单独再过一遍</h1>
          <p className="page-desc">
            答错的题会自动收进来，选择题按专题归档、判断题单独一组。展开某一组就能重做：
            默认不显示上次选的答案，每道题都记着累计答错次数；再答对一次，就会从这一组里移出。
          </p>
        </div>
        <div className="solution-stats">
          <b>{remaining}</b>
          <span>道错题</span>
        </div>
      </header>

      {groups.length === 0 ? (
        <div className="empty-state">
          <b>还没有错题</b>
          去「解题」或「判断」里做几道题，答错的会自动收到这里。
        </div>
      ) : (
        <>
          {remaining === 0 && (
            <p className="solution-wrong-done">
              <Icon name="check" size={14} />
              本次错题都已答对，离开错题本后这些题会被清掉。
            </p>
          )}
          {groups.map(({ key, tag, title, questions }) => {
            const open = expanded.includes(key)
            /* 当前仍在错题里的题至少算 1 次，兜住老数据没有次数记录的情况 */
            const times = questions.reduce(
              (sum, question) => sum + Math.max(wrongCounts[String(question.no)] ?? 0, 1),
              0,
            )
            return (
              <section
                key={key}
                className={`solution-wrong-group${open ? ' is-open' : ''}`}
              >
                <button
                  type="button"
                  className="solution-wrong-head"
                  aria-expanded={open}
                  onClick={() => toggle(key)}
                >
                  <span className="solution-wrong-chapter">{tag}</span>
                  <b>{title}</b>
                  <span className="solution-wrong-count">
                    {questions.length} 道 · 共错 {times} 次
                  </span>
                  <Icon name="chevronDown" size={15} />
                </button>
                {open && (
                  <div className="solution-question-list solution-wrong-body">
                    {questions.map((question) => (
                      <QuestionCard
                        key={question.no}
                        question={question}
                        saved={progress[String(question.no)]}
                        wrongCount={Math.max(wrongCounts[String(question.no)] ?? 0, 1)}
                        fresh
                        onAnswer={onAnswer}
                        onClear={onClear}
                      />
                    ))}
                  </div>
                )}
              </section>
            )
          })}
        </>
      )}
    </section>
  )
}
