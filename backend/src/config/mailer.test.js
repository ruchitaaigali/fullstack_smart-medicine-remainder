const test = require('node:test')
const assert = require('node:assert/strict')
const nodemailer = require('nodemailer')
const {
  getMailConfiguration,
  getMailConfigurationIssues,
  sendVerificationEmail,
  verifySmtpConnection,
} = require('./mailer')

const validEnvironment = {
  SMTP_HOST: 'smtp.gmail.com',
  SMTP_PORT: '587',
  SMTP_SECURE: 'false',
  SMTP_USER: 'care@example.com',
  SMTP_PASS: 'test-app-password',
  EMAIL_FROM: 'care@example.com',
}

test('loads Gmail SMTP settings from the supported environment variables', () => {
  assert.deepEqual(getMailConfiguration(validEnvironment), {
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    user: 'care@example.com',
    password: 'test-app-password',
    from: 'care@example.com',
  })
  assert.deepEqual(getMailConfigurationIssues(validEnvironment), [])
})

test('supports the legacy SMTP password and sender variable names', () => {
  const config = getMailConfiguration({
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '465',
    SMTP_USER: 'care@example.com',
    SMTP_PASSWORD: 'legacy-test-password',
    MAIL_FROM: 'care@example.com',
  })

  assert.equal(config.secure, true)
  assert.equal(config.password, 'legacy-test-password')
  assert.equal(config.from, 'care@example.com')
})

test('reports missing and invalid SMTP settings without returning credential values', () => {
  const issues = getMailConfigurationIssues({
    SMTP_HOST: '',
    SMTP_PORT: '70000',
    SMTP_USER: '',
    SMTP_PASS: '',
    SMTP_SECURE: 'maybe',
    EMAIL_FROM: 'not-an-email',
  })

  assert.deepEqual(issues, ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_SECURE', 'EMAIL_FROM'])
  assert.equal(getMailConfiguration({
    SMTP_HOST: '',
    SMTP_PORT: '587',
    SMTP_USER: 'care@example.com',
    SMTP_PASS: 'secret',
  }), null)
})

test('verifies the configured transporter and closes it after verification', async (t) => {
  const originalCreateTransport = nodemailer.createTransport
  let verified = false
  let closed = false
  nodemailer.createTransport = () => ({
    async verify() {
      verified = true
    },
    close() {
      closed = true
    },
  })
  t.after(() => { nodemailer.createTransport = originalCreateTransport })

  await verifySmtpConnection(validEnvironment)

  assert.equal(verified, true)
  assert.equal(closed, true)
})

test('closes the transporter and surfaces SMTP verification failures', async (t) => {
  const originalCreateTransport = nodemailer.createTransport
  let closed = false
  nodemailer.createTransport = () => ({
    async verify() {
      const error = new Error('SMTP authentication failed')
      error.code = 'EAUTH'
      throw error
    },
    close() {
      closed = true
    },
  })
  t.after(() => { nodemailer.createTransport = originalCreateTransport })

  await assert.rejects(verifySmtpConnection(validEnvironment), /SMTP authentication failed/)
  assert.equal(closed, true)
})

test('sends an escaped branded verification email with the expiration and secure link', async (t) => {
  const originalCreateTransport = nodemailer.createTransport
  const originalEnvironment = Object.fromEntries(
    Object.keys(validEnvironment).map((key) => [key, process.env[key]]),
  )
  let message
  let closed = false
  Object.assign(process.env, validEnvironment)
  nodemailer.createTransport = () => ({
    async sendMail(mail) {
      message = mail
    },
    close() {
      closed = true
    },
  })
  t.after(() => {
    nodemailer.createTransport = originalCreateTransport
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  await sendVerificationEmail(
    'person@example.com',
    '<Patient>',
    'http://localhost:5173/#verify-email=secure-token',
  )

  assert.equal(message.subject, 'Verify Your Smart Medicine Reminder Account')
  assert.equal(message.to, 'person@example.com')
  assert.match(message.html, /Smart Medicine Reminder/)
  assert.match(message.html, /Verify Email/)
  assert.match(message.html, /&lt;Patient&gt;/)
  assert.match(message.html, /24 hours/)
  assert.match(message.text, /secure-token/)
  assert.equal(message.from.address, validEnvironment.EMAIL_FROM)
  assert.equal(closed, true)
})
