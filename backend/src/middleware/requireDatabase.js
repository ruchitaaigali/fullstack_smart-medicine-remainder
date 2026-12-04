const mongoose = require('mongoose')

module.exports = function requireDatabase(req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    res.status(503).json({
      message: "Database is not connected. Ensure MONGODB_URI starts with mongodb:// or mongodb+srv:// and is valid; if using MongoDB Atlas, allowlist this machine's IP in Network Access, then restart the API.",
    })
    return false
  }

  next()
  return true
}
