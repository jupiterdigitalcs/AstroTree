import { NextResponse } from 'next/server'
import { chartAt, chartAtLocation, ianaToOffset } from '@/lib/astrology-core'
import {
  windowFromTimeKnowledge,
  buildBins,
  buildSegments,
  refineSignBoundary,
  detectMoonBoundary,
  applyAnswer,
  applyYearCheck,
  applyPeriodCheck,
  applyPeriodChoice,
  pickPeriodTriple,
  pickDiscriminatingYears,
  scoreLifeEvents,
  extractWindow,
  signShares,
  confidenceTier,
  minuteToHHMM,
} from '@/lib/astrology-core/rectify'
import {
  buildQuestions,
  buildYearQuestion,
  buildPeriodChoiceQuestion,
  RISING_FIRST_IMPRESSIONS,
  RISING_FIT_OPTIONS,
  RISING_PROMPT,
} from '@/utils/hourQuestions'

// ── Rate limiting (same pattern as /api/journey) ─────────────────────────────
// Prepare sweeps ~150-300 Celestine charts per request.

// One adaptive flow = prepare + score + up to 5 deeper + rescore (~8 calls).
// Deeper/score requests are far cheaper than prepare's ~300-chart sweep.
const RATE_LIMIT  = 30
const RATE_WINDOW = 60_000
const _rateMap    = new Map()

function isRateLimited(ip) {
  const now   = Date.now()
  const entry = _rateMap.get(ip)
  if (!entry || now - entry.start > RATE_WINDOW) {
    _rateMap.set(ip, { start: now, count: 1 })
    return false
  }
  entry.count++
  return entry.count > RATE_LIMIT
}

// ── Limits / guards ──────────────────────────────────────────────────────────

const MAX_BINS    = 300
const MAX_EVENTS  = 3
const MAX_ANSWERS = 24 // abuse bound only — repeated deeper rounds legitimately accumulate answers
const POLAR_LAT   = 66 // ascendant math loses its footing near the poles

// Transiting bodies for life-event scoring (chart.planets indices)
const EVENT_PLANETS = [
  ['Jupiter', 5], ['Saturn', 6], ['Uranus', 7], ['Neptune', 8], ['Pluto', 9],
]

// ── Year sampling for "go deeper" year checks ────────────────────────────────
// Saturn sweeps ~12°/year, so one snapshot would miss most of a year's
// angle contacts. Four samples per year keep coverage honest and cheap.

const YEAR_SAMPLE_DATES = ['02-15', '05-15', '08-15', '11-15']
const SLOW_PLANET_INDICES = [6, 7, 8, 9] // Saturn, Uranus, Neptune, Pluto
const _yearLonsCache = new Map()

function yearSampleLons(year) {
  if (_yearLonsCache.has(year)) return _yearLonsCache.get(year)
  const lons = []
  for (const md of YEAR_SAMPLE_DATES) {
    const sky = chartAt(`${year}-${md}`, 12, 0, 0)
    for (const i of SLOW_PLANET_INDICES) {
      const lon = sky.planets[i]?.longitude
      if (Number.isFinite(lon)) lons.push(lon)
    }
  }
  _yearLonsCache.set(year, lons)
  return lons
}

const MAX_YEAR_CHECKS   = 10
const MAX_EXTRA_RISING  = 2
const MIN_YEAR_AGE      = 8

// ── Progressed Moon (day-for-a-year) ─────────────────────────────────────────
// The Moon's longitude N days after birth stands for age N. One chart call
// per year of life, cached per birthdate.

const _progMoonCache = new Map()

function progMoonLonAt(birthdate, year) {
  const key = `${birthdate}:${year}`
  if (_progMoonCache.has(key)) return _progMoonCache.get(key)
  const [y, m, d] = birthdate.split('-').map(Number)
  const age = year - y
  const dateStr = new Date(Date.UTC(y, m - 1, d + age)).toISOString().slice(0, 10)
  const lon = chartAt(dateStr, 12, 0, 0).planets[1]?.longitude ?? NaN
  _progMoonCache.set(key, lon)
  return lon
}

const round2 = n => Math.round(n * 100) / 100

function badRequest(message) {
  return NextResponse.json({ error: message }, { status: 400 })
}

function isValidBirthdate(birthdate) {
  if (!birthdate || !/^\d{4}-\d{2}-\d{2}$/.test(birthdate)) return false
  const year = Number(birthdate.slice(0, 4))
  return year >= 1900 && year <= new Date().getFullYear()
}

/**
 * UTC offset for a local minute of the birth day. Constant on normal days;
 * recomputed per minute on DST transition days so bins on either side of
 * the clock change get the right sky.
 */
function makeOffsetAt(iana, birthdate) {
  const base = ianaToOffset(iana, birthdate)
  if (!iana) return () => base

  const offsetAtInstant = (utcMs) => {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: iana, timeZoneName: 'shortOffset',
      }).formatToParts(new Date(utcMs))
      const label = parts.find(p => p.type === 'timeZoneName')?.value ?? ''
      if (label === 'GMT') return 0
      const match = label.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/)
      if (!match) return base
      return (match[1] === '+' ? 1 : -1) * (Number(match[2]) + Number(match[3] ?? 0) / 60)
    } catch {
      return base
    }
  }

  const [year, month, day] = birthdate.split('-').map(Number)
  // Anchor local midnight using the offset in force AT midnight (base is
  // sampled at noon, which is wrong side of a DST change for morning bins)
  const midnightOffset = offsetAtInstant(Date.UTC(year, month - 1, day) - base * 3_600_000)
  const dayStartUtc    = Date.UTC(year, month - 1, day) - midnightOffset * 3_600_000
  const endOffset      = offsetAtInstant(dayStartUtc + 24 * 3_600_000)
  if (midnightOffset === endOffset) return () => midnightOffset
  return minute => offsetAtInstant(dayStartUtc + minute * 60_000)
}

// ── Step: prepare ────────────────────────────────────────────────────────────

function handlePrepare(body) {
  const { birthdate, place, timeKnowledge } = body
  if (!isValidBirthdate(birthdate)) return badRequest('birthdate is required (YYYY-MM-DD, 1900 or later)')

  const lat = Number(place?.lat)
  const lon = Number(place?.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return badRequest('a birthplace is required')
  }
  if (Math.abs(lat) > POLAR_LAT) {
    return NextResponse.json({
      error: 'polar',
      message: 'Rising sign math tends to lose its footing this close to the poles, so The Hour sits this one out. Charts for polar births are a genuinely hard problem.',
    }, { status: 422 })
  }

  const { startMinute, endMinute } = windowFromTimeKnowledge(timeKnowledge)
  const offsetAt = makeOffsetAt(typeof place?.tz === 'string' ? place.tz : null, birthdate)

  const { binMinutes, bins } = buildBins({ birthdate, lat, lon, startMinute, endMinute, offsetAt })
  const segments = buildSegments(bins, binMinutes)

  // Pin each sign boundary to the minute
  const ascLonAt = minute => chartAtLocation(
    birthdate, Math.floor(minute / 60), Math.round(minute % 60), offsetAt(minute), lat, lon,
  ).angles.ascendant.longitude
  for (let i = 1; i < segments.length; i++) {
    const boundary = refineSignBoundary(
      segments[i - 1].endMinute - binMinutes, segments[i].startMinute, ascLonAt,
    )
    segments[i - 1].endMinute = boundary
    segments[i].startMinute   = boundary
  }

  const moonLonAt = minute => chartAtLocation(
    birthdate, Math.floor(minute / 60), Math.round(minute % 60), offsetAt(minute), lat, lon,
  ).planets[1].longitude
  const moonBoundary = detectMoonBoundary(bins, moonLonAt)

  const { questions, singleSign } = buildQuestions({ segments, moonBoundary })
  const sunSign = chartAt(birthdate, 12, 0, 0).planets[0]?.signName ?? null

  return NextResponse.json({
    binsMeta: { startMinute, endMinute, binMinutes },
    sunSign,
    ascLon:  bins.map(b => round2(b.ascLon)),
    mcLon:   bins.map(b => round2(b.mcLon)),
    moonLon: bins.map(b => round2(b.moonLon)),
    blend:   bins.map(b => round2(b.blendTrust)),
    segments,
    moonBoundary,
    questions,
    singleSign,
  })
}

// ── Step: score ──────────────────────────────────────────────────────────────

function isLonArray(arr, length) {
  return Array.isArray(arr) && arr.length === length &&
    arr.every(n => Number.isFinite(n) && n >= 0 && n < 360)
}

/**
 * Validate the client-echoed prepare payload plus answers/events and
 * rebuild scored bins. Shared by score and deeper.
 * Returns { error } (a NextResponse) or { bins, binMinutes, startMinute,
 * endMinute, answers, eventsUsed }.
 */
function rebuildScoredBins(body) {
  const { birthdate, binsMeta, ascLon, mcLon, moonLon, blend = null, answers = [], events = [] } = body
  if (!isValidBirthdate(birthdate)) {
    return { error: badRequest('birthdate is required (YYYY-MM-DD, 1900 or later)') }
  }

  const { startMinute, endMinute, binMinutes } = binsMeta ?? {}
  if (![startMinute, endMinute, binMinutes].every(Number.isFinite) ||
      binMinutes <= 0 || endMinute <= startMinute) {
    return { error: badRequest('binsMeta is malformed') }
  }
  const binCount = Math.ceil((endMinute - startMinute) / binMinutes)
  if (binCount > MAX_BINS) return { error: badRequest('too many bins') }
  if (!isLonArray(ascLon, binCount) || !isLonArray(mcLon, binCount) || !isLonArray(moonLon, binCount)) {
    return { error: badRequest('longitude arrays are malformed') }
  }
  const blendOk = Array.isArray(blend) && blend.length === binCount &&
    blend.every(v => Number.isFinite(v) && v >= 0 && v <= 1)
  if (!Array.isArray(answers) || answers.length > MAX_ANSWERS) return { error: badRequest('answers are malformed') }
  if (!Array.isArray(events) || events.length > MAX_EVENTS) return { error: badRequest('events are malformed') }

  let bins = ascLon.map((asc, i) => ({
    startMinute: startMinute + i * binMinutes,
    ascLon: asc, mcLon: mcLon[i], moonLon: moonLon[i],
    blendTrust: blendOk ? blend[i] : 1,
    weight: 1,
  }))

  // Sun sign computed server-side so the leakage discount can't be spoofed
  const sunSign = chartAt(birthdate, 12, 0, 0).planets[0]?.signName ?? null
  const nowYear = new Date().getFullYear()
  let yearChecksUsed = 0
  for (const answer of answers) {
    if (answer?.kind === 'risingFit' || answer?.kind === 'moon') {
      bins = applyAnswer(bins, answer, { sunSign })
    } else if (answer?.kind === 'yearCheck' && yearChecksUsed < MAX_YEAR_CHECKS &&
               Number.isInteger(answer.year) && answer.year >= 1900 && answer.year <= nowYear) {
      bins = applyYearCheck(bins, answer, yearSampleLons(answer.year))
      yearChecksUsed++
    } else if (answer?.kind === 'periodCheck' && yearChecksUsed < MAX_YEAR_CHECKS &&
               Number.isInteger(answer.year) && answer.year >= 1900 && answer.year <= nowYear) {
      bins = applyPeriodCheck(bins, answer, progMoonLonAt(birthdate, answer.year))
      yearChecksUsed++
    } else if (answer?.kind === 'periodChoice' && yearChecksUsed < MAX_YEAR_CHECKS &&
               Array.isArray(answer.offered) && answer.offered.length <= 4 &&
               answer.offered.every(y => Number.isInteger(y) && y >= 1900 && y <= nowYear) &&
               (answer.chosen === null || answer.offered.includes(answer.chosen))) {
      bins = applyPeriodChoice(bins, answer, year => progMoonLonAt(birthdate, year))
      yearChecksUsed++
    }
  }

  const eventTransits = []
  for (const event of events) {
    if (!/^\d{4}-\d{2}$/.test(event?.date ?? '')) continue
    const year = Number(event.date.slice(0, 4))
    if (year < 1900 || year > nowYear) continue
    const sky = chartAt(`${event.date}-15`, 12, 0, 0)
    const planets = {}
    for (const [name, index] of EVENT_PLANETS) {
      const lon = sky.planets[index]?.longitude
      if (Number.isFinite(lon)) planets[name] = lon
    }
    eventTransits.push({ planets })
  }
  bins = scoreLifeEvents(bins, eventTransits)

  return { bins, binMinutes, startMinute, endMinute, answers, eventsUsed: eventTransits.length }
}

function handleScore(body) {
  const rebuilt = rebuildScoredBins(body)
  if (rebuilt.error) return rebuilt.error
  const { bins, binMinutes, startMinute, endMinute, eventsUsed } = rebuilt

  const window     = extractWindow(bins, binMinutes)
  const candidates = signShares(bins)
  const tier = confidenceTier({
    topSignShare:    candidates[0]?.share ?? 0,
    windowMinutes:   window.endMinute - window.startMinute,
    originalMinutes: endMinute - startMinute,
  })

  return NextResponse.json({
    window: {
      startMinute: window.startMinute,
      endMinute:   window.endMinute,
      startLabel:  minuteToHHMM(window.startMinute),
      endLabel:    minuteToHHMM(Math.min(window.endMinute, 1439)),
      mass:        round2(window.mass),
    },
    risingCandidates: candidates.slice(0, 3).map(c => ({ ...c, share: round2(c.share) })),
    tier,
    originalMinutes: endMinute - startMinute,
    eventsUsed,
  })
}

// ── Step: deeper ─────────────────────────────────────────────────────────────

/**
 * Build the next narrowing question(s) from the current weights. The client
 * asks adaptively (limit=1 per request): each answer reshapes the
 * distribution, so the best next question changes, like a human rectifier
 * working through a dossier. Progressed-Moon chapter periods lead; transit
 * year checks back them up; unasked rising cards only when time questions
 * run dry.
 */
function handleDeeper(body) {
  const rebuilt = rebuildScoredBins(body)
  if (rebuilt.error) return rebuilt.error
  const { bins, answers } = rebuilt
  const { birthdate } = body
  const limit = Math.min(Math.max(Number(body.limit) || 3, 1), 5)

  const askedSigns = new Set(
    answers.filter(a => a?.kind === 'risingFit').map(a => a.sign),
  )
  // share ≤ 0.95: a near-unanimous sign is already settled, nothing to ask
  const extraRising = signShares(bins)
    .filter(s => !askedSigns.has(s.sign) && s.share >= 0.08 && s.share <= 0.95 && RISING_FIRST_IMPRESSIONS[s.sign])
    .slice(0, MAX_EXTRA_RISING)
    .map(s => ({
      id:      `rising-${s.sign.toLowerCase()}`,
      kind:    'risingFit',
      sign:    s.sign,
      symbol:  s.symbol,
      prompt:  RISING_PROMPT,
      copy:    RISING_FIRST_IMPRESSIONS[s.sign],
      options: RISING_FIT_OPTIONS,
    }))

  const askedYears = answers.flatMap(a =>
    a?.kind === 'yearCheck' || a?.kind === 'periodCheck' ? [a.year] :
    a?.kind === 'periodChoice' ? a.offered ?? [] : [],
  )
  const farFromAsked = y => askedYears.every(a => Math.abs(a - y) >= 3)
  const choiceCardsAsked = answers.filter(a => a?.kind === 'periodChoice').length
  const birthYear = Number(birthdate.slice(0, 4))
  const nowYear   = new Date().getFullYear()

  // Forced-choice chapter cards lead: each candidate birth time predicts its
  // own calendar of chapter turns, and asking "which stands out most" stays
  // informative even when every period feels significant in hindsight.
  // Two cards maximum (simulation: a third accumulates comparison noise).
  // nowYear − 2 because a period spans year ± 1 and "think back to" a span
  // still in progress reads oddly.
  // After two choice cards the round is done: simulation shows further
  // questions add comparison noise, and the yes/no fallbacks saturate
  // (in hindsight every year feels significant).
  if (choiceCardsAsked >= 2) return NextResponse.json({ questions: [] })

  let questions = []
  {
    const triple = pickPeriodTriple(
      bins, birthYear + MIN_YEAR_AGE, nowYear - 2,
      year => progMoonLonAt(birthdate, year), askedYears,
    )
    if (triple.length >= 2) questions = [buildPeriodChoiceQuestion(triple)]
  }
  if (!questions.length && !choiceCardsAsked) {
    // Fallback: slow-planet transit years (young charts have few crossings)
    const years = pickDiscriminatingYears(
      bins, birthYear + MIN_YEAR_AGE, nowYear - 1, yearSampleLons,
      undefined, { maxYears: limit + askedYears.length },
    ).filter(farFromAsked).slice(0, limit)
    questions = years.map(buildYearQuestion)
  }
  if (!questions.length && !choiceCardsAsked) {
    // Last resort: character cards for strong unasked signs
    questions = extraRising.slice(0, limit)
  }

  return NextResponse.json({ questions })
}

// ── Route handler ────────────────────────────────────────────────────────────

/**
 * POST /api/hour
 *
 * step 'prepare': { birthdate, place: {lat, lon, tz, name}, timeKnowledge }
 *   → bins (angle/moon longitudes), rising segments, moon boundary, questions
 * step 'score':   { birthdate, binsMeta, ascLon, mcLon, moonLon, answers, events }
 *   → narrowed window, rising candidates, confidence tier
 *
 * Stateless: the client holds the prepare payload and echoes it back with
 * answers. Echoed arrays are validated and clamped, never trusted for size.
 */
export async function POST(request) {
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
    if (isRateLimited(ip)) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
    }

    const body = await request.json()
    if (body?.step === 'prepare') return handlePrepare(body)
    if (body?.step === 'score')   return handleScore(body)
    if (body?.step === 'deeper')  return handleDeeper(body)
    return badRequest('step must be prepare, score, or deeper')
  } catch (err) {
    console.error('[/api/hour] Error:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
