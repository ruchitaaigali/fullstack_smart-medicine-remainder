const test = require('node:test')
const assert = require('node:assert/strict')
const { isMockGoogleAuthEnabled } = require('./googleAuth')

test('enables mock Google sign-in only when explicitly opted in without a Google client ID', () => {
  assert.equal(isMockGoogleAuthEnabled({
    NODE_ENV: 'development',
    MOCK_GOOGLE_AUTH: 'true',
  }), true)
  assert.equal(isMockGoogleAuthEnabled({
    NODE_ENV: 'development',
    MOCK_GOOGLE_AUTH: 'true',
    GOOGLE_CLIENT_ID: 'real-client-id',
  }), false)
  assert.equal(isMockGoogleAuthEnabled({
    NODE_ENV: 'development',
    MOCK_GOOGLE_AUTH: 'false',
  }), false)
})

test('never enables mock Google sign-in in production', () => {
  assert.equal(isMockGoogleAuthEnabled({
    NODE_ENV: 'production',
    MOCK_GOOGLE_AUTH: 'true',
  }), false)
})
