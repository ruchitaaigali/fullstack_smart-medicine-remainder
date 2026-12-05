const express = require('express')
const cors = require('cors')
const healthRoutes = require('./routes/health.routes')
const authRoutes = require('./routes/auth.routes')
const medicineRoutes = require('./routes/medicine.routes')
const reminderRoutes = require('./routes/reminder.routes')

const app = express()

app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }))
app.use(express.json({ limit: '1mb' }))
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Smart Medicine Reminder Backend is Running!',
  })
})
app.get('/api', (req, res) => {
  res.json({
    service: 'smart-medicine-reminder-api',
    endpoints: {
      health: 'GET /api/health',
      register: 'POST /api/auth/register',
      login: 'POST /api/auth/login',
      googleSignIn: 'POST /api/auth/google',
      localMockGoogleSignIn: 'POST /api/auth/google/mock (local development only)',
      verifyEmail: 'POST /api/auth/verify-email',
      resendEmailVerification: 'POST /api/auth/resend-verification',
      forgotPassword: 'POST /api/auth/password/forgot',
      verifyPasswordReset: 'POST /api/auth/password/verify',
      resetPassword: 'POST /api/auth/password/reset',
      medicines: 'GET /api/medicines (requires a Bearer token)',
      updateMedicine: 'PUT /api/medicines/:id (requires a Bearer token)',
      reminders: 'GET /api/reminders (requires a Bearer token)',
    },
  })
})
app.use('/api/health', healthRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/medicines', medicineRoutes)
app.use('/api/reminders', reminderRoutes)

app.use((req, res) => {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` })
})

app.use((error, req, res, next) => {
  console.error(error)
  let status = error.status
  if (!status && error.code === 11000) status = 409
  if (!status && (error.name === 'ValidationError' || error.name === 'CastError')) status = 400
  status = status || 500
  res.status(status).json({
    message: status === 500 ? 'An unexpected server error occurred.' : error.message,
  })
})

module.exports = app
