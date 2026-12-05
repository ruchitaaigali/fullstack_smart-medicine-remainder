const test = require('node:test')
const assert = require('node:assert/strict')
const mongoose = require('mongoose')
const Medicine = require('../models/Medicine')
const Reminder = require('../models/Reminder')
const ReminderEvent = require('../models/ReminderEvent')
const {
  addReminderTime,
  deleteMedicine,
  updateMedicine,
  validateMedicine,
} = require('./medicine.controller')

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

test('adding a reminder time preserves existing times and saves the new time', async () => {
  const medicineId = new mongoose.Types.ObjectId()
  const ownerId = new mongoose.Types.ObjectId()
  const reminderId = new mongoose.Types.ObjectId()
  const originalFindOne = Medicine.findOne
  const originalFind = Reminder.find
  const originalCreate = Reminder.create
  let createdReminder

  Medicine.findOne = () => ({ select: async () => ({ _id: medicineId }) })
  Reminder.find = () => ({ select: async () => [{ time: '08:00' }, { time: '20:00' }] })
  Reminder.create = async (reminder) => {
    createdReminder = reminder
    return {
      ...reminder,
      _id: reminderId,
      createdAt: new Date('2026-12-03T17:00:00.000Z'),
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

  try {
    await addReminderTime({
      params: { id: medicineId.toString() },
      body: { time: '12:00' },
      user: { _id: ownerId },
    }, response)
  } finally {
    Medicine.findOne = originalFindOne
    Reminder.find = originalFind
    Reminder.create = originalCreate
  }

  assert.deepEqual(createdReminder, {
    owner: ownerId,
    medicine: medicineId,
    time: '12:00',
    enabled: true,
  })
  assert.equal(response.statusCode, 201)
  assert.deepEqual(response.body.reminder, {
    id: reminderId.toString(),
    time: '12:00',
    enabled: true,
    createdAt: '2026-12-03T17:00:00.000Z',
  })
})

test('rejects duplicate reminder times without changing existing reminders', async () => {
  const medicineId = new mongoose.Types.ObjectId()
  const originalFindOne = Medicine.findOne
  const originalFind = Reminder.find
  const originalCreate = Reminder.create
  let createCalled = false

  Medicine.findOne = () => ({ select: async () => ({ _id: medicineId }) })
  Reminder.find = () => ({ select: async () => [{ time: '08:00' }] })
  Reminder.create = async () => { createCalled = true }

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
    await addReminderTime({
      params: { id: medicineId.toString() },
      body: { time: '08:00' },
      user: { _id: new mongoose.Types.ObjectId() },
    }, response)
  } finally {
    Medicine.findOne = originalFindOne
    Reminder.find = originalFind
    Reminder.create = originalCreate
  }

  assert.equal(response.statusCode, 409)
  assert.match(response.body.message, /already saved/)
  assert.equal(createCalled, false)
})

test('editing a medicine reuses unchanged times and replaces only removed reminder schedules', async () => {
  const medicineId = new mongoose.Types.ObjectId()
  const ownerId = new mongoose.Types.ObjectId()
  const keptReminderId = new mongoose.Types.ObjectId()
  const removedReminderId = new mongoose.Types.ObjectId()
  const addedReminderId = new mongoose.Types.ObjectId()
  const originalFindOne = Medicine.findOne
  const originalReminderFind = Reminder.find
  const originalReminderInsertMany = Reminder.insertMany
  const originalReminderDeleteMany = Reminder.deleteMany
  const originalEventDeleteMany = ReminderEvent.deleteMany
  const existingReminders = [
    { _id: keptReminderId, time: '08:00', enabled: false, createdAt: new Date('2026-12-01T00:00:00.000Z') },
    { _id: removedReminderId, time: '20:00', enabled: true, createdAt: new Date('2026-12-01T00:00:00.000Z') },
  ]
  const medicine = {
    _id: medicineId,
    name: 'Vitamin D',
    dosage: '1 tablet',
    type: 'tablet',
    startDate: new Date('2026-12-03T00:00:00.000Z'),
    endDate: null,
    foodRelation: 'any',
    instructions: '',
    save: async () => {},
    toObject() {
      return {
        _id: medicineId,
        name: this.name,
        dosage: this.dosage,
        type: this.type,
        startDate: this.startDate,
        endDate: this.endDate,
        foodRelation: this.foodRelation,
        instructions: this.instructions,
      }
    },
  }
  let inserted
  let reminderDeletion
  const eventDeletions = []

  Medicine.findOne = async () => medicine
  Reminder.find = () => ({ sort: async () => existingReminders })
  Reminder.insertMany = async (documents) => {
    inserted = documents
    return [{
      ...documents[0],
      _id: addedReminderId,
      createdAt: new Date('2026-12-04T00:00:00.000Z'),
    }]
  }
  Reminder.deleteMany = async (filter) => { reminderDeletion = filter }
  ReminderEvent.deleteMany = async (filter) => { eventDeletions.push(filter) }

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
    await updateMedicine({
      params: { id: medicineId.toString() },
      user: { _id: ownerId },
      body: { ...validMedicine, times: ['08:00', '12:00'] },
    }, response)
  } finally {
    Medicine.findOne = originalFindOne
    Reminder.find = originalReminderFind
    Reminder.insertMany = originalReminderInsertMany
    Reminder.deleteMany = originalReminderDeleteMany
    ReminderEvent.deleteMany = originalEventDeleteMany
  }

  assert.equal(inserted.length, 1)
  assert.equal(inserted[0].time, '12:00')
  assert.deepEqual(reminderDeletion, {
    owner: ownerId,
    medicine: medicineId,
    _id: { $in: [removedReminderId] },
  })
  assert.deepEqual(eventDeletions[0], {
    owner: ownerId,
    reminder: { $in: [removedReminderId] },
    status: { $in: ['upcoming', 'due', 'snoozed'] },
  })
  assert.deepEqual(response.body.medicine.reminders.map((reminder) => reminder.id), [
    keptReminderId.toString(),
    addedReminderId.toString(),
  ])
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
