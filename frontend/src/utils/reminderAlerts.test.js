import assert from 'node:assert/strict'
import test from 'node:test'
import { getReminderAlertKey, getUnseenReminderAlertKeys } from './reminderAlerts.js'

function createStorage() {
  const values = new Map()
  return {
    getItem(key) {
      return values.get(key) || null
    },
    setItem(key, value) {
      values.set(key, value)
    },
  }
}

test('shows a due reminder only once across sign-ins, but again after snoozing', () => {
  const storage = createStorage()
  const seenKeys = new Set()
  const dueEvent = { id: 'event-1', snoozeCount: 0, status: 'due' }

  const firstLogin = getUnseenReminderAlertKeys([dueEvent], 'user-1', storage, seenKeys)
  const nextLogin = getUnseenReminderAlertKeys([dueEvent], 'user-1', storage, new Set())
  const snoozedReminder = getUnseenReminderAlertKeys(
    [{ ...dueEvent, snoozeCount: 1 }],
    'user-1',
    storage,
    seenKeys,
  )

  assert.deepEqual(firstLogin.keys, [getReminderAlertKey('user-1', dueEvent)])
  assert.deepEqual(nextLogin.keys, [])
  assert.deepEqual(snoozedReminder.keys, [getReminderAlertKey('user-1', { ...dueEvent, snoozeCount: 1 })])
})

test('does not show or mark reminders that are not due', () => {
  const storage = createStorage()
  const result = getUnseenReminderAlertKeys(
    [{ id: 'event-1', snoozeCount: 0, status: 'upcoming' }],
    'user-1',
    storage,
    new Set(),
  )

  assert.deepEqual(result, { keys: [], error: '' })
  assert.equal(storage.getItem(getReminderAlertKey('user-1', { id: 'event-1', snoozeCount: 0 })), null)
})
