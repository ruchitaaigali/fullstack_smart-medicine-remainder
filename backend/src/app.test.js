const test = require('node:test')
const assert = require('node:assert/strict')
const app = require('./app')

test('root route confirms the backend is running', async (t) => {
  const server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))

  const { port } = server.address()
  const response = await fetch(`http://127.0.0.1:${port}/`)
  const body = await response.json()

  assert.equal(response.status, 200)
  assert.deepEqual(body, {
    success: true,
    message: 'Smart Medicine Reminder Backend is Running!',
  })
})

test('API root lists available endpoints', async (t) => {
  const server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))

  const { port } = server.address()
  const response = await fetch(`http://127.0.0.1:${port}/api/`)
  const body = await response.json()

  assert.equal(response.status, 200)
  assert.equal(body.service, 'smart-medicine-reminder-api')
  assert.equal(body.endpoints.medicines, 'GET /api/medicines (requires a Bearer token)')
  assert.equal(body.endpoints.verifyEmail, 'POST /api/auth/verify-email')
  assert.equal(body.endpoints.resendEmailVerification, 'POST /api/auth/resend-verification')
})

test('email verification uses the documented API paths without duplicate legacy routes', async (t) => {
  const server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))

  const { port } = server.address()
  const verifyResponse = await fetch(`http://127.0.0.1:${port}/api/auth/verify-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'a'.repeat(64) }),
  })
  const resendResponse = await fetch(`http://127.0.0.1:${port}/api/auth/resend-verification`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'person@example.com' }),
  })
  const legacyResponse = await fetch(`http://127.0.0.1:${port}/api/auth/email/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'a'.repeat(64) }),
  })

  assert.equal(verifyResponse.status, 503)
  assert.equal(resendResponse.status, 503)
  assert.equal(legacyResponse.status, 404)
})

test('database-backed endpoints return a clear service-unavailable response without MongoDB', async (t) => {
  const server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))

  const { port } = server.address()
  const response = await fetch(`http://127.0.0.1:${port}/api/medicines`)
  const body = await response.json()

  assert.equal(response.status, 503)
  assert.match(body.message, /Database is not connected/)
})

test('account registration explains when MongoDB is disconnected', async (t) => {
  const server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))

  const { port } = server.address()
  const response = await fetch(`http://127.0.0.1:${port}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Ruchi', email: 'ruchi@example.com', password: 'password123' }),
  })
  const body = await response.json()

  assert.equal(response.status, 503)
  assert.match(body.message, /allowlist this machine's IP in Network Access, then restart the API/)
})

test('mock Google sign-in is disabled in production even when explicitly enabled', async (t) => {
  const originalNodeEnv = process.env.NODE_ENV
  const originalMockSetting = process.env.MOCK_GOOGLE_AUTH
  process.env.NODE_ENV = 'production'
  process.env.MOCK_GOOGLE_AUTH = 'true'

  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  t.after(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = originalNodeEnv
    if (originalMockSetting === undefined) delete process.env.MOCK_GOOGLE_AUTH
    else process.env.MOCK_GOOGLE_AUTH = originalMockSetting
  })

  const { port } = server.address()
  const response = await fetch(`http://127.0.0.1:${port}/api/auth/google/mock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'someone@example.com', name: 'Someone Else' }),
  })
  const body = await response.json()

  assert.equal(response.status, 404)
  assert.match(body.message, /disabled/)
})
