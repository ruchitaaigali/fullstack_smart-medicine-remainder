const mongoose = require('mongoose')

const reminderSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    medicine: { type: mongoose.Schema.Types.ObjectId, ref: 'Medicine', required: true },
    time: {
      type: String,
      required: true,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },
    enabled: { type: Boolean, default: true },
  },
  { timestamps: true },
)

reminderSchema.index({ owner: 1, medicine: 1, time: 1 }, { unique: true })

module.exports = mongoose.model('Reminder', reminderSchema)
