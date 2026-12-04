const test = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')
const User = require('../models/User')
const {
  normalizePhone,
  validateEmail,
  validateRegistrationInput,
  generateOtp,
  hashOtp,
  issueOtp,
  mockGoogleLogin,
  otpMatches,
  resendWaitSeconds,
} = require('./auth.controller')

const validRegistration = {
  name: 'Ruchi Sharma',
  email: 'ruchi@example.com',
  phone: '+919876543210',
  password: 'secure-password',
  confirmPassword: 'secure-password',
}

test('accepts a complete registration with an international phone number', () => {
  assert.equal(validateRegistrationInput(validRegistration), null)
})

test('normalizes common phone formatting before validation', () => {
  assert.equal(normalizePhone('+91 (98765) 43210'), '+919876543210')
  assert.equal(validateRegistrationInput({
    ...validRegistration,
    phone: normalizePhone('+91 (98765) 43210'),
  }), null)
})

test('rejects invalid email, phone, and mismatched confirmation', () => {
  assert.equal(validateEmail('not-an-email'), false)
  assert.match(validateRegistrationInput({ ...validRegistration, phone: '12' }), /valid phone number/)
  assert.match(validateRegistrationInput({ ...validRegistration, confirmPassword: 'different-password' }), /do not match/)
})

test('rejects names and passwords outside the accepted bounds', () => {
  assert.match(validateRegistrationInput({ ...validRegistration, name: 'R' }), /Name must/)
  assert.match(validateRegistrationInput({ ...validRegistration, password: 'short' }), /Password must/)
})

test('generates six-digit OTPs and only matches the same account, purpose, and code', () => {
  const otp = generateOtp()
  const secret = 'a-test-secret-that-is-long-enough'
  const hash = hashOtp(otp, 'user-id', 'email verification', secret)
  const wrongOtp = otp === '000000' ? '000001' : '000000'

  assert.match(otp, /^\d{6}$/)
  assert.equal(otpMatches(hash, otp, 'user-id', 'email verification', secret), true)
  assert.equal(otpMatches(hash, otp, 'another-user', 'email verification', secret), false)
  assert.equal(otpMatches(hash, otp, 'user-id', 'password reset', secret), false)
  assert.equal(otpMatches(hash, wrongOtp, 'user-id', 'email verification', secret), false)
})

test('stores an OTP hash that expires exactly five minutes after it is issued', () => {
  const secret = 'a-test-secret-that-is-long-enough'
  const now = new Date('2026-12-04T00:00:00.000Z')
  const user = { _id: 'user-id' }
  const otp = issueOtp(user, 'emailVerification', secret, now)

  assert.equal(user.emailVerificationOtpExpiresAt.getTime() - now.getTime(), 5 * 60 * 1000)
  assert.equal(user.emailVerificationOtpHash, hashOtp(otp, user._id, 'email verification', secret))
  assert.equal(user.emailVerificationOtpAttempts, 0)
})

test('enforces the OTP resend cooldown from the last send time', () => {
  const now = Date.now()

  assert.equal(resendWaitSeconds(null, now), 0)
  assert.equal(resendWaitSeconds(new Date(now - 10000), now), 20)
  assert.equal(resendWaitSeconds(new Date(now - 29999), now), 1)
  assert.equal(resendWaitSeconds(new Date(now - 31000), now), 0)
})

test('mock Google login creates only the reserved local demo identity and returns an app token', async (t) => {
  const previousEnv = {
    NODE_ENV: process.env.NODE_ENV,
    MOCK_GOOGLE_AUTH: process.env.MOCK_GOOGLE_AUTH,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    JWT_SECRET: process.env.JWT_SECRET,
  }
  const originalFindOne = User.findOne
  const originalCreate = User.create
  process.env.NODE_ENV = 'test'
  process.env.MOCK_GOOGLE_AUTH = 'true'
  delete process.env.GOOGLE_CLIENT_ID
  process.env.JWT_SECRET = 'test-jwt-secret-for-mock-google-login'
  t.after(() => {
    User.findOne = originalFindOne
    User.create = originalCreate
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  const id = '507f1f77bcf86cd799439011'
  let createdUser
  User.findOne = () => ({ select: async () => null })
  User.create = async (attributes) => {
    createdUser = { _id: id, tokenVersion: 0, ...attributes }
    return createdUser
  }
  const response = createMockResponse()

  await mockGoogleLogin({
    body: { email: 'victim@gmail.com', name: 'Victim' },
  }, response, (error) => { throw error })

  assert.equal(response.statusCode, 200)
  assert.equal(createdUser.email, 'mock-google-local@example.test')
  assert.equal(createdUser.name, 'Local Demo User')
  assert.equal(createdUser.googleId, 'mock-google-local')
  assert.equal(response.body.user.email, createdUser.email)
  assert.equal(jwt.verify(response.body.token, process.env.JWT_SECRET).sub, id)
})

test('mock Google login will not link the reserved demo email to an existing account', async (t) => {
  const previousEnv = {
    NODE_ENV: process.env.NODE_ENV,
    MOCK_GOOGLE_AUTH: process.env.MOCK_GOOGLE_AUTH,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  }
  const originalFindOne = User.findOne
  const originalCreate = User.create
  process.env.NODE_ENV = 'test'
  process.env.MOCK_GOOGLE_AUTH = 'true'
  delete process.env.GOOGLE_CLIENT_ID
  t.after(() => {
    User.findOne = originalFindOne
    User.create = originalCreate
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  let lookupCount = 0
  let createCalled = false
  User.findOne = () => ({
    select: async () => {
      lookupCount += 1
      return lookupCount === 1 ? null : { _id: 'existing-account' }
    },
  })
  User.create = async () => { createCalled = true }
  const response = createMockResponse()

  await mockGoogleLogin({ body: {} }, response, (error) => { throw error })

  assert.equal(response.statusCode, 409)
  assert.equal(createCalled, false)
})

function createMockResponse() {
  return {
    statusCode: 200,
    body: null,
    status(statusCode) {
      this.statusCode = statusCode
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
}
