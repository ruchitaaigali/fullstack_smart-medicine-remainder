const mongoose = require('mongoose')

const medicineSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    dosage: { type: String, required: true, trim: true, maxlength: 60 },
    type: {
      type: String,
      required: true,
      enum: ['tablet', 'capsule', 'syrup', 'injection', 'drops', 'other'],
    },
    startDate: { type: Date, required: true },
    endDate: { type: Date, default: null },
    foodRelation: { type: String, enum: ['any', 'before_food', 'after_food'], default: 'any' },
    instructions: { type: String, trim: true, maxlength: 500, default: '' },
  },
  { timestamps: true },
)

module.exports = mongoose.model('Medicine', medicineSchema)
