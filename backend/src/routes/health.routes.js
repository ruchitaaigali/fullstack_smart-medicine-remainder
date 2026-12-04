const express = require('express')
const { getDatabaseStatus } = require('../config/database')

const router = express.Router()

router.get('/', (req, res) => {
  res.json({
    status: 'ok',
    service: 'smart-medicine-reminder-api',
    version: '1.0.0',
    mongodb: getDatabaseStatus(),
  })
})

module.exports = router
