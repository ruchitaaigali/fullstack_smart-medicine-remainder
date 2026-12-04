const test = require('node:test')
const assert = require('node:assert/strict')
const mongoose = require('mongoose')
const Medicine = require('../models/Medicine')
const Reminder = require('../models/Reminder')
const ReminderEvent = require('../models/ReminderEvent')
const { deleteMedicine, validateMedicine } = require('./medicine.controller')

const validMedicine = {
  name: 'Vitamin D',
  dosage: '1 tablet',
  type: 'tablet',
  times: ['08:00', '20:00'],
  startDate: '2026-12-03',
  endDate: '2026-12-31',
  foodRelation: 'after_food',
  instructions: '',
}

test('accepts a medicine with distinct valid reminder times', () => {
  assert.equal(validateMedicine(validMedicine), null)
})

test('rejects duplicate or malformed reminder times', () => {
  assert.match(validateMedicine({ ...validMedicine, times: ['08:00', '08:00'] }), /unique/)
  assert.match(validateMedicine({ ...validMedicine, times: ['8am'] }), /24-hour/)
})

test('rejects an end date earlier than the start date', () => {
  assert.match(
    validateMedicine({ ...validMedicine, startDate: '2026-12-10', endDate: '2026-12-09' }),
    /before the start date/,
  )
})

test('rejects invalid calendar dates', () => {
  assert.match(validateMedicine({ ...validMedicine, startDate: '2026-02-30' }), /valid start date/)
})

test('deleting a medicine removes every reminder event and schedule for its owner', async () => {
  const medicineId = new mongoose.Types.ObjectId()
  const ownerId = new mongoose.Types.ObjectId()
  const originalFindOneAndDelete = Medicine.findOneAndDelete
  const originalEventDeleteMany = ReminderEvent.deleteMany
  const originalReminderDeleteMany = Reminder.deleteMany
  let eventFilter
  let reminderFilter

  Medicine.findOneAndDelete = async (filter) => {
    assert.deepEqual(filter, { _id: medicineId.toString(), owner: ownerId })
    return { _id: medicineId }
  }
  ReminderEvent.deleteMany = async (filter) => { eventFilter = filter }
  Reminder.deleteMany = async (filter) => { reminderFilter = filter }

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

  try {
    await deleteMedicine({
      params: { id: medicineId.toString() },
      user: { _id: ownerId },
    }, response)
  } finally {
    Medicine.findOneAndDelete = originalFindOneAndDelete
    ReminderEvent.deleteMany = originalEventDeleteMany
    Reminder.deleteMany = originalReminderDeleteMany
  }

  assert.deepEqual(eventFilter, { medicine: medicineId, owner: ownerId })
  assert.deepEqual(reminderFilter, { medicine: medicineId, owner: ownerId })
  assert.equal(response.statusCode, 200)
  assert.equal(response.body.message, 'Medicine, reminders, and reminder history were deleted.')
})
