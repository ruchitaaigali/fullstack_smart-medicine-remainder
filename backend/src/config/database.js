const mongoose = require('mongoose')

async function connectDatabase() {
  const uri = process.env.MONGODB_URI

  if (!uri) {
    return false
  }

  await mongoose.connect(uri)
  console.log('Connected to MongoDB.')
  return true
}

function getDatabaseStatus() {
  if (!process.env.MONGODB_URI) {
    return 'not_configured'
  }

  return mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'
}

module.exports = { connectDatabase, getDatabaseStatus }
