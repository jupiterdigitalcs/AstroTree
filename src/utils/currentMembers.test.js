import { describe, it, expect } from 'vitest'
import { getCurrentMembers, hasDeceasedMembers } from './currentMembers.js'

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
