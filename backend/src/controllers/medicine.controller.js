const mongoose = require('mongoose')
const Medicine = require('../models/Medicine')
const Reminder = require('../models/Reminder')
const ReminderEvent = require('../models/ReminderEvent')

const medicineTypes = new Set(['tablet', 'capsule', 'syrup', 'injection', 'drops', 'other'])
const foodRelations = new Set(['any', 'before_food', 'after_food'])
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/
const datePattern = /^\d{4}-\d{2}-\d{2}$/
const maxReminderTimes = 6

function invalidDate(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return true
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
}

function validateMedicine(body) {
  body = body || {}
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const dosage = typeof body.dosage === 'string' ? body.dosage.trim() : ''
  const instructions = typeof body.instructions === 'string' ? body.instructions.trim() : ''
  const type = body.type
  const foodRelation = body.foodRelation || 'any'
  const times = body.times

  if (!name || name.length > 100) return 'Medicine name is required and must be at most 100 characters.'
  if (!dosage || dosage.length > 60) return 'Dosage is required and must be at most 60 characters.'
  if (!medicineTypes.has(type)) return 'Choose a valid medicine type.'
  if (!Array.isArray(times) || times.length < 1 || times.length > 6) {
    return 'Add between 1 and 6 reminder times.'
  }
  if (times.some((time) => typeof time !== 'string' || !timePattern.test(time))) {
    return 'Reminder times must use the 24-hour HH:MM format.'
  }
  if (new Set(times).size !== times.length) return 'Reminder times must be unique.'
  if (invalidDate(body.startDate)) return 'Enter a valid start date.'
  if (body.endDate && invalidDate(body.endDate)) return 'Enter a valid end date.'
  if (body.endDate && body.endDate < body.startDate) return 'End date cannot be before the start date.'
  if (!foodRelations.has(foodRelation)) return 'Choose a valid food instruction.'
  if (instructions.length > 500) return 'Instructions must be at most 500 characters.'

  return null
}

async function listMedicines(req, res) {
  const medicines = await Medicine.find({ owner: req.user._id }).sort({ createdAt: -1 }).lean()
  const ids = medicines.map((medicine) => medicine._id)
  const reminders = await Reminder.find({ owner: req.user._id, medicine: { $in: ids } })
    .sort({ time: 1 })
    .lean()
  const remindersByMedicine = new Map()

  for (const reminder of reminders) {
    const key = reminder.medicine.toString()
    const entries = remindersByMedicine.get(key) || []
    entries.push({
      id: reminder._id.toString(),
      time: reminder.time,
      enabled: reminder.enabled,
      createdAt: reminder.createdAt ? reminder.createdAt.toISOString() : null,
    })
    remindersByMedicine.set(key, entries)
  }

  res.json({
    medicines: medicines.map((medicine) => ({
      ...medicine,
      id: medicine._id.toString(),
      reminders: remindersByMedicine.get(medicine._id.toString()) || [],
    })),
  })
}

async function createMedicine(req, res) {
  const validationMessage = validateMedicine(req.body)
  if (validationMessage) return res.status(400).json({ message: validationMessage })

  const medicine = await Medicine.create({
    owner: req.user._id,
    name: req.body.name.trim(),
    dosage: req.body.dosage.trim(),
    type: req.body.type,
    startDate: new Date(`${req.body.startDate}T00:00:00.000Z`),
    endDate: req.body.endDate ? new Date(`${req.body.endDate}T00:00:00.000Z`) : null,
    foodRelation: req.body.foodRelation || 'any',
    instructions: typeof req.body.instructions === 'string' ? req.body.instructions.trim() : '',
  })

  let reminders
  try {
    reminders = await Reminder.insertMany(
      req.body.times.map((time) => ({
        owner: req.user._id,
        medicine: medicine._id,
        time,
        enabled: true,
      })),
    )
  } catch (error) {
    await Reminder.deleteMany({ medicine: medicine._id, owner: req.user._id })
    await Medicine.deleteOne({ _id: medicine._id, owner: req.user._id })
    throw error
  }

  res.status(201).json({
    medicine: {
      ...medicine.toObject(),
      id: medicine._id.toString(),
      reminders: reminders.map((reminder) => ({
        id: reminder._id.toString(),
        time: reminder.time,
        enabled: reminder.enabled,
        createdAt: reminder.createdAt ? reminder.createdAt.toISOString() : null,
      })),
    },
  })
}

async function updateMedicine(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'Invalid medicine ID.' })
  }

  const validationMessage = validateMedicine(req.body)
  if (validationMessage) return res.status(400).json({ message: validationMessage })

  const medicine = await Medicine.findOne({ _id: req.params.id, owner: req.user._id })
  if (!medicine) return res.status(404).json({ message: 'Medicine not found.' })

  const existingReminders = await Reminder.find({
    owner: req.user._id,
    medicine: medicine._id,
  }).sort({ time: 1 })
  const existingByTime = new Map(existingReminders.map((reminder) => [reminder.time, reminder]))
  const newTimes = req.body.times.filter((time) => !existingByTime.has(time))
  let createdReminders = []

  if (newTimes.length) {
    try {
      createdReminders = await Reminder.insertMany(
        newTimes.map((time) => ({
          owner: req.user._id,
          medicine: medicine._id,
          time,
          enabled: true,
        })),
      )
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({ message: 'One or more reminder times already exist for this medicine.' })
      }
      throw error
    }
  }

  medicine.name = req.body.name.trim()
  medicine.dosage = req.body.dosage.trim()
  medicine.type = req.body.type
  medicine.startDate = new Date(`${req.body.startDate}T00:00:00.000Z`)
  medicine.endDate = req.body.endDate ? new Date(`${req.body.endDate}T00:00:00.000Z`) : null
  medicine.foodRelation = req.body.foodRelation || 'any'
  medicine.instructions = typeof req.body.instructions === 'string' ? req.body.instructions.trim() : ''
  await medicine.save()

  const requestedTimes = new Set(req.body.times)
  const removedReminders = existingReminders.filter((reminder) => !requestedTimes.has(reminder.time))
  const removedReminderIds = removedReminders.map((reminder) => reminder._id)
  if (removedReminderIds.length) {
    await ReminderEvent.deleteMany({
      owner: req.user._id,
      reminder: { $in: removedReminderIds },
      status: { $in: ['upcoming', 'due', 'snoozed'] },
    })
    await Reminder.deleteMany({
      owner: req.user._id,
      medicine: medicine._id,
      _id: { $in: removedReminderIds },
    })
  }

  const outsideDateRange = [{ localDate: { $lt: req.body.startDate } }]
  if (req.body.endDate) outsideDateRange.push({ localDate: { $gt: req.body.endDate } })
  await ReminderEvent.deleteMany({
    owner: req.user._id,
    medicine: medicine._id,
    status: { $in: ['upcoming', 'due', 'snoozed'] },
    $or: outsideDateRange,
  })

  const reminders = [
    ...existingReminders.filter((reminder) => requestedTimes.has(reminder.time)),
    ...createdReminders,
  ].sort((left, right) => left.time.localeCompare(right.time))

  res.json({
    medicine: {
      ...medicine.toObject(),
      id: medicine._id.toString(),
      reminders: reminders.map((reminder) => ({
        id: reminder._id.toString(),
        time: reminder.time,
        enabled: reminder.enabled,
        createdAt: reminder.createdAt ? reminder.createdAt.toISOString() : null,
      })),
    },
  })
}

async function deleteMedicine(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'Invalid medicine ID.' })
  }

  const medicine = await Medicine.findOneAndDelete({ _id: req.params.id, owner: req.user._id })
  if (!medicine) return res.status(404).json({ message: 'Medicine not found.' })

  await ReminderEvent.deleteMany({ medicine: medicine._id, owner: req.user._id })
  await Reminder.deleteMany({ medicine: medicine._id, owner: req.user._id })
  res.json({ message: 'Medicine, reminders, and reminder history were deleted.' })
}

async function addReminderTime(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'Invalid medicine ID.' })
  }
  if (typeof req.body?.time !== 'string' || !timePattern.test(req.body.time)) {
    return res.status(400).json({ message: 'Reminder time must use the 24-hour HH:MM format.' })
  }

  const medicine = await Medicine.findOne({ _id: req.params.id, owner: req.user._id }).select('_id')
  if (!medicine) return res.status(404).json({ message: 'Medicine not found.' })

  const reminders = await Reminder.find({ medicine: medicine._id, owner: req.user._id }).select('time')
  if (reminders.some((reminder) => reminder.time === req.body.time)) {
    return res.status(409).json({ message: 'That reminder time is already saved for this medicine.' })
  }
  if (reminders.length >= maxReminderTimes) {
    return res.status(409).json({ message: `A medicine can have at most ${maxReminderTimes} reminder times.` })
  }

  let reminder
  try {
    reminder = await Reminder.create({
      owner: req.user._id,
      medicine: medicine._id,
      time: req.body.time,
      enabled: true,
    })
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'That reminder time is already saved for this medicine.' })
    }
    throw error
  }

  res.status(201).json({
    reminder: {
      id: reminder._id.toString(),
      time: reminder.time,
      enabled: reminder.enabled,
      createdAt: reminder.createdAt ? reminder.createdAt.toISOString() : null,
    },
  })
}

async function setReminderState(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'Invalid medicine ID.' })
  }
  if (typeof req.body.enabled !== 'boolean') {
    return res.status(400).json({ message: 'Reminder enabled must be true or false.' })
  }

  const medicine = await Medicine.findOne({ _id: req.params.id, owner: req.user._id }).select('_id')
  if (!medicine) return res.status(404).json({ message: 'Medicine not found.' })

  await Reminder.updateMany(
    { medicine: medicine._id, owner: req.user._id },
    { $set: { enabled: req.body.enabled } },
  )
  if (!req.body.enabled) {
    await ReminderEvent.deleteMany({
      medicine: medicine._id,
      owner: req.user._id,
      status: { $in: ['upcoming', 'due', 'snoozed'] },
    })
  }

  res.json({ medicineId: medicine._id.toString(), enabled: req.body.enabled })
}

module.exports = {
  listMedicines,
  createMedicine,
  updateMedicine,
  deleteMedicine,
  addReminderTime,
  setReminderState,
  validateMedicine,
}
