const nodemailer = require('nodemailer')

const mailFromPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function getMailConfigurationIssues(env = process.env) {
  const issues = []
  const port = Number(env.SMTP_PORT)
  const secure = typeof env.SMTP_SECURE === 'string' ? env.SMTP_SECURE.trim().toLowerCase() : ''
  const from = (env.EMAIL_FROM || env.MAIL_FROM || '').trim()

  if (!env.SMTP_HOST?.trim()) issues.push('SMTP_HOST')
  if (!Number.isInteger(port) || port < 1 || port > 65535) issues.push('SMTP_PORT')
  if (!env.SMTP_USER?.trim()) issues.push('SMTP_USER')
  if (!(env.SMTP_PASS || env.SMTP_PASSWORD || '').trim()) issues.push('SMTP_PASS')
  if (secure && secure !== 'true' && secure !== 'false') issues.push('SMTP_SECURE')
  if (from && !mailFromPattern.test(from)) issues.push('EMAIL_FROM')

  return issues
}

function getMailConfiguration(env = process.env) {
  if (getMailConfigurationIssues(env).length) return null

  const port = Number(env.SMTP_PORT)
  const secure = typeof env.SMTP_SECURE === 'string' ? env.SMTP_SECURE.trim().toLowerCase() : ''

  return {
    host: env.SMTP_HOST.trim(),
    port,
    secure: secure ? secure === 'true' : port === 465,
    user: env.SMTP_USER.trim(),
    password: (env.SMTP_PASS || env.SMTP_PASSWORD).trim(),
    from: (env.EMAIL_FROM || env.MAIL_FROM || env.SMTP_USER).trim(),
  }
}

function isMailConfigured() {
  return getMailConfiguration() !== null
}

function createTransporter(config) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: config.port === 587 && !config.secure,
    auth: { user: config.user, pass: config.password },
  })
}

async function verifySmtpConnection(env = process.env) {
  const config = getMailConfiguration(env)
  if (!config) {
    const issues = getMailConfigurationIssues(env)
    throw new Error(`Invalid SMTP configuration: ${issues.join(', ')}`)
  }

  const transporter = createTransporter(config)
  try {
    await transporter.verify()
  } finally {
    transporter.close()
  }
}

function fromHeader(config) {
  return { name: 'Smart Medicine Reminder', address: config.from }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character])
}

async function sendVerificationEmail(to, name, verificationUrl) {
  const config = getMailConfiguration()
  if (!config) {
    throw new Error('Email delivery is not configured.')
  }

  const safeName = escapeHtml(name || 'there')
  const safeUrl = escapeHtml(verificationUrl)
  const transporter = createTransporter(config)

  try {
    await transporter.sendMail({
      from: fromHeader(config),
      to,
      subject: 'Verify Your Smart Medicine Reminder Account',
      text: `Hello ${name || 'there'},\n\nWelcome to Smart Medicine Reminder. Verify your email address using this secure link:\n\n${verificationUrl}\n\nThis link expires in 24 hours. If you did not create an account, you can ignore this email.`,
      html: `<!doctype html><html><body style="margin:0;background:#f3f7fb;font-family:Arial,sans-serif;color:#20334b"><div style="max-width:560px;margin:32px auto;padding:0 16px"><div style="overflow:hidden;background:#fff;border:1px solid #e4edf5;border-radius:20px;box-shadow:0 16px 42px rgba(32,64,96,.1)"><div style="padding:28px 32px;background:linear-gradient(135deg,#173b5b,#267c91);color:#fff"><div style="font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase">Smart Medicine Reminder</div><h1 style="margin:14px 0 0;font-size:25px;line-height:1.25">Care that keeps you in rhythm</h1></div><div style="padding:32px"><p style="margin:0 0 14px;font-size:16px">Hello ${safeName},</p><p style="margin:0 0 24px;color:#5f7185;font-size:15px;line-height:1.7">Welcome to Smart Medicine Reminder. Confirm your email address to secure your account and continue.</p><p style="margin:0 0 28px;text-align:center"><a href="${safeUrl}" style="display:inline-block;padding:14px 26px;border-radius:10px;background:#258a92;color:#fff;text-decoration:none;font-size:15px;font-weight:700">Verify Email</a></p><p style="margin:0 0 8px;color:#687b90;font-size:13px;line-height:1.6">This secure link expires in <strong>24 hours</strong> and can only be used once.</p><p style="margin:0;color:#687b90;font-size:13px;line-height:1.6">If the button does not work, copy and paste this link into your browser:</p><p style="overflow-wrap:anywhere;font-size:12px;line-height:1.6"><a href="${safeUrl}" style="color:#247f91">${safeUrl}</a></p><hr style="margin:24px 0;border:0;border-top:1px solid #e8eef4"><p style="margin:0;color:#8492a2;font-size:12px;line-height:1.6">If you did not create a Smart Medicine Reminder account, you can safely ignore this message.</p></div></div><p style="margin:18px 0;text-align:center;color:#8a99a8;font-size:11px">A more mindful medicine routine, one day at a time.</p></div></body></html>`,
    })
  } finally {
    transporter.close()
  }
}

async function sendPasswordResetEmail(to, resetUrl) {
  const config = getMailConfiguration()
  if (!config) {
    throw new Error('Email delivery is not configured.')
  }

  const safeUrl = escapeHtml(resetUrl)
  const transporter = createTransporter(config)
  try {
    await transporter.sendMail({
      from: fromHeader(config),
      to,
      subject: 'Reset your Medinest password',
      text: `Use this secure link to reset your Medinest password. It expires in 15 minutes:\n\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
      html: `<p>Use this secure link to reset your Medinest password. It expires in 15 minutes:</p><p><a href="${safeUrl}">Reset password</a></p><p>If you did not request this, you can ignore this email.</p>`,
    })
  } finally {
    transporter.close()
  }
}

async function sendOtpEmail(to, otp, purpose) {
  const config = getMailConfiguration()
  if (!config) {
    throw new Error('Email delivery is not configured.')
  }

  const isVerification = purpose === 'email verification'
  const subject = isVerification ? 'Verify your Medinest email' : 'Reset your Medinest password'
  const action = isVerification ? 'verify your email address' : 'reset your password'
  const transporter = createTransporter(config)
  try {
    await transporter.sendMail({
      from: fromHeader(config),
      to,
      subject,
      text: `Use this one-time code to ${action}: ${otp}\n\nIt expires in 5 minutes. If you did not request this, you can ignore this email.`,
      html: `<p>Use this one-time code to ${action}:</p><p style="font-size:32px;font-weight:700;letter-spacing:8px">${otp}</p><p>It expires in 5 minutes. If you did not request this, you can ignore this email.</p>`,
    })
  } finally {
    transporter.close()
  }
}

module.exports = {
  getMailConfiguration,
  getMailConfigurationIssues,
  isMailConfigured,
  sendOtpEmail,
  sendPasswordResetEmail,
  sendVerificationEmail,
  verifySmtpConnection,
}
