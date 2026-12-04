const express = require('express')
const asyncHandler = require('../middleware/asyncHandler')
const requireAuth = require('../middleware/requireAuth')
const {
  ensureEvents,
  listEvents,
  updateEventStatus,
} = require('../controllers/reminder.controller')

const router = express.Router()

router.use(requireAuth)
router.get('/', asyncHandler(listEvents))
router.post('/ensure', asyncHandler(ensureEvents))
router.patch('/:id/status', asyncHandler(updateEventStatus))

module.exports = router
