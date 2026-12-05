const mongoose = require('mongoose')
const Reminder = require('../models/Reminder')
const ReminderEvent = require('../models/ReminderEvent')

const datePattern = /^\d{4}-\d{2}-\d{2}$/
const reminderTimeZone = 'Asia/Kolkata'
const missedAfterMs = 60 * 60 * 1000
const defaultSnoozeMinutes = 5
const allowedSnoozeMinutes = new Set([5, 10])

function isValidLocalDate(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function getZonedDateAndTime(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    time: `${values.hour}:${values.minute}`,
  }
}

function validateOccurrence(occurrence, timeZone, reminderTime) {
  if (!isValidLocalDate(occurrence.localDate)) return 'Reminder occurrence has an invalid local date.'
  if (typeof occurrence.scheduledAt !== 'string' || !Number.isFinite(Date.parse(occurrence.scheduledAt))) {
    return 'Reminder occurrence has an invalid scheduled time.'
  }

  const scheduledAt = new Date(occurrence.scheduledAt)
  const zonedTime = getZonedDateAndTime(scheduledAt, timeZone)
  if (zonedTime.date !== occurrence.localDate || zonedTime.time !== reminderTime) {
    return 'Reminder occurrence does not match its saved local date and time.'
  }

  return null
}

function eventToResponse(event) {
  const medicine = event.medicine && event.medicine.name
    ? event.medicine
    : null
  const medicineId = medicine?._id || event.medicine

  return {
    id: event._id.toString(),
    reminderId: event.reminder.toString(),
    medicine: {
      id: medicineId.toString(),
      name: medicine?.name || event.medicineName,
      dosage: medicine?.dosage || event.dosage,
      type: medicine?.type || event.medicineType,
    },
    localDate: event.localDate,
    timeZone: event.timeZone,
    scheduledAt: event.scheduledAt.toISOString(),
    nextDueAt: event.nextDueAt.toISOString(),
    status: event.status,
    resolution: event.resolution,
    snoozeCount: event.snoozeCount,
    resolvedAt: event.resolvedAt ? event.resolvedAt.toISOString() : null,
  }
}

async function removeOrphanedEvents(events, ownerId) {
  const activeEvents = []
  const orphanedIds = []

  for (const event of events) {
    if (event.medicine) activeEvents.push(event)
    else orphanedIds.push(event._id)
  }

  if (orphanedIds.length) {
    await ReminderEvent.deleteMany({ _id: { $in: orphanedIds }, owner: ownerId })
  }

  return activeEvents
}

function validateOccurrenceRequest(body) {
  if (!body || !Array.isArray(body.occurrences) || body.occurrences.length > 1000) {
    return 'Provide no more than 1000 reminder occurrences.'
  }
  if (!body.occurrences.length) return null
  if (typeof body.timeZone !== 'string' || body.timeZone.length > 64) {
    return 'Provide a valid time zone.'
  }
  try {
    new Intl.DateTimeFormat('en', { timeZone: body.timeZone }).format(new Date())
  } catch {
    return 'Provide a valid time zone.'
  }
  if (body.timeZone !== reminderTimeZone) {
    return `Reminder schedules must use ${reminderTimeZone}.`
  }

  const occurrenceKeys = new Set()
  for (const occurrence of body.occurrences) {
    if (!occurrence || !mongoose.isValidObjectId(occurrence.reminderId)) {
      return 'An occurrence has an invalid reminder ID.'
    }
    const key = `${occurrence.reminderId}:${occurrence.localDate}`
    if (occurrenceKeys.has(key)) return 'A reminder may only occur once per local date.'
    occurrenceKeys.add(key)
  }

  return null
}

async function ensureEvents(req, res) {
  const body = req.body || {}
  const validationMessage = validateOccurrenceRequest(body)
  if (validationMessage) return res.status(400).json({ message: validationMessage })

  const reminderIds = [...new Set(body.occurrences.map((occurrence) => occurrence.reminderId))]
  const reminders = reminderIds.length
    ? await Reminder.find({
        owner: req.user._id,
        _id: { $in: reminderIds },
        enabled: true,
      }).populate('medicine')
    : []
  const remindersById = new Map(reminders.map((reminder) => [reminder._id.toString(), reminder]))
  const operations = []

  for (const occurrence of body.occurrences) {
    const reminder = remindersById.get(occurrence.reminderId)
    if (!reminder || !reminder.medicine || reminder.medicine.owner.toString() !== req.user._id.toString()) {
      return res.status(400).json({ message: 'A reminder is unavailable or disabled.' })
    }

    const medicine = reminder.medicine
    const startDate = medicine.startDate.toISOString().slice(0, 10)
    const endDate = medicine.endDate ? medicine.endDate.toISOString().slice(0, 10) : null
    if (occurrence.localDate < startDate || (endDate && occurrence.localDate > endDate)) {
      return res.status(400).json({ message: 'Reminder occurrence falls outside the medicine schedule.' })
    }

    const occurrenceError = validateOccurrence(occurrence, body.timeZone, reminder.time)
    if (occurrenceError) return res.status(400).json({ message: occurrenceError })

    const scheduledAt = new Date(occurrence.scheduledAt)
    operations.push({
      updateOne: {
        filter: {
          owner: req.user._id,
          reminder: reminder._id,
          localDate: occurrence.localDate,
        },
        update: {
          $setOnInsert: {
            owner: req.user._id,
            medicine: medicine._id,
            reminder: reminder._id,
            medicineName: medicine.name,
            dosage: medicine.dosage,
            medicineType: medicine.type,
            localDate: occurrence.localDate,
            timeZone: body.timeZone,
            scheduledAt,
            nextDueAt: scheduledAt,
            status: 'upcoming',
          },
        },
        upsert: true,
      },
    })
  }

  if (operations.length) {
    try {
      await ReminderEvent.bulkWrite(operations, { ordered: false })
    } catch (error) {
      if (error.code !== 11000) throw error
      const eventKeys = body.occurrences.map(({ reminderId, localDate }) => ({
        reminder: reminderId,
        localDate,
      }))
      const existingCount = await ReminderEvent.countDocuments({
        owner: req.user._id,
        $or: eventKeys,
      })
      if (existingCount !== operations.length) throw error
    }
  }

  const now = new Date()
  await ReminderEvent.updateMany(
    {
      owner: req.user._id,
      status: { $in: ['upcoming', 'snoozed'] },
      nextDueAt: { $lte: now },
    },
    { $set: { status: 'due' } },
  )
  await ReminderEvent.updateMany(
    {
      owner: req.user._id,
      status: 'due',
      nextDueAt: { $lte: new Date(now.getTime() - missedAfterMs) },
    },
    { $set: { status: 'missed', resolution: 'timeout', resolvedAt: now } },
  )

  const localDates = [...new Set(body.occurrences.map((occurrence) => occurrence.localDate))]
  const events = await ReminderEvent.find({
    owner: req.user._id,
    localDate: { $in: localDates },
  }).populate('medicine', 'name dosage type').sort({ scheduledAt: 1 })

  const activeEvents = await removeOrphanedEvents(events, req.user._id)
  res.json({ events: activeEvents.map(eventToResponse) })
}

async function listEvents(req, res) {
  const { from, to } = req.query
  if (!isValidLocalDate(from) || !isValidLocalDate(to) || from > to) {
    return res.status(400).json({ message: 'Provide a valid local date range.' })
  }
  const rangeLength = (Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / 86400000
  if (rangeLength > 90) {
    return res.status(400).json({ message: 'Reminder history can be requested for up to 90 days at a time.' })
  }

  const events = await ReminderEvent.find({
    owner: req.user._id,
    localDate: { $gte: from, $lte: to },
  }).populate('medicine', 'name dosage type').sort({ scheduledAt: -1 })

  const activeEvents = await removeOrphanedEvents(events, req.user._id)
  res.json({ events: activeEvents.map(eventToResponse) })
}

async function updateEventStatus(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ message: 'Invalid reminder event ID.' })
  }

  const action = req.body?.action
  if (!['taken', 'snooze', 'skip'].includes(action)) {
    return res.status(400).json({ message: 'Choose taken, snooze, or skip.' })
  }
  const snoozeMinutes = req.body?.snoozeMinutes ?? defaultSnoozeMinutes
  if (action === 'snooze' && !allowedSnoozeMinutes.has(snoozeMinutes)) {
    return res.status(400).json({ message: 'Choose a snooze duration of 5 or 10 minutes.' })
  }

  const now = new Date()
  const update = action === 'snooze'
    ? {
        $set: { status: 'snoozed', nextDueAt: new Date(now.getTime() + snoozeMinutes * 60 * 1000), resolution: null, resolvedAt: null },
        $inc: { snoozeCount: 1 },
      }
    : {
        $set: {
          status: action === 'taken' ? 'taken' : 'missed',
          resolution: action === 'taken' ? 'taken' : 'skipped',
          resolvedAt: now,
        },
      }

  const event = await ReminderEvent.findOneAndUpdate(
    { _id: req.params.id, owner: req.user._id, status: 'due' },
    update,
    { new: true },
  ).populate('medicine', 'name dosage type')

  if (event && !event.medicine) {
    await ReminderEvent.deleteOne({ _id: event._id, owner: req.user._id })
    return res.status(404).json({ message: 'Reminder event not found.' })
  }

  if (!event) {
    const existing = await ReminderEvent.findOne({ _id: req.params.id, owner: req.user._id }).select('_id status')
    if (!existing) return res.status(404).json({ message: 'Reminder event not found.' })
    return res.status(409).json({ message: 'This reminder is no longer due and cannot be changed.' })
  }

  res.json({ event: eventToResponse(event) })
}

module.exports = {
  ensureEvents,
  listEvents,
  updateEventStatus,
  validateOccurrenceRequest,
  validateOccurrence,
  isValidLocalDate,
  removeOrphanedEvents,
}
