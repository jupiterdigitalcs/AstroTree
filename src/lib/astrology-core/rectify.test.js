import { describe, it, expect } from 'vitest'
import {
  SIGN_NAMES,
  signOfLon,
  signNameOfLon,
  minuteToHHMM,
  windowFromTimeKnowledge,
  binSizeFor,
  buildBins,
  buildSegments,
  refineSignBoundary,
  detectMoonBoundary,
  applyAnswer,
  leakageTrust,
  blendTrustFor,
  BLEND_FLOOR,
  binYearHit,
  applyYearCheck,
  binProgMoonHit,
  applyPeriodCheck,
  applyPeriodChoice,
  pickPeriodTriple,
  PERIOD_CHOICE_FACTORS,
  pickDiscriminatingYears,
  YEAR_CHECK_FACTORS,
  PERIOD_CHECK_FACTORS,
  PROG_MOON_ORB,
  scoreLifeEvents,
  normalizeWeights,
  extractWindow,
  signShares,
  confidenceTier,
  RISING_FIT_FACTORS,
  MOON_FACTORS,
  MAX_EVENT_FACTOR,
} from './rectify.js'
import { calcMoon } from './natal.js'

// Synthetic bin builder: ascLon sweeps linearly, moon fixed unless given
function makeBins({ count, binMinutes = 10, ascStart = 0, ascStep = 3, moonLon = 100, weights = null }) {
  return Array.from({ length: count }, (_, i) => ({
    startMinute: i * binMinutes,
    ascLon:  (ascStart + i * ascStep) % 360,
    mcLon:   (ascStart + 250 + i * ascStep) % 360,
    moonLon: typeof moonLon === 'function' ? moonLon(i) : moonLon,
    weight:  weights ? weights[i] : 1,
  }))
}

describe('signOfLon / signNameOfLon / minuteToHHMM', () => {
  it('maps longitudes to sign indices', () => {
    expect(signOfLon(0)).toBe(0)
    expect(signOfLon(29.99)).toBe(0)
    expect(signOfLon(30)).toBe(1)
    expect(signOfLon(359.9)).toBe(11)
    expect(signOfLon(-10)).toBe(11)
    expect(signNameOfLon(45)).toBe('Taurus')
  })

  it('formats minutes past midnight', () => {
    expect(minuteToHHMM(0)).toBe('00:00')
    expect(minuteToHHMM(605)).toBe('10:05')
    expect(minuteToHHMM(1439)).toBe('23:59')
  })
})

describe('windowFromTimeKnowledge', () => {
  it('builds an exact window with uncertainty, clamped to the day', () => {
    expect(windowFromTimeKnowledge({ kind: 'exact', time: '10:30', uncertaintyMinutes: 60 }))
      .toEqual({ startMinute: 570, endMinute: 690 })
    expect(windowFromTimeKnowledge({ kind: 'exact', time: '00:20', uncertaintyMinutes: 120 }))
      .toEqual({ startMinute: 0, endMinute: 140 })
  })

  it('pads part-of-day blocks by 30 minutes', () => {
    expect(windowFromTimeKnowledge({ kind: 'partOfDay', part: 'morning' }))
      .toEqual({ startMinute: 330, endMinute: 750 })
    expect(windowFromTimeKnowledge({ kind: 'partOfDay', part: 'night' }))
      .toEqual({ startMinute: 0, endMinute: 390 })
  })

  it('falls back to the full day for unknown or malformed input', () => {
    expect(windowFromTimeKnowledge({ kind: 'unknown' })).toEqual({ startMinute: 0, endMinute: 1440 })
    expect(windowFromTimeKnowledge(null)).toEqual({ startMinute: 0, endMinute: 1440 })
    expect(windowFromTimeKnowledge({ kind: 'exact', time: 'nope' })).toEqual({ startMinute: 0, endMinute: 1440 })
  })
})

describe('binSizeFor', () => {
  it('uses 5-minute bins for short windows, 10 for long', () => {
    expect(binSizeFor(0, 360)).toBe(5)
    expect(binSizeFor(0, 361)).toBe(10)
    expect(binSizeFor(0, 1440)).toBe(10)
  })
})

describe('buildSegments', () => {
  it('groups consecutive bins by rising sign with shares', () => {
    // 20 bins, asc advances 3°/bin from 20° → crosses 30° (Taurus) at bin 4
    const bins = makeBins({ count: 20, ascStart: 20, ascStep: 3 })
    const segments = buildSegments(bins, 10)
    expect(segments[0].sign).toBe('Aries')
    expect(segments[1].sign).toBe('Taurus')
    expect(segments[0].endMinute).toBe(segments[1].startMinute)
    const totalShare = segments.reduce((s, seg) => s + seg.share, 0)
    expect(totalShare).toBeCloseTo(1)
  })

  it('returns empty for no bins', () => {
    expect(buildSegments([], 10)).toEqual([])
  })
})

describe('refineSignBoundary', () => {
  it('finds the exact crossing minute of a monotone longitude', () => {
    // Longitude rises 0.069°/min from 25°; crosses 30° (Aries→Taurus) at minute 73
    const lonAt = minute => 25 + minute * 0.069
    expect(refineSignBoundary(0, 120, lonAt)).toBe(73)
  })
})

describe('detectMoonBoundary', () => {
  it('returns null when the moon stays in one sign', () => {
    const bins = makeBins({ count: 10, moonLon: 100 })
    expect(detectMoonBoundary(bins, () => 100)).toBeNull()
  })

  it('finds the boundary when the moon changes sign', () => {
    // Moon crosses 120° (Cancer→Leo) mid-window
    const moonLonAt = minute => 119 + minute / 60
    const bins = makeBins({ count: 13, binMinutes: 10, moonLon: i => 119 + (i * 10) / 60 })
    const boundary = detectMoonBoundary(bins, moonLonAt)
    expect(boundary.beforeSign).toBe('Cancer')
    expect(boundary.afterSign).toBe('Leo')
    expect(boundary.boundaryMinute).toBe(60)
  })
})

describe('applyAnswer', () => {
  it('reweights only the named rising sign', () => {
    const bins = makeBins({ count: 20, ascStart: 20, ascStep: 3 }) // Aries then Taurus
    const after = applyAnswer(bins, { kind: 'risingFit', sign: 'Taurus', response: 'yes' })
    expect(after[0].weight).toBe(1)                                // Aries untouched
    expect(after[10].weight).toBe(RISING_FIT_FACTORS.yes)          // Taurus boosted
    const denied = applyAnswer(bins, { kind: 'risingFit', sign: 'Aries', response: 'no' })
    expect(denied[0].weight).toBe(RISING_FIT_FACTORS.no)
  })

  it('splits the window on a moon answer', () => {
    const bins = makeBins({ count: 10 })
    const after = applyAnswer(bins, { kind: 'moon', boundaryMinute: 50, side: 'after' })
    expect(after[0].weight).toBe(MOON_FACTORS.other)
    expect(after[9].weight).toBe(MOON_FACTORS.matched)
  })

  it('leaves weights alone on skip and does not mutate input', () => {
    const bins = makeBins({ count: 5 })
    const after = applyAnswer(bins, { kind: 'risingFit', sign: 'Aries', response: 'skip' })
    expect(after.every(b => b.weight === 1)).toBe(true)
    applyAnswer(bins, { kind: 'risingFit', sign: 'Aries', response: 'yes' })
    expect(bins.every(b => b.weight === 1)).toBe(true)
  })
})

describe('leakageTrust and sun-sign discounting', () => {
  it('discounts same sign fully, same element partially, unrelated not at all', () => {
    expect(leakageTrust('Aries', 'Aries')).toBe(0.5)
    expect(leakageTrust('Aries', 'Leo')).toBe(0.75)      // both fire
    expect(leakageTrust('Aries', 'Cancer')).toBe(1)
    expect(leakageTrust('Aries', null)).toBe(1)
  })

  it('damps a "yes" on the sun sign and sharpens a "no"', () => {
    const bins = makeBins({ count: 20, ascStart: 20, ascStep: 3 }) // Aries then Taurus
    const plainYes = applyAnswer(bins, { kind: 'risingFit', sign: 'Aries', response: 'yes' })
    const leakyYes = applyAnswer(bins, { kind: 'risingFit', sign: 'Aries', response: 'yes' }, { sunSign: 'Aries' })
    expect(leakyYes[0].weight).toBeCloseTo(1.5)              // 1 + (2.0 − 1) × 0.5
    expect(leakyYes[0].weight).toBeLessThan(plainYes[0].weight)

    const plainNo = applyAnswer(bins, { kind: 'risingFit', sign: 'Aries', response: 'no' })
    const leakyNo = applyAnswer(bins, { kind: 'risingFit', sign: 'Aries', response: 'no' }, { sunSign: 'Aries' })
    expect(leakyNo[0].weight).toBeCloseTo(0.4 ** 1.5)        // rejection counts more
    expect(leakyNo[0].weight).toBeLessThan(plainNo[0].weight)
  })

  it('leaves unrelated signs untouched', () => {
    const bins = makeBins({ count: 20, ascStart: 20, ascStep: 3 })
    const answered = applyAnswer(bins, { kind: 'risingFit', sign: 'Aries', response: 'yes' }, { sunSign: 'Cancer' })
    expect(answered[0].weight).toBe(RISING_FIT_FACTORS.yes)
  })
})

describe('blend discount (planet near the ASC)', () => {
  it('maps separation to trust: exact conjunction hits the floor, 8°+ is full trust', () => {
    expect(blendTrustFor(0)).toBe(BLEND_FLOOR)
    expect(blendTrustFor(4)).toBeCloseTo(0.75)
    expect(blendTrustFor(8)).toBe(1)
    expect(blendTrustFor(20)).toBe(1)
  })

  it('softens fit answers only on blended bins', () => {
    const bins = makeBins({ count: 10, ascStart: 0, ascStep: 1 }) // all Aries
    bins[0].blendTrust = 0.5
    const after = applyAnswer(bins, { kind: 'risingFit', sign: 'Aries', response: 'yes' })
    expect(after[0].weight).toBeCloseTo(1.5)  // 1 + (2 − 1) × 0.5
    expect(after[5].weight).toBeCloseTo(2.0)  // clean horizon, full trust
    const denied = applyAnswer(bins, { kind: 'risingFit', sign: 'Aries', response: 'no' })
    expect(denied[0].weight).toBeCloseTo(0.4 ** 0.5) // rejection also softened
    expect(denied[5].weight).toBeCloseTo(0.4)
  })

  it('stacks with the sun-sign discount', () => {
    const bins = makeBins({ count: 2, ascStart: 0, ascStep: 1 })
    bins[0].blendTrust = 0.5
    const after = applyAnswer(bins, { kind: 'risingFit', sign: 'Aries', response: 'yes' }, { sunSign: 'Aries' })
    expect(after[0].weight).toBeCloseTo(1.25) // 1 + 1 × 0.5 × 0.5
    expect(after[1].weight).toBeCloseTo(1.5)  // sun discount only
  })
})

describe('scoreLifeEvents', () => {
  it('boosts bins whose ASC receives a tight transit', () => {
    // Bin 0 has ascLon 100; Saturn at 100 = exact conjunction
    const bins = makeBins({ count: 10, ascStart: 100, ascStep: 5 })
    const scored = scoreLifeEvents(bins, [{ planets: { Saturn: 100 } }])
    expect(scored[0].weight).toBeGreaterThan(scored[5].weight)
    expect(scored[0].weight).toBeCloseTo(1.9) // 1 + 0.9 × (1 − 0)
  })

  it('caps the per-event factor', () => {
    // Every outer planet exactly conjunct both angles would exceed the cap
    const bins = [{ startMinute: 0, ascLon: 100, mcLon: 100, moonLon: 0, weight: 1 }]
    const planets = { Jupiter: 100, Saturn: 100, Uranus: 100, Neptune: 100, Pluto: 100 }
    const scored = scoreLifeEvents(bins, [{ planets }])
    expect(scored[0].weight).toBeCloseTo(MAX_EVENT_FACTOR)
  })

  it('is a no-op with no events', () => {
    const bins = makeBins({ count: 3 })
    expect(scoreLifeEvents(bins, []).every(b => b.weight === 1)).toBe(true)
  })
})

describe('year checks (go deeper)', () => {
  const bin = (ascLon, mcLon) => ({ startMinute: 0, ascLon, mcLon, moonLon: 0, weight: 1 })

  it('detects hard aspects to either angle within the tight orb', () => {
    expect(binYearHit(bin(100, 10), [101])).toBe(true)    // conjunction to ASC
    expect(binYearHit(bin(100, 10), [190.5])).toBe(true)  // square to ASC
    expect(binYearHit(bin(100, 10), [279])).toBe(true)    // opposition to ASC (sep 179)
    expect(binYearHit(bin(100, 10), [11])).toBe(true)     // conjunction to MC
    expect(binYearHit(bin(100, 10), [140])).toBe(false)
  })

  it('boosts hit bins on yes and quiets them on no', () => {
    const bins = [bin(100, 10), bin(140, 50)] // Saturn at 100 hits only bin 0
    const yes = applyYearCheck(bins, { response: 'yes' }, [100])
    expect(yes[0].weight).toBeCloseTo(YEAR_CHECK_FACTORS.yes.hit)
    expect(yes[1].weight).toBeCloseTo(YEAR_CHECK_FACTORS.yes.miss)
    const no = applyYearCheck(bins, { response: 'no' }, [100])
    expect(no[0].weight).toBeCloseTo(YEAR_CHECK_FACTORS.no.hit)
    expect(no[1].weight).toBeCloseTo(YEAR_CHECK_FACTORS.no.miss)
    const skip = applyYearCheck(bins, { response: 'skip' }, [100])
    expect(skip.every(b => b.weight === 1)).toBe(true)
  })

  it('picks years that split the mass, spaced apart, skipping unanimous years', () => {
    const bins = [bin(100, 10), bin(140, 50)]
    // year → transit lon: 2000/2001/2004 hit only bin 0 (split);
    // 2010 hits neither; 2012 hits both (mass 1, useless)
    const lonsFor = year => ({
      2000: [100], 2001: [100], 2004: [100], 2010: [250], 2012: [100, 140],
    }[year] ?? [250])
    const years = pickDiscriminatingYears(bins, 2000, 2012, lonsFor)
    expect(years).toContain(2004)
    expect(years).not.toContain(2010)
    expect(years).not.toContain(2012)
    for (let i = 1; i < years.length; i++) expect(years[i] - years[i - 1]).toBeGreaterThanOrEqual(3)
  })
})

describe('progressed-Moon period checks', () => {
  const bin = (ascLon, mcLon) => ({ startMinute: 0, ascLon, mcLon, moonLon: 0, weight: 1 })

  it('hits any of the four angles within the progression orb', () => {
    expect(binProgMoonHit(bin(100, 10), 100 + PROG_MOON_ORB - 1)).toBe(true)  // ASC
    expect(binProgMoonHit(bin(100, 10), 280)).toBe(true)                      // DSC (ASC+180)
    expect(binProgMoonHit(bin(100, 10), 12)).toBe(true)                       // MC
    expect(binProgMoonHit(bin(100, 10), 190 + PROG_MOON_ORB - 1)).toBe(true)  // IC (MC+180)
    expect(binProgMoonHit(bin(100, 10), 145)).toBe(false)
    expect(binProgMoonHit(bin(100, 10), NaN)).toBe(false)
  })

  it('reweights bins by chapter-turn answers', () => {
    const bins = [bin(100, 10), bin(140, 50)] // prog Moon at 100 hits only bin 0
    const yes = applyPeriodCheck(bins, { response: 'yes' }, 100)
    expect(yes[0].weight).toBeCloseTo(PERIOD_CHECK_FACTORS.yes.hit)
    expect(yes[1].weight).toBeCloseTo(PERIOD_CHECK_FACTORS.yes.miss)
    const skip = applyPeriodCheck(bins, { response: 'skip' }, 100)
    expect(skip.every(b => b.weight === 1)).toBe(true)
  })

  it('plugs into pickDiscriminatingYears via the hitFn parameter', () => {
    const bins = [bin(100, 10), bin(140, 50)]
    // prog Moon "advances" 10°/year from 80: passes 100 (hits bin 0 only)
    // around 2002, then 140 (bin 1 only) around 2006
    const lonFor = year => 80 + (year - 2000) * 10
    const years = pickDiscriminatingYears(bins, 2000, 2010, lonFor, binProgMoonHit)
    expect(years.length).toBeGreaterThan(0)
    for (const y of years) {
      const hits = bins.map(b => binProgMoonHit(b, lonFor(y)))
      expect(hits[0]).not.toBe(hits[1]) // every picked year splits the bins
    }
  })
})

describe('forced-choice period cards', () => {
  const bin = (ascLon, mcLon) => ({ startMinute: 0, ascLon, mcLon, moonLon: 0, weight: 1 })
  // prog Moon per year: 2000 hits bin A (asc 100), 2010 hits bin B (asc 140)
  const lonFor = year => ({ 2000: 100, 2010: 140 }[year] ?? 250)
  const bins = [bin(100, 10), bin(140, 50), bin(250, 310)]

  it('boosts the chosen period, damps the passed-over one', () => {
    const out = applyPeriodChoice(bins, { offered: [2000, 2010], chosen: 2000, response: 'chose' }, lonFor)
    expect(out[0].weight).toBeCloseTo(PERIOD_CHOICE_FACTORS.chosen.hit * PERIOD_CHOICE_FACTORS.passed.miss)
    expect(out[1].weight).toBeCloseTo(PERIOD_CHOICE_FACTORS.chosen.miss * PERIOD_CHOICE_FACTORS.passed.hit)
    expect(out[0].weight).toBeGreaterThan(out[1].weight)
  })

  it('quiets all offered periods on "none" and no-ops on skip', () => {
    const none = applyPeriodChoice(bins, { offered: [2000, 2010], chosen: null, response: 'none' }, lonFor)
    expect(none[0].weight).toBeLessThan(1)
    expect(none[1].weight).toBeLessThan(1)
    const skip = applyPeriodChoice(bins, { offered: [2000, 2010], chosen: null, response: 'skip' }, lonFor)
    expect(skip.every(b => b.weight === 1)).toBe(true)
  })

  it('picks a low-overlap, spaced triple in the informative band', () => {
    // 2000/2001 both hit bin A (adjacent twins), 2010 hits B, 2020 hits C;
    // 300 hits nothing, so other years fall out of the informative band
    const lots = year => ({ 2000: 100, 2001: 100, 2010: 140, 2020: 250 }[year] ?? 300)
    const triple = pickPeriodTriple(bins, 1995, 2024, lots)
    expect(triple).toEqual([2001, 2010, 2020]) // one of the twins survives, not both
    for (let i = 1; i < triple.length; i++) expect(triple[i] - triple[i - 1]).toBeGreaterThanOrEqual(3)
  })

  it('respects excluded years from earlier cards', () => {
    const lots = year => ({ 2000: 100, 2010: 140, 2020: 250 }[year] ?? 300)
    const triple = pickPeriodTriple(bins, 1995, 2024, lots, [2010])
    expect(triple).not.toContain(2010)
    expect(triple).not.toContain(2011)
  })
})

describe('extractWindow', () => {
  it('returns the whole window for a uniform distribution', () => {
    const bins = makeBins({ count: 10 })
    const win = extractWindow(bins, 10, 0.7)
    // Uniform: needs 7 of 10 bins
    expect(win.endMinute - win.startMinute).toBe(70)
  })

  it('collapses onto a spike', () => {
    const weights = [0.01, 0.01, 0.01, 10, 0.01, 0.01, 0.01, 0.01, 0.01, 0.01]
    const bins = makeBins({ count: 10, weights })
    const win = extractWindow(bins, 10, 0.7)
    expect(win.startMinute).toBe(30)
    expect(win.endMinute).toBe(40)
  })

  it('spans both peaks of a bimodal distribution', () => {
    const weights = [5, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 5]
    const bins = makeBins({ count: 10, weights })
    const win = extractWindow(bins, 10, 0.7)
    expect(win.startMinute).toBe(0)
    expect(win.endMinute).toBe(100)
  })
})

describe('signShares', () => {
  it('sums mass per sign, sorted descending', () => {
    const bins = makeBins({ count: 20, ascStart: 20, ascStep: 3, weights: Array(20).fill(1) })
    const boosted = applyAnswer(bins, { kind: 'risingFit', sign: 'Taurus', response: 'yes' })
    const shares = signShares(boosted)
    expect(shares[0].sign).toBe('Taurus')
    expect(shares.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1)
  })
})

describe('confidenceTier', () => {
  it('grades strong, moderate, light', () => {
    expect(confidenceTier({ topSignShare: 0.85, windowMinutes: 45, originalMinutes: 1440 })).toBe('strong')
    expect(confidenceTier({ topSignShare: 0.65, windowMinutes: 300, originalMinutes: 1440 })).toBe('moderate')
    expect(confidenceTier({ topSignShare: 0.5, windowMinutes: 1440, originalMinutes: 1440 })).toBe('light')
  })
})

describe('buildBins with real Celestine (1990-05-15, New York)', () => {
  const params = {
    birthdate: '1990-05-15',
    lat: 40.71,
    lon: -74.01,
    startMinute: 0,
    endMinute: 1440,
    offsetAt: () => -4, // EDT
  }

  it('sweeps the full day into 144 ten-minute bins', () => {
    const { binMinutes, bins } = buildBins(params)
    expect(binMinutes).toBe(10)
    expect(bins).toHaveLength(144)
  })

  it('advances the ascendant a full 360° across the day, hitting all 12 signs', () => {
    const { bins, binMinutes } = buildBins(params)
    let advance = 0
    for (let i = 1; i < bins.length; i++) {
      advance += ((bins[i].ascLon - bins[i - 1].ascLon) % 360 + 360) % 360
    }
    // ~361° per sidereal day; sampling bin centers covers slightly less
    expect(advance).toBeGreaterThan(345)
    expect(advance).toBeLessThan(375)
    const segments = buildSegments(bins, binMinutes)
    const signsSeen = new Set(segments.map(s => s.sign))
    expect(signsSeen.size).toBe(12)
    expect(SIGN_NAMES.every(s => signsSeen.has(s))).toBe(true)
  })

  it('moon longitude agrees with the existing calcMoon path', () => {
    const { bins } = buildBins(params)
    const noonBin = bins.find(b => b.startMinute === 720)
    expect(signNameOfLon(noonBin.moonLon)).toBe(calcMoon('1990-05-15', '12:05', -4).moonSign)
  })

  it('computes per-bin blend trust, with some bins blended near sunrise', () => {
    const { bins } = buildBins(params)
    expect(bins.every(b => b.blendTrust >= BLEND_FLOOR && b.blendTrust <= 1)).toBe(true)
    // The Sun alone crosses the ASC once a day, so some bins must be blended
    expect(bins.some(b => b.blendTrust < 1)).toBe(true)
    expect(bins.some(b => b.blendTrust === 1)).toBe(true)
  })

  it('moon moves roughly its daily motion across the day', () => {
    const { bins } = buildBins(params)
    const motion = ((bins[143].moonLon - bins[0].moonLon) % 360 + 360) % 360
    expect(motion).toBeGreaterThan(10)
    expect(motion).toBeLessThan(16)
  })
})
