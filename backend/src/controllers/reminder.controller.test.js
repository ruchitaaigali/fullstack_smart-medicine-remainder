const test = require('node:test')
const assert = require('node:assert/strict')
const mongoose = require('mongoose')
const ReminderEvent = require('../models/ReminderEvent')
const {
  isValidLocalDate,
  removeOrphanedEvents,
  updateEventStatus,
  validateOccurrence,
  validateOccurrenceRequest,
} = require('./reminder.controller')

test('accepts valid calendar dates and rejects impossible dates', () => {
  assert.equal(isValidLocalDate('2026-12-03'), true)
  assert.equal(isValidLocalDate('2026-02-30'), false)
  assert.equal(isValidLocalDate('12-03-2026'), false)
})

test('matches scheduled instants to the submitted local date and saved time zone', () => {
  const occurrence = {
    localDate: '2026-12-03',
    scheduledAt: '2026-12-03T13:00:00.000Z',
  }
  assert.equal(validateOccurrence(occurrence, 'America/New_York', '08:00'), null)
  assert.match(validateOccurrence(occurrence, 'America/New_York', '09:00'), /does not match/)
  assert.match(
    validateOccurrence({ ...occurrence, localDate: '2026-12-04' }, 'America/New_York', '08:00'),
    /does not match/,
  )
})

test('validates Asia/Kolkata schedules without treating local time as UTC', () => {
  const occurrence = {
    localDate: '2026-12-03',
    scheduledAt: '2026-12-03T02:30:00.000Z',
  }
  assert.equal(validateOccurrence(occurrence, 'Asia/Kolkata', '08:00'), null)
  assert.match(validateOccurrence(occurrence, 'Asia/Kolkata', '02:30'), /does not match/)
})

test('handles daylight-saving transitions using actual zoned instants', () => {
  const occurrence = {
    localDate: '2026-03-08',
    scheduledAt: '2026-03-08T07:30:00.000Z',
  }
  assert.equal(validateOccurrence(occurrence, 'America/New_York', '03:30'), null)
  assert.match(validateOccurrence(occurrence, 'America/New_York', '02:30'), /does not match/)
})

test('rejects duplicate or invalid reminder occurrence IDs', () => {
  const reminderId = new mongoose.Types.ObjectId().toString()
  const occurrence = {
    reminderId,
    localDate: '2026-12-03',
    scheduledAt: '2026-12-03T13:00:00.000Z',
  }

  assert.equal(validateOccurrenceRequest({ occurrences: [occurrence], timeZone: 'Asia/Kolkata' }), null)
  assert.match(
    validateOccurrenceRequest({ occurrences: [occurrence], timeZone: 'UTC' }),
    /must use Asia\/Kolkata/,
  )
  assert.match(
    validateOccurrenceRequest({ occurrences: [occurrence, occurrence], timeZone: 'Asia/Kolkata' }),
    /once per local date/,
  )
  assert.match(
    validateOccurrenceRequest({ occurrences: [{ ...occurrence, reminderId: 'invalid' }], timeZone: 'Asia/Kolkata' }),
    /invalid reminder ID/,
  )
  assert.match(
    validateOccurrenceRequest({ occurrences: [occurrence], timeZone: 'Not/A_Zone' }),
    /valid time zone/,
  )
})

test('removes legacy reminder events whose medicine reference no longer exists', async () => {
  const ownerId = new mongoose.Types.ObjectId()
  const orphanedId = new mongoose.Types.ObjectId()
  const activeId = new mongoose.Types.ObjectId()
  const activeMedicineId = new mongoose.Types.ObjectId()
  const originalDeleteMany = ReminderEvent.deleteMany
  let deletionFilter

  ReminderEvent.deleteMany = async (filter) => { deletionFilter = filter }

  let activeEvents
  try {
    activeEvents = await removeOrphanedEvents([
      { _id: activeId, medicine: { _id: activeMedicineId } },
      { _id: orphanedId, medicine: null },
    ], ownerId)
  } finally {
    ReminderEvent.deleteMany = originalDeleteMany
  }

  assert.deepEqual(activeEvents.map((event) => event._id), [activeId])
  assert.deepEqual(deletionFilter, { _id: { $in: [orphanedId] }, owner: ownerId })
})

test('snoozes a due reminder for the requested 10 minutes', async () => {
  const eventId = new mongoose.Types.ObjectId()
  const reminderId = new mongoose.Types.ObjectId()
  const medicineId = new mongoose.Types.ObjectId()
  const ownerId = new mongoose.Types.ObjectId()
  const originalFindOneAndUpdate = ReminderEvent.findOneAndUpdate
  let update

  ReminderEvent.findOneAndUpdate = (filter, changes) => {
    assert.deepEqual(filter, { _id: eventId.toString(), owner: ownerId, status: 'due' })
    update = changes
    return {
      populate: async () => ({
        _id: eventId,
        reminder: reminderId,
        medicine: { _id: medicineId, name: 'Vitamin D', dosage: '1 tablet', type: 'tablet' },
        localDate: '2026-12-04',
        timeZone: 'Asia/Kolkata',
        scheduledAt: new Date('2026-12-04T03:57:00.000Z'),
        nextDueAt: changes.$set.nextDueAt,
        status: 'snoozed',
        resolution: null,
        snoozeCount: 1,
        resolvedAt: null,
      }),
    }
  }

  const response = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
  const before = Date.now()

  try {
    await updateEventStatus({
      params: { id: eventId.toString() },
      body: { action: 'snooze', snoozeMinutes: 10 },
      user: { _id: ownerId },
    }, response)
  } finally {
    ReminderEvent.findOneAndUpdate = originalFindOneAndUpdate
  }

  assert.equal(update.$set.status, 'snoozed')
  assert.ok(update.$set.nextDueAt.getTime() - before >= 10 * 60 * 1000)
  assert.ok(update.$set.nextDueAt.getTime() - before < 10 * 60 * 1000 + 100)
  assert.equal(response.statusCode, 200)
  assert.equal(response.body.event.status, 'snoozed')
})
