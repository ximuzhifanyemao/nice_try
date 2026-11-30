import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { padNo } from '../../lib/politics'
import { METHOD_BY_ID, methodLinkText } from '../../lib/politicsMethods'
import { SOLUTION_TYPE_LABEL, type SolutionQuestion } from '../../lib/politicsSolutions'
import { TF_NO_BASE } from '../../lib/politicsTf'
import { isSolutionCorrect, type SolutionAnswer } from '../../lib/solutionProgress'
import MethodDialog from './MethodDialog'

/**
 * 单道习题卡片：选题 → 立即判对错 → 展开答案与解析。
 * 专题页与错题本共用同一张卡片，保证两处作答体验一致。
 */
export default function QuestionCard({
  question,
  saved,
  onAnswer,
  onClear,
  highlighted = false,
  fresh = false,
  wrongCount = 0,
}: {
  question: SolutionQuestion
  saved?: SolutionAnswer
  onAnswer: (no: number, picked: string[], answer: string) => void
  onClear: (no: number) => void
  /** 从「上次做到」定位进来时的短暂高亮 */
  highlighted?: boolean
  /** 错题本里默认从空白开始：不回显上一次选过的选项 */
  fresh?: boolean
  /** 该题累计答错次数 */
  wrongCount?: number
}) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string[]>(() => (fresh ? [] : (saved?.picked ?? [])))
  const [submitted, setSubmitted] = useState(() => (fresh ? false : Boolean(saved)))
  /** 解析里打开的方法论详情 */
  const [methodOpen, setMethodOpen] = useState(false)
  /** 错题本卡片在首次作答前不跟随保存记录，避免一进来就把上次的选项亮出来 */
  const followSaved = useRef(!fresh)
  const answerLetters = useMemo(() => new Set(question.answer.split('')), [question.answer])

  /* 外部进度变化（另一个窗口作答 / 重做 / 错题本重做）时同步本卡片 */
  useEffect(() => {
    if (!followSaved.current) return
    setPicked(saved?.picked ?? [])
    setSubmitted(Boolean(saved))
  }, [saved])

  const correct = isSolutionCorrect(picked, question.answer)

  const submit = (nextPicked: string[]) => {
    if (!nextPicked.length) return
    followSaved.current = true
    setPicked(nextPicked)
    setSubmitted(true)
    setOpen(true)
    onAnswer(question.no, nextPicked, question.answer)
  }

  const choose = (label: string) => {
    if (submitted) return
    if (question.type !== 'multi') {
      submit([label])
      return
    }
    setPicked((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label].sort(),
    )
  }

  const displayNo =
    question.type === 'tf' ? `判断 ${padNo(question.no - TF_NO_BASE)}` : `习题 ${padNo(question.no)}`
  /** 判断题把答案连同「正确 / 错误」一起显示，避免只看到 A / B */
  const answerText =
    question.type === 'tf'
      ? `${question.answer}（${question.options.find((option) => option.label === question.answer)?.text ?? ''}）`
      : question.answer
  /** 判断题对应的原书方法论条目 */
  const method = question.methodId ? METHOD_BY_ID.get(question.methodId) : undefined

  const reset = () => {
    followSaved.current = !fresh
    setPicked([])
    setSubmitted(false)
    setOpen(false)
    onClear(question.no)
  }

  return (
    <article
      className={`solution-question${open ? ' is-open' : ''}${submitted ? ' is-submitted' : ''}${
        highlighted ? ' is-focus' : ''
      }`}
    >
      <header className="solution-question-top">
        <span className="solution-question-no">{displayNo}</span>
        <span className={`solution-question-type ${question.type}`}>
          {SOLUTION_TYPE_LABEL[question.type]}
        </span>
        <span className="solution-question-source">{question.source}</span>
        {wrongCount > 0 && (
          <span className="solution-question-wrong-times" title={`累计答错 ${wrongCount} 次`}>
            错 {wrongCount} 次
          </span>
        )}
        <button
          type="button"
          className="solution-question-toggle"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? '收起答案' : '答案 / 解析'}
          <Icon name="chevronDown" size={13} />
        </button>
      </header>

      {question.ctx && <p className="solution-question-ctx">题目：{question.ctx}</p>}
      {question.type === 'tf' && (
        <p className="solution-question-lead">判断下列说法是否正确：</p>
      )}
      <p className="solution-question-stem">{question.stem}</p>

      <ul className="solution-question-options">
        {question.options.map((option) => {
          const right = (open || submitted) && answerLetters.has(option.label)
          const wrong = submitted && picked.includes(option.label) && !answerLetters.has(option.label)
          const active = !submitted && picked.includes(option.label)
          return (
            <li key={option.label}>
              <button
                type="button"
                className={`solution-option${right ? ' is-answer' : ''}${wrong ? ' is-wrong' : ''}${
                  active ? ' is-pick' : ''
                }`}
                aria-pressed={picked.includes(option.label)}
                disabled={submitted}
                onClick={() => choose(option.label)}
              >
                <span className="solution-option-label">{option.label}</span>
                <span className="solution-option-text">{option.text}</span>
              </button>
            </li>
          )
        })}
      </ul>

      <div className="solution-question-actions">
        {submitted ? (
          <>
            <span className={`solution-result${correct ? ' is-right' : ' is-wrong'}`}>
              {correct
                ? `回答正确 · 答案 ${answerText}`
                : `回答错误 · 你的答案 ${picked.join('') || '—'}，正确答案 ${answerText}`}
            </span>
            <button type="button" className="solution-retry" onClick={reset}>
              重做
            </button>
          </>
        ) : (
          <>
            {question.type === 'multi' && (
              <button
                type="button"
                className="solution-submit"
                disabled={picked.length === 0}
                onClick={() => submit(picked)}
              >
                提交答案
              </button>
            )}
            <span className="solution-question-hint">
              {question.type === 'multi' ? '可多选，选好后提交' : '点选项直接判对错'}
            </span>
          </>
        )}
      </div>

      {open && (
        <div className="solution-answer">
          <div className="solution-answer-line">
            <span>答案</span>
            <b>{answerText}</b>
          </div>
          {question.explanation && <p className="solution-explanation">{question.explanation}</p>}
          {method && (
            <button
              type="button"
              className="solution-method-link"
              onClick={() => setMethodOpen(true)}
            >
              {methodLinkText(method, question.tombKw)}
              <Icon name="chevronRight" size={12} />
            </button>
          )}
        </div>
      )}

      {methodOpen && method && (
        <MethodDialog
          method={method}
          matchedKw={question.tombKw}
          onClose={() => setMethodOpen(false)}
        />
      )}
    </article>
  )
}
