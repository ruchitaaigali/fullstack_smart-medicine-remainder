const mongoose = require('mongoose')

const reminderEventSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    medicine: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine', required: true },
    reminder: { type: mongoose.Schema.Types.ObjectId, ref: 'Reminder', required: true },
    medicineName: { type: String, required: true },
    dosage: { type: String, required: true },
    medicineType: { type: String, required: true },
    localDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    timeZone: { type: String, required: true, maxlength: 64 },
    scheduledAt: { type: Date, required: true },
    nextDueAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ['upcoming', 'due', 'taken', 'snoozed', 'missed'],
      default: 'upcoming',
      required: true,
    },
    resolution: { type: String, enum: ['taken', 'skipped', 'timeout'], default: null },
    snoozeCount: { type: Number, default: 0 },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true },
)

reminderEventSchema.index({ owner: 1, reminder: 1, localDate: 1 }, { unique: true })
reminderEventSchema.index({ owner: 1, localDate: 1, status: 1, nextDueAt: 1 })

module.exports = mongoose.model('ReminderEvent', reminderEventSchema)
