const express = require('express')
const asyncHandler = require('../middleware/asyncHandler')
const requireAuth = require('../middleware/requireAuth')
const {
  listMedicines,
  createMedicine,
  deleteMedicine,
  setReminderState,
} = require('../controllers/medicine.controller')

const router = express.Router()

router.use(requireAuth)
router.get('/', asyncHandler(listMedicines))
router.post('/', asyncHandler(createMedicine))
router.delete('/:id', asyncHandler(deleteMedicine))
router.patch('/:id/reminders', asyncHandler(setReminderState))

module.exports = router
