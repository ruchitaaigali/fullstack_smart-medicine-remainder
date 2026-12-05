const mongoose = require('mongoose')

const SERVER_SELECTION_TIMEOUT_MS = 5000
const INITIAL_RETRY_DELAY_MS = 1000
const MAX_RETRY_DELAY_MS = 30000

function isConfigurationError(error) {
  const message = typeof error.message === 'string' ? error.message : ''

  return error.name === 'MongoParseError'
    || error.name === 'MongoInvalidArgumentError'
    || error.code === 18
    || error.code === 8000
    || /bad auth|authentication failed/i.test(message)
}

async function connectDatabase() {
  const uri = process.env.MONGODB_URI

  if (!uri) {
    return false
  }

  let attempt = 0

  while (true) {
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS })
      console.log('Connected to MongoDB.')
      return true
    } catch (error) {
      if (isConfigurationError(error)) {
        throw new Error(
          'MongoDB rejected the connection. Check MONGODB_URI and the Atlas database username/password; URL-encode special characters in credentials.',
          { cause: error },
        )
      }

      attempt += 1
      const delay = Math.min(
        INITIAL_RETRY_DELAY_MS * (2 ** Math.min(attempt - 1, 5)),
        MAX_RETRY_DELAY_MS,
      )

      console.error(
        `Unable to connect to MongoDB (attempt ${attempt}): ${error.message}. Retrying in ${delay / 1000}s.`,
      )
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
}

function getDatabaseStatus() {
  if (!process.env.MONGODB_URI) {
    return 'not_configured'
  }

  return mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'
}

module.exports = { connectDatabase, getDatabaseStatus }
