const jwt = require('jsonwebtoken')
const asyncHandler = require('./asyncHandler')
const requireDatabase = require('./requireDatabase')
const User = require('../models/User')

module.exports = asyncHandler(async (req, res, next) => {
  if (requireDatabase(req, res, () => {}) === false) return

  const authorization = req.get('authorization') || ''
  const [scheme, token] = authorization.split(' ')

  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ message: 'Sign in to continue.' })
  }

  let payload
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET)
  } catch {
    return res.status(401).json({ message: 'Your session is invalid or has expired. Sign in again.' })
  }

  const user = await User.findById(payload.sub).select('_id name email phone tokenVersion emailVerified')
  if (!user) {
    return res.status(401).json({ message: 'Your account is no longer available. Sign in again.' })
  }
  if (user.emailVerified === false) {
    return res.status(403).json({ message: 'Verify your email address before accessing your account.' })
  }
  if ((payload.tokenVersion || 0) !== user.tokenVersion) {
    return res.status(401).json({ message: 'Your session has expired. Sign in again.' })
  }

  req.user = user
  next()
})
