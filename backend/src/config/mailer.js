const nodemailer = require('nodemailer')

function getMailConfiguration() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD } = process.env
  const port = Number(SMTP_PORT)

  if (
    !SMTP_HOST
    || !SMTP_USER
    || !SMTP_PASSWORD
    || !Number.isInteger(port)
    || port < 1
    || port > 65535
  ) {
    return null
  }

  return {
    host: SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE
      ? process.env.SMTP_SECURE === 'true'
      : port === 465,
    user: SMTP_USER,
    password: SMTP_PASSWORD,
    from: process.env.MAIL_FROM || SMTP_USER,
  }
}

function isMailConfigured() {
  return Boolean(getMailConfiguration())
}

async function sendPasswordResetEmail(to, resetUrl) {
  const config = getMailConfiguration()
  if (!config) {
    throw new Error('Email delivery is not configured.')
  }

  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.password },
  })

  await transporter.sendMail({
    from: config.from,
    to,
    subject: 'Reset your Medinest password',
    text: `Use this secure link to reset your Medinest password. It expires in 15 minutes:\n\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
    html: `<p>Use this secure link to reset your Medinest password. It expires in 15 minutes:</p><p><a href="${resetUrl}">Reset password</a></p><p>If you did not request this, you can ignore this email.</p>`,
  })
}

async function sendOtpEmail(to, otp, purpose) {
  const config = getMailConfiguration()
  if (!config) {
    throw new Error('Email delivery is not configured.')
  }

  const isVerification = purpose === 'email verification'
  const subject = isVerification ? 'Verify your Medinest email' : 'Reset your Medinest password'
  const action = isVerification ? 'verify your email address' : 'reset your password'
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.password },
  })

  await transporter.sendMail({
    from: config.from,
    to,
    subject,
    text: `Use this one-time code to ${action}: ${otp}\n\nIt expires in 5 minutes. If you did not request this, you can ignore this email.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:28px;color:#243750"><h2 style="margin:0 0 12px;color:#287f9a">Medinest</h2><p>Use this one-time code to ${action}:</p><p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:24px 0;color:#243750">${otp}</p><p>This code expires in 5 minutes. If you did not request it, you can ignore this email.</p></div>`,
  })
}

module.exports = { isMailConfigured, sendPasswordResetEmail, sendOtpEmail }
