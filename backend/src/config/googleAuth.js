function isMockGoogleAuthEnabled(env = process.env) {
  return env.NODE_ENV !== 'production'
    && env.MOCK_GOOGLE_AUTH === 'true'
    && !env.GOOGLE_CLIENT_ID?.trim()
}

module.exports = { isMockGoogleAuthEnabled }
