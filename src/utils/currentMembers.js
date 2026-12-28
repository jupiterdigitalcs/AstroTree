/**
 * Members who belong in a live-sky reading (The Current + the iOS widget):
 * dated and living. Deceased members stay in every birth-chart feature.
 */
export function getCurrentMembers(nodes) {
  return (nodes ?? [])
    .filter(n => n.data?.birthdate && !n.data.deceased)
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
  return (nodes ?? []).some(n => n.data?.birthdate && n.data.deceased)
}
