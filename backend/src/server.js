require('dotenv').config()

const app = require('./app')
const mongoose = require('mongoose')
const { connectDatabase } = require('./config/database')
const { isMockGoogleAuthEnabled } = require('./config/googleAuth')
const mailer = require('./config/mailer')

const port = Number(process.env.PORT) || 5000

async function startServer() {
  if (
    !process.env.JWT_SECRET
    || process.env.JWT_SECRET.length < 32
    || process.env.JWT_SECRET.startsWith('replace-with-')
  ) {
    throw new Error('Set a random JWT_SECRET of at least 32 characters in backend/.env.')
  }

  const onListening = () => {
    console.log(`Smart Medicine Reminder API listening on http://localhost:${port}`)
    if (isMockGoogleAuthEnabled()) {
      console.log('Local mock Google sign-in is enabled; API is bound to 127.0.0.1 only.')
    }
  }
  const server = isMockGoogleAuthEnabled()
    ? app.listen(port, '127.0.0.1', onListening)
    : app.listen(port, onListening)

  const mailConfigurationIssues = mailer.getMailConfigurationIssues()
  if (mailConfigurationIssues.length) {
    console.warn(`Email delivery is not configured. Set these backend/.env values: ${mailConfigurationIssues.join(', ')}.`)
  } else {
    mailer.verifySmtpConnection()
      .then(() => console.log('SMTP connection verified successfully.'))
      .catch((error) => {
        console.error(`SMTP verification failed (${error.code || error.name || 'connection error'}). Check the Gmail SMTP host, port, TLS setting, and App Password.`)
      })
  }

  if (process.env.MONGODB_URI) {
    connectDatabase().catch((error) => {
      console.error('Unable to connect to MongoDB:', error.message)
    })
  } else {
    console.warn('MONGODB_URI is not set. Start the API with database status: not_configured.')
  }

  function shutdown() {
    server.close(async () => {
      await mongoose.disconnect()
      process.exit(0)
    })
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

startServer().catch((error) => {
  console.error('Unable to start the API:', error.message)
  process.exitCode = 1
})
