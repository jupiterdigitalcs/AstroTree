// Old enough that a living person is very unlikely. Kept high on purpose:
// wrongly marking a living 90-year-old is worse than missing a relative.
const ASSUMED_DECEASED_AGE = 100

function isAssumedDeceased(birthdate, today) {
  const [y, m, d] = (birthdate ?? '').split('-').map(Number)
  if (!y || !m || !d) return false
  const hadBirthday = today.getMonth() + 1 > m || (today.getMonth() + 1 === m && today.getDate() >= d)
  return today.getFullYear() - y - (hadBirthday ? 0 : 1) >= ASSUMED_DECEASED_AGE
}

/**
 * An explicit choice (true or false) always wins. Until someone makes one,
 * it is worked out from age, so older charts get it without being re-saved.
 */
export function isDeceased(data, today = new Date()) {
  if (typeof data?.deceased === 'boolean') return data.deceased
  return isAssumedDeceased(data?.birthdate, today)
}

/**
 * Members who belong in a live-sky reading (The Current + the iOS widget):
 * dated and living. Deceased members stay in every birth-chart feature.
 */
export function getCurrentMembers(nodes) {
  return (nodes ?? [])
    .filter(n => n.data?.birthdate && !isDeceased(n.data))
    .map(n => ({
      id:            n.id,
      name:          n.data.name ?? 'Unknown',
      birthdate:     n.data.birthdate,
      birthTime:     n.data.birthTime ?? null,
      birthTimezone: n.data.birthTimezone ?? null,
    }))
}

/** True when at least one dated member is left out because they are deceased */
export function hasDeceasedMembers(nodes) {
  return (nodes ?? []).some(n => n.data?.birthdate && isDeceased(n.data))
}
