const bcrypt = require('bcryptjs')
const crypto = require('node:crypto')
const jwt = require('jsonwebtoken')
const { OAuth2Client } = require('google-auth-library')
const User = require('../models/User')
const { isMockGoogleAuthEnabled } = require('../config/googleAuth')
const mailer = require('../config/mailer')

const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000
const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000
const OTP_TTL_MS = 5 * 60 * 1000
const OTP_RESEND_COOLDOWN_MS = 30 * 1000
const OTP_MAX_ATTEMPTS = 5
const MOCK_GOOGLE_ID = 'mock-google-local'
const MOCK_GOOGLE_EMAIL = 'mock-google-local@example.test'
const MOCK_GOOGLE_NAME = 'Local Demo User'
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const phonePattern = /^\+?[1-9]\d{6,14}$/
const googleClient = new OAuth2Client()
const otpFields = {
  emailVerification: {
    hash: 'emailVerificationOtpHash',
    expires: 'emailVerificationOtpExpiresAt',
    attempts: 'emailVerificationOtpAttempts',
    lastSent: 'emailVerificationLastSentAt',
    purpose: 'email verification',
  },
  passwordReset: {
    hash: 'passwordResetOtpHash',
    expires: 'passwordResetOtpExpiresAt',
    attempts: 'passwordResetOtpAttempts',
    lastSent: 'passwordResetLastSentAt',
    purpose: 'password reset',
  },
}

function createToken(userId, tokenVersion = 0) {
  return jwt.sign({ sub: userId.toString(), tokenVersion }, process.env.JWT_SECRET, { expiresIn: '7d' })
}

function generateOtp() {
  return crypto.randomInt(0, 1000000).toString().padStart(6, '0')
}

function hashOtp(otp, userId, purpose, secret = process.env.JWT_SECRET) {
  return crypto.createHmac('sha256', secret)
    .update(`${userId}:${purpose}:${otp}`)
    .digest('hex')
}

function otpMatches(storedHash, otp, userId, purpose, secret = process.env.JWT_SECRET) {
  if (typeof storedHash !== 'string' || !/^[a-f\d]{64}$/i.test(storedHash)) return false
  const expected = Buffer.from(storedHash, 'hex')
  const actual = Buffer.from(hashOtp(otp, userId, purpose, secret), 'hex')
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
}

function resendWaitSeconds(lastSentAt, now = Date.now()) {
  if (!lastSentAt) return 0
  return Math.max(0, Math.ceil(
    (new Date(lastSentAt).getTime() + OTP_RESEND_COOLDOWN_MS - now) / 1000,
  ))
}

function issueOtp(user, flow, secret = process.env.JWT_SECRET, now = new Date()) {
  const fields = otpFields[flow]
  const otp = generateOtp()
  user[fields.hash] = hashOtp(otp, user._id, fields.purpose, secret)
  user[fields.expires] = new Date(now.getTime() + OTP_TTL_MS)
  user[fields.attempts] = 0
  user[fields.lastSent] = now
  return otp
}

function generateVerificationToken() {
  return crypto.randomBytes(32).toString('hex')
}

function hashVerificationToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

function issueEmailVerificationToken(user, now = new Date()) {
  const token = generateVerificationToken()
  user.emailVerificationTokenHash = hashVerificationToken(token)
  user.emailVerificationTokenExpiresAt = new Date(now.getTime() + EMAIL_VERIFICATION_TTL_MS)
  user.emailVerificationLastSentAt = now
  clearOtp(user, 'emailVerification')
  return token
}

function clearEmailVerificationToken(user) {
  user.emailVerificationTokenHash = undefined
  user.emailVerificationTokenExpiresAt = undefined
}

function createEmailVerificationUrl(token, email) {
  const url = new URL('/', process.env.CLIENT_URL || 'http://localhost:5173')
  url.hash = new URLSearchParams([
    ['verify-email', token],
    ['email', email],
  ]).toString()
  return url.toString()
}

function clearOtp(user, flow) {
  const fields = otpFields[flow]
  user[fields.hash] = undefined
  user[fields.expires] = undefined
  user[fields.attempts] = 0
}

async function checkOtp(user, flow, otp) {
  const fields = otpFields[flow]
  if (!user[fields.hash] || !user[fields.expires] || user[fields.expires].getTime() <= Date.now()) {
    clearOtp(user, flow)
    await user.save()
    return { status: 400, message: 'This code is invalid or expired. Request a new one.' }
  }
  if ((user[fields.attempts] || 0) >= OTP_MAX_ATTEMPTS) {
    return { status: 429, message: 'Too many incorrect codes. Request a new code and try again.' }
  }
  if (!otpMatches(user[fields.hash], otp, user._id, fields.purpose)) {
    user[fields.attempts] = (user[fields.attempts] || 0) + 1
    const locked = user[fields.attempts] >= OTP_MAX_ATTEMPTS
    if (locked) clearOtp(user, flow)
    await user.save()
    return {
      status: locked ? 429 : 400,
      message: locked
        ? 'Too many incorrect codes. Request a new code and try again.'
        : 'The code is incorrect. Check it and try again.',
    }
  }
  return null
}

function publicUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    phone: user.phone || '',
  }
}

function validateEmail(email) {
  return emailPattern.test(email) && email.length <= 254
}

function normalizePhone(phone) {
  return phone.replace(/[\s().-]/g, '')
}

function validateRegistrationInput({ name, email, phone, password, confirmPassword }) {
  if (name.length < 2 || name.length > 80) {
    return 'Name must be between 2 and 80 characters.'
  }
  if (!validateEmail(email)) {
    return 'Enter a valid email address.'
  }
  if (!phonePattern.test(phone)) {
    return 'Enter a valid phone number, including its country code if needed.'
  }
  if (password.length < 8 || password.length > 72) {
    return 'Password must be between 8 and 72 characters.'
  }
  if (password !== confirmPassword) {
    return 'Your passwords do not match.'
  }
  return null
}

async function register(req, res, next) {
  try {
    const body = req.body || {}
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const phone = typeof body.phone === 'string' ? normalizePhone(body.phone.trim()) : ''
    const password = typeof body.password === 'string' ? body.password : ''
    const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : ''

    const validationError = validateRegistrationInput({
      name, email, phone, password, confirmPassword,
    })
    if (validationError) {
      return res.status(400).json({ message: validationError })
    }

    const existingUser = await User.findOne({ email }).select('+emailVerificationLastSentAt')
    if (existingUser && existingUser.emailVerified === false) {
      return res.status(409).json({
        message: 'This account is awaiting email verification. Sign in with its email to resend the verification link.',
        verificationRequired: true,
        email,
        retryAfterSeconds: resendWaitSeconds(existingUser.emailVerificationLastSentAt),
      })
    }
    if (existingUser) {
      return res.status(409).json({ message: 'An account with this email already exists.' })
    }

    const mailConfigurationIssues = mailer.getMailConfigurationIssues()
    if (mailConfigurationIssues.length) {
      return res.status(503).json({
        message: `Email verification is unavailable. Configure valid SMTP settings in backend/.env: ${mailConfigurationIssues.join(', ')}.`,
      })
    }

    const passwordHash = await bcrypt.hash(password, 12)
    const user = new User({
      name,
      email,
      phone,
      passwordHash,
      emailVerified: false,
    })
    const verificationToken = issueEmailVerificationToken(user)
    await user.save()

    try {
      await mailer.sendVerificationEmail(
        user.email,
        user.name,
        createEmailVerificationUrl(verificationToken, user.email),
      )
    } catch (error) {
      console.error('Unable to send email verification link:', error.code || error.name || 'SMTP error')
      return res.status(503).json({
        message: 'Your account was created, but the verification email could not be sent. Check the Gmail SMTP settings and resend the link.',
        verificationRequired: true,
        email,
        retryAfterSeconds: resendWaitSeconds(user.emailVerificationLastSentAt),
      })
    }

    res.status(202).json({
      verificationRequired: true,
      email,
      message: 'Verification email sent successfully! Check your inbox for the secure link.',
    })
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'An account with this email already exists.' })
    }
    next(error)
  }
}

async function login(req, res, next) {
  try {
    const body = req.body || {}
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body.password === 'string' ? body.password : ''

    if (!validateEmail(email) || !password) {
      return res.status(400).json({ message: 'Enter a valid email address and password.' })
    }

    const user = await User.findOne({ email }).select('+passwordHash +emailVerificationLastSentAt')
    const passwordMatches = Boolean(user?.passwordHash)
      && await bcrypt.compare(password, user.passwordHash)
    if (!passwordMatches) {
      return res.status(401).json({ message: 'Email or password is incorrect.' })
    }
    if (user.emailVerified === false) {
      return res.status(403).json({
        message: 'Verify your email address before signing in.',
        verificationRequired: true,
        retryAfterSeconds: resendWaitSeconds(user.emailVerificationLastSentAt),
      })
    }

    res.json({ token: createToken(user._id, user.tokenVersion), user: publicUser(user) })
  } catch (error) {
    next(error)
  }
}

async function resendEmailVerification(req, res, next) {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    if (!validateEmail(email)) {
      return res.status(400).json({ message: 'Enter a valid email address.' })
    }
    const mailConfigurationIssues = mailer.getMailConfigurationIssues()
    if (mailConfigurationIssues.length) {
      return res.status(503).json({
        message: `Email verification is unavailable. Configure valid SMTP settings in backend/.env: ${mailConfigurationIssues.join(', ')}.`,
      })
    }

    const user = await User.findOne({ email })
      .select('+emailVerificationTokenHash +emailVerificationTokenExpiresAt +emailVerificationLastSentAt')
    if (!user || user.emailVerified !== false) {
      return res.json({
        message: 'If an unverified account exists for that email, a verification link has been sent.',
      })
    }

    const retryAfterSeconds = resendWaitSeconds(user.emailVerificationLastSentAt)
    if (retryAfterSeconds) {
      return res.status(429).json({
        message: `Please wait ${retryAfterSeconds} seconds before requesting another verification link.`,
        retryAfterSeconds,
      })
    }

    const verificationToken = issueEmailVerificationToken(user)
    await user.save()
    try {
      await mailer.sendVerificationEmail(
        user.email,
        user.name,
        createEmailVerificationUrl(verificationToken, user.email),
      )
    } catch (error) {
      console.error('Unable to resend email verification link:', error.code || error.name || 'SMTP error')
      return res.status(503).json({
        message: 'We could not send the verification link. Check Gmail SMTP settings and try again.',
        retryAfterSeconds: resendWaitSeconds(user.emailVerificationLastSentAt),
      })
    }
    res.json({
      message: 'If an unverified account exists for that email, a new verification link has been sent.',
    })
  } catch (error) {
    next(error)
  }
}

async function verifyEmail(req, res, next) {
  try {
    const body = req.body || {}
    const hasVerificationToken = Object.prototype.hasOwnProperty.call(body, 'token')
    const token = typeof body.token === 'string' ? body.token.trim() : ''
    if (hasVerificationToken) {
      if (!/^[a-f\d]{64}$/i.test(token)) {
        return res.status(400).json({ message: 'This verification link is invalid or expired. Request a new link.' })
      }

      const user = await User.findOne({
        emailVerificationTokenHash: hashVerificationToken(token),
      }).select('+emailVerificationTokenHash +emailVerificationTokenExpiresAt')
      if (!user) {
        return res.status(400).json({ message: 'This verification link is invalid, expired, or already used. Request a new link.' })
      }
      if (user.emailVerified !== false) {
        clearEmailVerificationToken(user)
        await user.save()
        return res.json({ emailVerified: true, message: 'This email address is already verified. You can sign in.' })
      }
      if (!user.emailVerificationTokenExpiresAt
        || user.emailVerificationTokenExpiresAt.getTime() <= Date.now()) {
        clearEmailVerificationToken(user)
        await user.save()
        return res.status(400).json({ message: 'This verification link has expired. Request a new link.' })
      }

      user.emailVerified = true
      clearEmailVerificationToken(user)
      clearOtp(user, 'emailVerification')
      await user.save()
      return res.json({
        emailVerified: true,
        message: 'Your email has been verified. You can now sign in.',
      })
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : ''
    if (!validateEmail(email) || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ message: 'Enter a valid email address and 6-digit code.' })
    }

    const user = await User.findOne({ email }).select('+emailVerificationOtpHash +emailVerificationOtpExpiresAt +emailVerificationOtpAttempts')
    if (!user || user.emailVerified !== false) {
      return res.status(400).json({ message: 'This code is invalid or expired. Request a new one.' })
    }

    const otpError = await checkOtp(user, 'emailVerification', otp)
    if (otpError) return res.status(otpError.status).json({ message: otpError.message })

    user.emailVerified = true
    clearEmailVerificationToken(user)
    clearOtp(user, 'emailVerification')
    await user.save()
    res.json({ token: createToken(user._id, user.tokenVersion), user: publicUser(user) })
  } catch (error) {
    next(error)
  }
}

async function googleLogin(req, res, next) {
  try {
    const credential = typeof req.body?.credential === 'string' ? req.body.credential : ''
    const clientId = process.env.GOOGLE_CLIENT_ID
    if (!clientId) {
      return res.status(503).json({
        message: 'Google sign-in is unavailable because GOOGLE_CLIENT_ID is not configured in backend/.env.',
      })
    }
    if (!credential || credential.length > 8192) {
      return res.status(400).json({ message: 'A valid Google credential is required.' })
    }

    let payload
    try {
      const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: clientId })
      payload = ticket.getPayload()
    } catch {
      return res.status(401).json({ message: 'Google could not verify this sign-in. Please try again.' })
    }
    if (
      !payload?.sub
      || typeof payload.email !== 'string'
      || !payload.email
      || payload.email_verified !== true
    ) {
      return res.status(401).json({ message: 'Use a Google account with a verified email address.' })
    }

    const email = payload.email.trim().toLowerCase()
    const googleName = typeof payload.name === 'string' ? payload.name.trim().slice(0, 80) : ''
    const name = googleName.length >= 2 ? googleName : email.split('@')[0].slice(0, 80)
    let user = await User.findOne({ googleId: payload.sub }).select('+googleId')
    if (user && user.email !== email) {
      const emailOwner = await User.findOne({ email }).select('_id')
      if (emailOwner && emailOwner._id.toString() !== user._id.toString()) {
        return res.status(409).json({ message: 'This Google account email is already linked to another account.' })
      }
      user.email = email
    }

    if (!user) {
      user = await User.findOne({ email }).select('+googleId')
    }
    if (user) {
      if (user.googleId && user.googleId !== payload.sub) {
        return res.status(409).json({ message: 'This email is already linked to a different Google account.' })
      }
      user.googleId = payload.sub
      user.emailVerified = true
      clearOtp(user, 'emailVerification')
      if (!user.name) user.name = name
      if (!user.phone) user.phone = ''
      await user.save()
    } else {
      user = await User.create({
        name: name.length >= 2 ? name : 'Google User',
        email,
        phone: '',
        googleId: payload.sub,
        emailVerified: true,
      })
    }

    res.json({ token: createToken(user._id, user.tokenVersion), user: publicUser(user) })
  } catch (error) {
    next(error)
  }
}

async function mockGoogleLogin(req, res, next) {
  try {
    if (!isMockGoogleAuthEnabled()) {
      return res.status(404).json({ message: 'Local mock sign-in is disabled.' })
    }

    let user = await User.findOne({ googleId: MOCK_GOOGLE_ID }).select('+googleId')
    if (!user) {
      const emailOwner = await User.findOne({ email: MOCK_GOOGLE_EMAIL }).select('+googleId')
      if (emailOwner) {
        return res.status(409).json({
          message: 'The reserved local demo email is already in use by another account.',
        })
      }

      user = await User.create({
        name: MOCK_GOOGLE_NAME,
        email: MOCK_GOOGLE_EMAIL,
        phone: '',
        googleId: MOCK_GOOGLE_ID,
        emailVerified: true,
      })
    }

    res.json({ token: createToken(user._id, user.tokenVersion), user: publicUser(user) })
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        message: 'The local demo account could not be created because its reserved identity already exists.',
      })
    }
    next(error)
  }
}

async function requestPasswordReset(req, res, next) {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    if (!validateEmail(email)) {
      return res.status(400).json({ message: 'Enter a valid email address.' })
    }
    const mailConfigurationIssues = mailer.getMailConfigurationIssues()
    if (mailConfigurationIssues.length) {
      return res.status(503).json({
        message: `Password reset is unavailable. Configure valid SMTP settings in backend/.env: ${mailConfigurationIssues.join(', ')}.`,
      })
    }

    const user = await User.findOne({ email })
      .select('+passwordResetOtpHash +passwordResetOtpExpiresAt +passwordResetOtpAttempts +passwordResetLastSentAt')
    if (user && user.emailVerified !== false) {
      const retryAfterSeconds = resendWaitSeconds(user.passwordResetLastSentAt)
      if (retryAfterSeconds) {
        return res.status(429).json({
          message: `Please wait ${retryAfterSeconds} seconds before requesting another code.`,
          retryAfterSeconds,
        })
      }

      const otp = issueOtp(user, 'passwordReset')
      await user.save()
      try {
        await mailer.sendOtpEmail(user.email, otp, otpFields.passwordReset.purpose)
      } catch (error) {
        console.error('Unable to send password reset code:', error.code || error.name || 'SMTP error')
        return res.status(503).json({ message: 'We could not send the reset code. Check SMTP settings and try again.' })
      }
    }

    res.json({ message: 'If a verified account exists for that email, a password reset code has been sent.' })
  } catch (error) {
    next(error)
  }
}

async function verifyPasswordResetOtp(req, res, next) {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : ''
    if (!validateEmail(email) || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ message: 'Enter a valid email address and 6-digit code.' })
    }

    const user = await User.findOne({ email })
      .select('+passwordResetOtpHash +passwordResetOtpExpiresAt +passwordResetOtpAttempts')
    if (!user || user.emailVerified === false) {
      return res.status(400).json({ message: 'This code is invalid or expired. Request a new one.' })
    }

    const otpError = await checkOtp(user, 'passwordReset', otp)
    if (otpError) return res.status(otpError.status).json({ message: otpError.message })

    const resetToken = crypto.randomBytes(32).toString('hex')
    user.passwordResetTokenHash = crypto.createHash('sha256').update(resetToken).digest('hex')
    user.passwordResetExpires = new Date(Date.now() + PASSWORD_RESET_TTL_MS)
    clearOtp(user, 'passwordReset')
    await user.save()
    res.json({ resetToken })
  } catch (error) {
    next(error)
  }
}

async function resetPassword(req, res, next) {
  try {
    const body = req.body || {}
    const token = typeof body.token === 'string' ? body.token : ''
    const password = typeof body.password === 'string' ? body.password : ''
    const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : ''

    if (!/^[a-f\d]{64}$/i.test(token)) {
      return res.status(400).json({ message: 'This password reset link is invalid or expired. Request a new one.' })
    }
    if (password.length < 8 || password.length > 72) {
      return res.status(400).json({ message: 'Password must be between 8 and 72 characters.' })
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ message: 'Your passwords do not match.' })
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex')
    const user = await User.findOne({
      passwordResetTokenHash: tokenHash,
      passwordResetExpires: { $gt: new Date() },
    }).select('+passwordResetTokenHash +passwordResetExpires')

    if (!user) {
      return res.status(400).json({ message: 'This password reset link is invalid or expired. Request a new one.' })
    }

    user.passwordHash = await bcrypt.hash(password, 12)
    user.passwordResetTokenHash = undefined
    user.passwordResetExpires = undefined
    clearOtp(user, 'passwordReset')
    user.tokenVersion = (user.tokenVersion || 0) + 1
    await user.save()

    res.json({ message: 'Your password has been updated. Sign in with your new password.' })
  } catch (error) {
    next(error)
  }
}

function getCurrentUser(req, res) {
  res.json({ user: publicUser(req.user) })
}

async function logout(req, res, next) {
  try {
    req.user.tokenVersion = (req.user.tokenVersion || 0) + 1
    await req.user.save()
    res.json({ message: 'Signed out successfully.' })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  getCurrentUser,
  googleLogin,
  mockGoogleLogin,
  login,
  logout,
  register,
  resendEmailVerification,
  requestPasswordReset,
  resetPassword,
  verifyEmail,
  verifyPasswordResetOtp,
  validateEmail,
  normalizePhone,
  validateRegistrationInput,
  generateOtp,
  generateVerificationToken,
  hashOtp,
  hashVerificationToken,
  issueOtp,
  issueEmailVerificationToken,
  otpMatches,
  resendWaitSeconds,
}
