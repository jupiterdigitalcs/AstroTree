'use client'

import { useEffect, useRef, useState } from 'react'
import { apiUrl } from '../../utils/apiBase.js'

const MAX_DEEPER_QUESTIONS = 5

/**
 * Adaptive second round: each answer reshapes the probability distribution,
 * so the next question is fetched fresh from the server instead of using a
 * fixed list. Ends after MAX_DEEPER_QUESTIONS or when the server runs dry.
 */
export default function HourDeeper({ person, prep, baseAnswers, events, onComplete, onReset }) {
  const [extra,    setExtra]    = useState([])
  const [question, setQuestion] = useState(null)
  const [loading,  setLoading]  = useState(true)
  const doneRef = useRef(false)

  async function fetchNext(currentExtra) {
    setLoading(true)
    try {
      const res = await fetch(apiUrl('/api/hour'), {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          step:      'deeper',
          birthdate: person.birthdate,
          binsMeta:  prep.binsMeta,
          ascLon:    prep.ascLon,
          mcLon:     prep.mcLon,
          moonLon:   prep.moonLon,
          blend:     prep.blend,
          answers:   [...baseAnswers, ...currentExtra],
          events,
          limit:     1,
        }),
      })
      const data = await res.json()
      const next = res.ok ? data.questions?.[0] : null
      if (!next) {
        finish(currentExtra)
        return
      }
      setQuestion(next)
      setLoading(false)
    } catch {
      finish(currentExtra)
    }
  }

  function finish(currentExtra) {
    if (doneRef.current) return
    doneRef.current = true
    onComplete({ answers: currentExtra })
  }

  useEffect(() => {
    fetchNext([])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function answer(response) {
    let entry
    if (question.kind === 'risingFit') {
      entry = { kind: 'risingFit', sign: question.sign, response }
    } else if (question.kind === 'periodChoice') {
      entry = response === 'none' || response === 'skip'
        ? { kind: 'periodChoice', offered: question.years, chosen: null, response }
        : { kind: 'periodChoice', offered: question.years, chosen: Number(response), response: 'chose' }
    } else {
      entry = { kind: question.kind, year: question.year, response }
    }
    const nextExtra = [...extra, entry]
    setExtra(nextExtra)
    if (nextExtra.length >= MAX_DEEPER_QUESTIONS) finish(nextExtra)
    else fetchNext(nextExtra)
  }

  return (
    <div className="hour-questions-wrap">
      <div className="hour-questions">

        <div className="hour-progress" aria-label={`Question ${extra.length + 1} of up to ${MAX_DEEPER_QUESTIONS}`}>
          {Array.from({ length: MAX_DEEPER_QUESTIONS }, (_, i) => (
            <span key={i} className={`hour-progress-dot ${i <= extra.length ? 'is-done' : ''}`} />
          ))}
        </div>

        {extra.length === 0 && (
          <p className="hour-single-sign-note">
            Your answers so far leave a few possibilities open, so here is one more
            short round, this time about the years of your life.
          </p>
        )}

        {loading && (
          <div className="hour-loading">
            <div className="hour-loading-ring" />
            <p className="hour-loading-text">Reading your years…</p>
          </div>
        )}

        {!loading && question && (
          <div key={question.id} className="hour-question-body">
            <h2 className="hour-question-prompt">{question.prompt}</h2>

            {question.kind === 'risingFit' && (
              <blockquote className="hour-question-copy">{question.copy}</blockquote>
            )}

            <div className="hour-question-options">
              {question.options.map(o => (
                <button
                  key={o.value}
                  type="button"
                  className={o.value === 'skip' ? 'hour-option-btn hour-option-btn--skip' : 'hour-option-btn'}
                  onClick={() => answer(o.value)}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <button type="button" className="hour-questions-reset" onClick={onReset}>
          Start over
        </button>
      </div>
    </div>
  )
}
