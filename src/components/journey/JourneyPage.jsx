'use client'

import { useEffect, useRef, useState } from 'react'
import JourneyEntry     from './JourneyEntry.jsx'
import TransitRiver     from './TransitRiver.jsx'
import { apiUrl } from '../../utils/apiBase.js'
import { parseJourneyParams } from '../../utils/journeyParams.js'

export default function JourneyPage() {
  const [phase,       setPhase]       = useState('entry') // 'entry' | 'loading' | 'river'
  const [events,      setEvents]      = useState([])
  const [hasBirthTime, setHasBirthTime] = useState(false)
  const [person,      setPerson]      = useState(null)
  const [error,       setError]       = useState(null)
  const autoStarted = useRef(false)

  // Arrivals from The Hour carry birthdate/birthTime params — start the
  // journey directly instead of landing them on a prefilled entry form
  useEffect(() => {
    if (autoStarted.current) return
    const { birthdate, birthTime, tz } = parseJourneyParams(window.location.search)
    if (!birthdate) return
    autoStarted.current = true
    handleSubmit({
      name:          null,
      birthdate,
      birthTime,
      birthTimezone: birthTime ? (tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone) : null,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function handleSubmit(personData) {
    setPerson(personData)
    setError(null)
    setPhase('loading')

    try {
      const res = await fetch(apiUrl('/api/journey'), {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          birthdate:     personData.birthdate,
          birthTime:     personData.birthTime     ?? null,
          birthTimezone: personData.birthTimezone ?? null,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Something went wrong')
      setEvents(data.events ?? [])
      setHasBirthTime(data.hasBirthTime ?? false)
      setPhase('river')
    } catch (err) {
      setError(err.message)
      setPhase('entry')
    }
  }

  function handleReset() {
    setPhase('entry')
    setEvents([])
    setPerson(null)
    setError(null)
  }

  return (
    <div className="journey-page">
      {phase === 'entry' && (
        <JourneyEntry onSubmit={handleSubmit} error={error} />
      )}

      {phase === 'loading' && (
        <div className="journey-loading">
          <div className="journey-loading-ring" />
          <p className="journey-loading-text">Reading your sky…</p>
          <p className="journey-loading-sub">This takes about 15 seconds</p>
        </div>
      )}

      {phase === 'river' && (
        <TransitRiver
          events={events}
          person={person}
          hasBirthTime={hasBirthTime}
          onReset={handleReset}
        />
      )}
    </div>
  )
}
