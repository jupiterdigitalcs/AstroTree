const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^\d{2}:\d{2}$/

function isTimezone(tz) {
  if (!tz) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** Build the /journey link The Hour's result uses. tz is the birthplace's IANA zone. */
export function buildJourneyUrl({ birthdate, birthTime, tz }) {
  const params = new URLSearchParams({ birthdate, birthTime })
  if (tz) params.set('tz', tz)
  return `/journey?${params}`
}

/** Read and validate those params. Anything missing or malformed comes back null. */
export function parseJourneyParams(search) {
  const params    = new URLSearchParams(search)
  const birthdate = params.get('birthdate')
  const birthTime = params.get('birthTime')
  const tz        = params.get('tz')
  return {
    birthdate: birthdate && DATE_RE.test(birthdate) ? birthdate : null,
    birthTime: birthTime && TIME_RE.test(birthTime) ? birthTime : null,
    tz:        isTimezone(tz) ? tz : null,
  }
}
