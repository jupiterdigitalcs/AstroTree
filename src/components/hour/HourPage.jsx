'use client'

import { useState }    from 'react'
import HourEntry       from './HourEntry.jsx'
import HourQuestions   from './HourQuestions.jsx'
import HourDeeper      from './HourDeeper.jsx'
import HourResult      from './HourResult.jsx'
import { apiUrl }      from '../../utils/apiBase.js'
import { logEvent }    from '../../utils/cloudStorage.js'

export default function HourPage() {
  const [phase,      setPhase]      = useState('entry') // 'entry' | 'preparing' | 'questions' | 'scoring' | 'result'
  const [person,     setPerson]     = useState(null)    // { birthdate, place, timeKnowledge }
  const [prep,       setPrep]       = useState(null)    // prepare payload (bins, segments, questions)
  const [submission, setSubmission] = useState(null)    // { answers, events } last scored
  const [result,     setResult]     = useState(null)
  const [extended,   setExtended]   = useState(false)   // second round already run
  const [error,      setError]      = useState(null)

  // When the first score is uncertain, continue the quiz automatically with
  // life-calendar questions instead of stopping at a wide window
  const WIDE_WINDOW_MINUTES = 150

  async function handleEntry(personData) {
    setPerson(personData)
    setError(null)
    setPhase('preparing')
    logEvent('hour_start')

    try {
      const res = await fetch(apiUrl('/api/hour'), {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ step: 'prepare', ...personData }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.message ?? data.error ?? 'Something went wrong')
      setPrep(data)
      setPhase('questions')
    } catch (err) {
      setError(err.message)
      setPhase('entry')
    }
  }

  function echoPayload() {
    return {
      birthdate: person.birthdate,
      binsMeta:  prep.binsMeta,
      ascLon:    prep.ascLon,
      mcLon:     prep.mcLon,
      moonLon:   prep.moonLon,
      blend:     prep.blend,
    }
  }

  async function handleAnswers({ answers, events }, { allowExtend = true } = {}) {
    setSubmission({ answers, events })
    setPhase('scoring')
    try {
      const res = await fetch(apiUrl('/api/hour'), {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ step: 'score', ...echoPayload(), answers, events }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Something went wrong')

      const windowMinutes = data.window.endMinute - data.window.startMinute
      if (allowExtend && !extended && data.tier !== 'strong' && windowMinutes > WIDE_WINDOW_MINUTES) {
        setExtended(true)
        logEvent('hour_deeper')
        setPhase('deeper')
        return
      }

      setResult(data)
      setPhase('result')
      logEvent('hour_result')
    } catch (err) {
      setError(err.message)
      setPhase('questions')
    }
  }

  function handleRescore(answers) {
    logEvent('hour_revise')
    return handleAnswers({ answers, events: submission?.events ?? [] }, { allowExtend: false })
  }

  // Merge by topic so a revised or repeated round replaces the old answer
  // for the same sign/year instead of stacking a duplicate
  function mergeAnswers(prev, extra) {
    const keyOf = a =>
      a.kind === 'risingFit'    ? `rising:${a.sign}` :
      a.kind === 'yearCheck'    ? `year:${a.year}` :
      a.kind === 'periodCheck'  ? `period:${a.year}` :
      a.kind === 'periodChoice' ? `choice:${(a.offered ?? []).join('-')}` :
      a.kind
    const merged = new Map(prev.map(a => [keyOf(a), a]))
    for (const a of extra) merged.set(keyOf(a), a)
    return [...merged.values()]
  }

  function handleDeeperComplete({ answers: extra }) {
    return handleAnswers({
      answers: mergeAnswers(submission?.answers ?? [], extra),
      events:  submission?.events ?? [],
    })
  }

  function handleReset() {
    setPhase('entry')
    setPerson(null)
    setPrep(null)
    setSubmission(null)
    setResult(null)
    setExtended(false)
    setError(null)
  }

  return (
    <div className="hour-page">
      {phase === 'entry' && (
        <HourEntry onSubmit={handleEntry} error={error} />
      )}

      {(phase === 'preparing' || phase === 'scoring') && (
        <div className="hour-loading">
          <div className="hour-loading-ring" />
          <p className="hour-loading-text">
            {phase === 'preparing' ? 'Sweeping the sky across your window…' : 'Weighing your answers…'}
          </p>
        </div>
      )}

      {phase === 'questions' && (
        <HourQuestions prep={prep} error={error} onComplete={handleAnswers} onReset={handleReset} />
      )}

      {phase === 'deeper' && (
        <HourDeeper
          person={person}
          prep={prep}
          baseAnswers={submission?.answers ?? []}
          events={submission?.events ?? []}
          onComplete={handleDeeperComplete}
          onReset={handleReset}
        />
      )}

      {phase === 'result' && (
        <HourResult
          result={result}
          person={person}
          prep={prep}
          submission={submission}
          onRescore={handleRescore}
          onReset={handleReset}
        />
      )}
    </div>
  )
}
