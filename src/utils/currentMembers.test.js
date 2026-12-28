import { describe, it, expect } from 'vitest'
import { getCurrentMembers, hasDeceasedMembers, isDeceased } from './currentMembers.js'

const node = (id, data) => ({ id, data: { name: id, birthdate: '1950-01-01', ...data } })

describe('getCurrentMembers', () => {
  it('leaves out deceased and undated members', () => {
    const nodes = [node('living'), node('gran', { deceased: true }), node('undated', { birthdate: '' })]
    expect(getCurrentMembers(nodes).map(m => m.id)).toEqual(['living'])
  })

  it('keeps members saved before the setting existed, or switched back off', () => {
    const nodes = [node('old'), node('off', { deceased: false })]
    expect(getCurrentMembers(nodes)).toHaveLength(2)
    expect(hasDeceasedMembers(nodes)).toBe(false)
  })

  it('handles no nodes', () => {
    expect(getCurrentMembers(undefined)).toEqual([])
    expect(hasDeceasedMembers(undefined)).toBe(false)
  })
})

describe('hasDeceasedMembers', () => {
  it('is true when someone dated is deceased', () => {
    expect(hasDeceasedMembers([node('a'), node('b', { deceased: true })])).toBe(true)
  })
})

describe('isDeceased', () => {
  const today = new Date(2026, 11, 28)

  it('assumes deceased from the 100th birthday on', () => {
    expect(isDeceased({ birthdate: '1926-12-28' }, today)).toBe(true)
    expect(isDeceased({ birthdate: '1926-12-29' }, today)).toBe(false)
    expect(isDeceased({ birthdate: '1850-03-01' }, today)).toBe(true)
  })

  it('lets an explicit choice win over age', () => {
    expect(isDeceased({ birthdate: '1920-01-01', deceased: false }, today)).toBe(false)
    expect(isDeceased({ birthdate: '1990-01-01', deceased: true }, today)).toBe(true)
  })

  it('does not guess without a birthdate', () => {
    expect(isDeceased({ birthdate: '' }, today)).toBe(false)
    expect(isDeceased(undefined, today)).toBe(false)
  })
})
