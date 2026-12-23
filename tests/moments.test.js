import { afterEach, describe, expect, it } from 'vitest'
import { endOf, lastSecondOf, startOf } from '../src/moments.js'

const zone = process.env.TZ
const inZone = (name) => {
  process.env.TZ = name
}

afterEach(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

describe('a day, as the moments the engine compares', () => {
  it("is the reader's day, from midnight to midnight where they are", () => {
    inZone('America/Toronto')
    expect(startOf('2027-06-30', 'since')).toBe('2027-06-30T04:00:00.000Z')
    expect(endOf('2027-06-30', 'until')).toBe('2027-07-01T04:00:00.000Z')
    inZone('Asia/Tokyo')
    expect(startOf('2027-06-30', 'since')).toBe('2027-06-29T15:00:00.000Z')
    expect(endOf('2027-06-30', 'until')).toBe('2027-06-30T15:00:00.000Z')
  })

  it('has a last second that still falls on it, where they are', () => {
    inZone('America/Toronto')
    const last = lastSecondOf('2027-12-31', 'until')
    expect(last).toBe('2028-01-01T04:59:59.000Z')
    expect(new Date(last).toLocaleDateString('en-CA')).toBe('2027-12-31')
  })

  it('is as long as the clocks make it on the day they change', () => {
    inZone('America/Toronto')
    // The clocks go forward on March 14, 2027: 23 hours.
    expect(Date.parse(endOf('2027-03-14', 'until')) - Date.parse(startOf('2027-03-14', 'since'))).toBe(23 * 3600 * 1000)
  })

  it('is the day a Date falls on, whatever its hour, so one made on each render reads the same', () => {
    inZone('America/Toronto')
    expect(startOf(new Date(2027, 5, 30, 20, 45), 'since')).toBe('2027-06-30T04:00:00.000Z')
    expect(startOf(new Date(2027, 5, 30, 0, 1), 'since')).toBe('2027-06-30T04:00:00.000Z')
  })

  it('is an exact moment when that is what was given', () => {
    inZone('America/Toronto')
    for (const of of [startOf, endOf, lastSecondOf]) {
      expect(of('2027-06-30T12:00:00Z', 'since')).toBe('2027-06-30T12:00:00Z')
      expect(of('2027-06-30T12:00:00.5+02:00', 'since')).toBe('2027-06-30T12:00:00.5+02:00')
    }
    // One that says no zone, as a date and time field gives it, is the reader's.
    expect(startOf('2027-06-30T12:00', 'since')).toBe('2027-06-30T16:00:00.000Z')
  })

  it('is none for a field nobody filled', () => {
    for (const none of [undefined, null, '']) expect(startOf(none, 'since')).toBeUndefined()
  })

  it('is refused where it is no day, saying what it was given as', () => {
    for (const wrong of ['2027-02-30', '2027-13-01', 'June', '30/06/2027', 1814313600000, new Date(NaN), {}]) {
      expect(() => startOf(wrong, "giveGift's until")).toThrow(expect.objectContaining({ kind: 'invalid', title: 'No Such Day', detail: expect.stringContaining("giveGift's until") }))
    }
  })
})
