import assert from 'node:assert/strict'
import test from 'node:test'
import { buildOccurrences, reminderTimeZone } from './useReminderSystem.js'
import { getPastReminderTimes, getZonedParts } from '../utils/reminderTime.js'

test('reads reminder time in Asia/Kolkata regardless of the machine time zone', () => {
  assert.deepEqual(getZonedParts(new Date('2026-12-04T15:53:00.000Z')), {
    year: 2026,
    month: 12,
    day: 4,
    date: '2026-12-04',
    time: '21:23',
  })
})

test('does not treat the current reminder minute as already passed', () => {
  const now = new Date('2026-12-04T03:57:45.123Z')

  assert.deepEqual(
    getPastReminderTimes(['09:27', '09:28'], '2026-12-04', now),
    [],
  )
  assert.deepEqual(
    getPastReminderTimes(['09:26', '09:27'], '2026-12-04', now),
    ['09:26'],
  )
})

test('builds current, recently due, and future reminders using Asia/Kolkata wall-clock time', () => {
  const now = new Date('2026-12-03T17:19:07.250Z')
  const createdAt = '2026-12-03T17:19:07.000Z'
  const previousDay = '2026-12-02T03:30:00.000Z'
  const medicine = {
    startDate: '2026-12-03T00:00:00.000Z',
    endDate: null,
    reminders: [
      { id: 'current', time: '22:49', enabled: true, createdAt },
      { id: 'one-minute', time: '22:50', enabled: true, createdAt },
      { id: 'five-minutes', time: '22:54', enabled: true, createdAt },
      { id: 'past-new', time: '22:48', enabled: true, createdAt },
      { id: 'past-old', time: '22:45', enabled: true, createdAt },
      { id: 'past-existing', time: '22:48', enabled: true, createdAt: previousDay },
    ],
  }

  const todayOccurrences = buildOccurrences([medicine], now)
    .filter((occurrence) => occurrence.localDate === '2026-12-03')
  const byReminder = new Map(todayOccurrences.map((occurrence) => [occurrence.reminderId, occurrence]))

  assert.equal(reminderTimeZone, 'Asia/Kolkata')
  assert.equal(byReminder.size, 5)
  assert.equal(byReminder.get('current').scheduledAt, '2026-12-03T17:19:00.000Z')
  assert.equal(
    Date.parse(byReminder.get('one-minute').scheduledAt) - now.getTime(),
    52_750,
  )
  assert.equal(
    Date.parse(byReminder.get('five-minutes').scheduledAt) - now.getTime(),
    292_750,
  )
  assert.equal(byReminder.has('past-new'), true)
  assert.equal(byReminder.has('past-old'), false)
  assert.equal(byReminder.has('past-existing'), true)
})
