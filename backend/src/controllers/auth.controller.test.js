const test = require('node:test')
const assert = require('node:assert/strict')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const User = require('../models/User')
const mailer = require('../config/mailer')
const {
  generateVerificationToken,
  normalizePhone,
  validateEmail,
  validateRegistrationInput,
  generateOtp,
  hashVerificationToken,
  hashOtp,
  issueEmailVerificationToken,
  issueOtp,
  login,
  mockGoogleLogin,
  otpMatches,
  register,
  resendEmailVerification,
  resendWaitSeconds,
  verifyEmail,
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

test('verification tokens are cryptographically random, hashed, and expire after 24 hours', () => {
  const now = new Date('2026-12-04T00:00:00.000Z')
  const user = { _id: 'user-id' }
  const token = issueEmailVerificationToken(user, now)

  assert.match(token, /^[a-f\d]{64}$/)
  assert.equal(user.emailVerificationTokenHash, hashVerificationToken(token))
  assert.notEqual(user.emailVerificationTokenHash, token)
  assert.equal(user.emailVerificationTokenExpiresAt.getTime() - now.getTime(), 24 * 60 * 60 * 1000)
  assert.equal(user.emailVerificationLastSentAt, now)
})

test('registration creates an unverified user and emails a one-time hashed verification link', async (t) => {
  const originalFindOne = User.findOne
  const originalSave = User.prototype.save
  const originalIssues = mailer.getMailConfigurationIssues
  const originalSend = mailer.sendVerificationEmail
  const originalClientUrl = process.env.CLIENT_URL
  let savedUser
  let sentEmail
  User.findOne = () => ({ select: async () => null })
  User.prototype.save = async function save() {
    savedUser = this
    return this
  }
  mailer.getMailConfigurationIssues = () => []
  mailer.sendVerificationEmail = async (...args) => { sentEmail = args }
  process.env.CLIENT_URL = 'http://localhost:5173'
  t.after(() => {
    User.findOne = originalFindOne
    User.prototype.save = originalSave
    mailer.getMailConfigurationIssues = originalIssues
    mailer.sendVerificationEmail = originalSend
    if (originalClientUrl === undefined) delete process.env.CLIENT_URL
    else process.env.CLIENT_URL = originalClientUrl
  })

  const response = createMockResponse()
  await register({ body: validRegistration }, response, (error) => { throw error })

  const verificationUrl = new URL(sentEmail[2])
  const linkParameters = new URLSearchParams(verificationUrl.hash.slice(1))
  const token = linkParameters.get('verify-email')
  assert.equal(response.statusCode, 202)
  assert.equal(response.body.email, validRegistration.email)
  assert.match(response.body.message, /Verification email sent successfully/)
  assert.equal(savedUser.emailVerified, false)
  assert.equal(savedUser.emailVerificationTokenHash, hashVerificationToken(token))
  assert.notEqual(savedUser.emailVerificationTokenHash, token)
  assert.equal(linkParameters.get('email'), validRegistration.email)
  assert.equal(sentEmail[0], validRegistration.email)
})

test('registration explains missing SMTP settings without creating an account', async (t) => {
  const originalFindOne = User.findOne
  const originalIssues = mailer.getMailConfigurationIssues
  const originalSave = User.prototype.save
  let saved = false
  User.findOne = () => ({ select: async () => null })
  User.prototype.save = async function save() { saved = true }
  mailer.getMailConfigurationIssues = () => ['SMTP_HOST', 'SMTP_PASS']
  t.after(() => {
    User.findOne = originalFindOne
    User.prototype.save = originalSave
    mailer.getMailConfigurationIssues = originalIssues
  })

  const response = createMockResponse()
  await register({ body: validRegistration }, response, (error) => { throw error })

  assert.equal(response.statusCode, 503)
  assert.match(response.body.message, /SMTP_HOST, SMTP_PASS/)
  assert.equal(saved, false)
})

test('resending a verification link invalidates the previous token', async (t) => {
  const originalFindOne = User.findOne
  const originalIssues = mailer.getMailConfigurationIssues
  const originalSend = mailer.sendVerificationEmail
  const user = {
    _id: 'user-id',
    name: 'Ruchi Sharma',
    email: validRegistration.email,
    emailVerified: false,
    emailVerificationTokenHash: hashVerificationToken('a'.repeat(64)),
    emailVerificationTokenExpiresAt: new Date(Date.now() + 1000),
    emailVerificationLastSentAt: new Date(Date.now() - 31000),
    async save() {},
  }
  let sentEmail
  User.findOne = () => ({ select: async () => user })
  mailer.getMailConfigurationIssues = () => []
  mailer.sendVerificationEmail = async (...args) => { sentEmail = args }
  t.after(() => {
    User.findOne = originalFindOne
    mailer.getMailConfigurationIssues = originalIssues
    mailer.sendVerificationEmail = originalSend
  })

  const oldHash = user.emailVerificationTokenHash
  const response = createMockResponse()
  await resendEmailVerification({ body: { email: user.email } }, response, (error) => { throw error })

  const parameters = new URLSearchParams(new URL(sentEmail[2]).hash.slice(1))
  const newToken = parameters.get('verify-email')
  assert.equal(response.statusCode, 200)
  assert.notEqual(user.emailVerificationTokenHash, oldHash)
  assert.equal(user.emailVerificationTokenHash, hashVerificationToken(newToken))
})

test('verification resend observes the existing per-account cooldown', async (t) => {
  const originalFindOne = User.findOne
  const originalIssues = mailer.getMailConfigurationIssues
  const originalSend = mailer.sendVerificationEmail
  const user = {
    email: validRegistration.email,
    emailVerified: false,
    emailVerificationLastSentAt: new Date(Date.now() - 1000),
    async save() {},
  }
  let sendCalled = false
  User.findOne = () => ({ select: async () => user })
  mailer.getMailConfigurationIssues = () => []
  mailer.sendVerificationEmail = async () => { sendCalled = true }
  t.after(() => {
    User.findOne = originalFindOne
    mailer.getMailConfigurationIssues = originalIssues
    mailer.sendVerificationEmail = originalSend
  })

  const response = createMockResponse()
  await resendEmailVerification({ body: { email: user.email } }, response, (error) => { throw error })

  assert.equal(response.statusCode, 429)
  assert.ok(response.body.retryAfterSeconds > 0)
  assert.equal(sendCalled, false)
})

test('verifying a valid link marks the account verified and consumes the token', async (t) => {
  const originalFindOne = User.findOne
  const token = generateVerificationToken()
  const user = {
    _id: 'user-id',
    email: validRegistration.email,
    phone: validRegistration.phone,
    name: validRegistration.name,
    emailVerified: false,
    tokenVersion: 0,
    emailVerificationTokenHash: hashVerificationToken(token),
    emailVerificationTokenExpiresAt: new Date(Date.now() + 60_000),
    async save() {},
  }
  User.findOne = (query) => {
    assert.equal(query.emailVerificationTokenHash, hashVerificationToken(token))
    return {
      select: async () => (
        user.emailVerificationTokenHash === query.emailVerificationTokenHash ? user : null
      ),
    }
  }
  t.after(() => { User.findOne = originalFindOne })

  const response = createMockResponse()
  await verifyEmail({ body: { token } }, response, (error) => { throw error })

  assert.equal(response.statusCode, 200)
  assert.equal(user.emailVerified, true)
  assert.equal(user.emailVerificationTokenHash, undefined)
  assert.equal(user.emailVerificationTokenExpiresAt, undefined)
  assert.equal(response.body.emailVerified, true)
  assert.equal(response.body.token, undefined)

  const replayResponse = createMockResponse()
  await verifyEmail({ body: { token } }, replayResponse, (error) => { throw error })
  assert.equal(replayResponse.statusCode, 400)
  assert.match(replayResponse.body.message, /already used/)
})

test('expired verification links are rejected and consumed', async (t) => {
  const originalFindOne = User.findOne
  const token = generateVerificationToken()
  const user = {
    emailVerified: false,
    emailVerificationTokenHash: hashVerificationToken(token),
    emailVerificationTokenExpiresAt: new Date(Date.now() - 1),
    async save() {},
  }
  User.findOne = () => ({ select: async () => user })
  t.after(() => { User.findOne = originalFindOne })

  const response = createMockResponse()
  await verifyEmail({ body: { token } }, response, (error) => { throw error })

  assert.equal(response.statusCode, 400)
  assert.match(response.body.message, /expired/)
  assert.equal(user.emailVerificationTokenHash, undefined)
})

test('verified users can sign in after following the verification link', async (t) => {
  const originalFindOne = User.findOne
  const originalJwtSecret = process.env.JWT_SECRET
  const password = validRegistration.password
  const user = {
    _id: '507f1f77bcf86cd799439011',
    name: validRegistration.name,
    email: validRegistration.email,
    phone: validRegistration.phone,
    emailVerified: true,
    tokenVersion: 0,
    passwordHash: await bcrypt.hash(password, 4),
  }
  process.env.JWT_SECRET = 'test-jwt-secret-for-verified-account'
  User.findOne = () => ({ select: async () => user })
  t.after(() => {
    User.findOne = originalFindOne
    if (originalJwtSecret === undefined) delete process.env.JWT_SECRET
    else process.env.JWT_SECRET = originalJwtSecret
  })

  const response = createMockResponse()
  await login({ body: { email: user.email, password } }, response, (error) => { throw error })

  assert.equal(response.statusCode, 200)
  assert.equal(jwt.verify(response.body.token, process.env.JWT_SECRET).sub, user._id)
  assert.equal(response.body.user.email, user.email)
})

test('unverified accounts cannot sign in', async (t) => {
  const originalFindOne = User.findOne
  const user = {
    email: validRegistration.email,
    emailVerified: false,
    emailVerificationLastSentAt: new Date(),
    passwordHash: await bcrypt.hash(validRegistration.password, 4),
  }
  User.findOne = () => ({ select: async () => user })
  t.after(() => { User.findOne = originalFindOne })

  const response = createMockResponse()
  await login({
    body: { email: user.email, password: validRegistration.password },
  }, response, (error) => { throw error })

  assert.equal(response.statusCode, 403)
  assert.equal(response.body.verificationRequired, true)
  assert.equal(response.body.token, undefined)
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
