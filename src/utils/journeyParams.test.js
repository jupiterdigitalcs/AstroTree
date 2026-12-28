import { describe, it, expect } from 'vitest'
import { buildJourneyUrl, parseJourneyParams } from './journeyParams.js'

describe('journey params', () => {
  it('round-trips the birthplace timezone', () => {
    const person = { birthdate: '1990-06-15', birthTime: '14:05', tz: 'Europe/London' }
    const url = buildJourneyUrl(person)
    expect(parseJourneyParams(url.split('?')[1])).toEqual(person)
  })

  it('omits tz when the birthplace has none', () => {
    const url = buildJourneyUrl({ birthdate: '1990-06-15', birthTime: '14:05', tz: null })
    expect(url).not.toContain('tz=')
    expect(parseJourneyParams(url.split('?')[1]).tz).toBeNull()
  })

  it('rejects malformed values', () => {
    expect(parseJourneyParams('?birthdate=June&birthTime=2pm&tz=Not/AZone'))
      .toEqual({ birthdate: null, birthTime: null, tz: null })
  })
})
