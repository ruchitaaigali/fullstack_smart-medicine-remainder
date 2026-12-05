const express = require('express')
const { rateLimit } = require('express-rate-limit')
const asyncHandler = require('../middleware/asyncHandler')
const requireDatabase = require('../middleware/requireDatabase')
const requireAuth = require('../middleware/requireAuth')
const { isMockGoogleAuthEnabled } = require('../config/googleAuth')
const {
  register,
  login,
  googleLogin,
  mockGoogleLogin,
  getCurrentUser,
  logout,
  resendEmailVerification,
  requestPasswordReset,
  resetPassword,
  verifyEmail,
  verifyPasswordResetOtp,
} = require('../controllers/auth.controller')

const router = express.Router()

const otpRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many verification requests. Wait 15 minutes and try again.' },
})
const otpVerificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many verification attempts. Wait 15 minutes and try again.' },
})
const googleSignInLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { message: 'Too many Google sign-in attempts. Try again later.' },
})

function requireMockGoogleAuth(req, res, next) {
  if (isMockGoogleAuthEnabled()) return next()
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ message: 'Local mock sign-in is disabled.' })
  }
  if (process.env.GOOGLE_CLIENT_ID?.trim()) {
    return res.status(409).json({
      message: 'Google sign-in is configured on the backend. Configure VITE_GOOGLE_CLIENT_ID in the frontend instead of using mock sign-in.',
    })
  }
  return res.status(503).json({
    message: 'Local mock sign-in is disabled. Set MOCK_GOOGLE_AUTH=true in backend/.env for local development.',
  })
}

router.post('/register', otpRequestLimiter, requireDatabase, asyncHandler(register))
router.post('/login', requireDatabase, asyncHandler(login))
router.post('/google', googleSignInLimiter, requireDatabase, asyncHandler(googleLogin))
router.post('/google/mock', googleSignInLimiter, requireMockGoogleAuth, requireDatabase, asyncHandler(mockGoogleLogin))
router.post('/resend-verification', otpRequestLimiter, requireDatabase, asyncHandler(resendEmailVerification))
router.post('/verify-email', otpVerificationLimiter, requireDatabase, asyncHandler(verifyEmail))
router.post('/password/forgot', otpRequestLimiter, requireDatabase, asyncHandler(requestPasswordReset))
router.post('/password/verify', otpVerificationLimiter, requireDatabase, asyncHandler(verifyPasswordResetOtp))
router.post('/password/reset', requireDatabase, asyncHandler(resetPassword))
router.get('/me', requireAuth, asyncHandler(getCurrentUser))
router.post('/logout', requireAuth, asyncHandler(logout))

module.exports = router
