const test = require('node:test')
const assert = require('node:assert/strict')
const mongoose = require('mongoose')
const { connectDatabase } = require('./database')

test('database connection retries temporary failures until it connects', async (t) => {
  const originalUri = process.env.MONGODB_URI
  const originalConnect = mongoose.connect
  let attempts = 0

  process.env.MONGODB_URI = 'mongodb://127.0.0.1/test'
  mongoose.connect = async () => {
    attempts += 1
    if (attempts === 1) {
      throw Object.assign(new Error('temporary network failure'), {
        name: 'MongooseServerSelectionError',
      })
    }
    return mongoose
  }

  t.after(() => {
    mongoose.connect = originalConnect
    if (originalUri === undefined) delete process.env.MONGODB_URI
    else process.env.MONGODB_URI = originalUri
  })

  assert.equal(await connectDatabase(), true)
  assert.equal(attempts, 2)
})

test('database connection does not retry rejected credentials', async (t) => {
  const originalUri = process.env.MONGODB_URI
  const originalConnect = mongoose.connect
  let attempts = 0

  process.env.MONGODB_URI = 'mongodb+srv://user:password@example.mongodb.net/test'
  mongoose.connect = async () => {
    attempts += 1
    throw Object.assign(new Error('bad auth: authentication failed'), {
      code: 8000,
      name: 'MongoServerError',
    })
  }

  t.after(() => {
    mongoose.connect = originalConnect
    if (originalUri === undefined) delete process.env.MONGODB_URI
    else process.env.MONGODB_URI = originalUri
  })

  await assert.rejects(connectDatabase(), /Check MONGODB_URI and the Atlas database username\/password/)
  assert.equal(attempts, 1)
})
