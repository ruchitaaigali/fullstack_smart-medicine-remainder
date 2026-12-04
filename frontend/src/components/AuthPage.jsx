import { useEffect, useRef, useState } from 'react'
import {
  googleSignIn,
  mockGoogleSignIn,
  loginAccount,
  registerAccount,
  resendEmailVerification,
  requestPasswordReset,
  resetPassword,
  verifyEmailOtp,
  verifyPasswordResetOtp,
} from '../services/api.js'
import Icon from './Icon.jsx'
import './AuthPage.css'

let googleIdentityPromise

function loadGoogleIdentity() {
  if (window.google?.accounts?.id) {
    return Promise.resolve(window.google.accounts.id)
  }
  if (!googleIdentityPromise) {
    googleIdentityPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://accounts.google.com/gsi/client'
      script.async = true
      script.defer = true
      script.onload = () => {
        if (window.google?.accounts?.id) resolve(window.google.accounts.id)
        else reject(new Error('Google Sign-In could not be initialized.'))
      }
      script.onerror = () => {
        googleIdentityPromise = null
        reject(new Error('Google Sign-In could not load. Check your internet connection and try again.'))
      }
      document.head.appendChild(script)
    })
  }
  return googleIdentityPromise
}

function getResetToken() {
  return new URLSearchParams(window.location.search).get('resetToken') || ''
}

function AuthPage({ onAuthenticated, initialError }) {
  const resetToken = getResetToken()
  const [mode, setMode] = useState(resetToken ? 'reset' : 'login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [otp, setOtp] = useState('')
  const [passwordResetToken, setPasswordResetToken] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(false)
  const [error, setError] = useState(initialError || '')
  const [success, setSuccess] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [resendSeconds, setResendSeconds] = useState(0)
  const googleButtonRef = useRef(null)
  const googleHandlerRef = useRef(null)
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
  const isRegister = mode === 'register'
  const isLogin = mode === 'login'
  const isEmailVerification = mode === 'verifyEmail'
  const isPasswordResetOtp = mode === 'verifyResetOtp'
  const isOtpStep = isEmailVerification || isPasswordResetOtp
  const isGoogleVisible = isLogin || isRegister

  useEffect(() => {
    if (!resendSeconds) return undefined
    const timer = window.setTimeout(() => {
      setResendSeconds((remaining) => Math.max(remaining - 1, 0))
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [resendSeconds])

  async function handleGoogleCredential(credentialResponse) {
    if (!credentialResponse.credential) {
      setError('Google did not return a sign-in credential. Please try again.')
      return
    }
    setError('')
    setSubmitting(true)
    try {
      const result = await googleSignIn(credentialResponse.credential)
      onAuthenticated(result, rememberMe, 'login')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSubmitting(false)
    }
  }

  useEffect(() => {
    googleHandlerRef.current = handleGoogleCredential
  })

  useEffect(() => {
    if (!isGoogleVisible || !googleClientId) return undefined
    const buttonElement = googleButtonRef.current
    if (!buttonElement) return undefined
    let active = true

    loadGoogleIdentity()
      .then((identity) => {
        if (!active) return
        identity.initialize({
          client_id: googleClientId,
          callback: (response) => {
            if (active) googleHandlerRef.current?.(response)
          },
        })
        const width = Math.min(360, Math.floor(buttonElement.getBoundingClientRect().width))
        identity.renderButton(buttonElement, {
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          width,
        })
      })
      .catch((loadError) => {
        if (active) setError(loadError.message)
      })

    return () => {
      active = false
      buttonElement.replaceChildren()
    }
  }, [googleClientId, isGoogleVisible])

  function changeMode(nextMode) {
    setMode(nextMode)
    setError('')
    setSuccess('')
    setPassword('')
    setConfirmPassword('')
    setOtp('')
    setPasswordResetToken('')
    setResendSeconds(0)
    setShowPassword(false)
  }

  async function handleUnconfiguredGoogleClick() {
    setError('')
    setSubmitting(true)
    try {
      const result = await mockGoogleSignIn()
      onAuthenticated(result, rememberMe, 'login')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSubmitting(false)
    }
  }

  function showVerification(modeToShow, emailAddress, retryAfterSeconds = 30) {
    setEmail(emailAddress)
    setOtp('')
    setMode(modeToShow)
    setResendSeconds(Math.max(0, retryAfterSeconds))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSuccess('')

    const needsConfirmation = ['register', 'reset', 'resetOtpPassword'].includes(mode)
    if (needsConfirmation && password !== confirmPassword) {
      setError('Your passwords do not match.')
      return
    }
    if (isOtpStep && !/^\d{6}$/.test(otp)) {
      setError('Enter the 6-digit code from your email.')
      return
    }

    setSubmitting(true)
    try {
      if (mode === 'forgot') {
        const result = await requestPasswordReset({ email: email.trim() })
        showVerification('verifyResetOtp', email.trim(), 30)
        setSuccess(result.message)
      } else if (isEmailVerification) {
        const result = await verifyEmailOtp({ email: email.trim(), otp })
        onAuthenticated(result, rememberMe, 'login')
      } else if (isPasswordResetOtp) {
        const result = await verifyPasswordResetOtp({ email: email.trim(), otp })
        setPasswordResetToken(result.resetToken)
        setPassword('')
        setConfirmPassword('')
        setMode('resetOtpPassword')
        setSuccess('Code verified. Choose a new password.')
      } else if (mode === 'resetOtpPassword') {
        const result = await resetPassword({
          token: passwordResetToken,
          password,
          confirmPassword,
        })
        setPassword('')
        setConfirmPassword('')
        setSuccess(result.message)
        setMode('login')
      } else if (mode === 'reset') {
        const result = await resetPassword({
          token: resetToken,
          password,
          confirmPassword,
        })
        window.history.replaceState({}, '', window.location.pathname)
        setPassword('')
        setConfirmPassword('')
        setSuccess(result.message)
        setMode('login')
      } else {
        const result = mode === 'register'
          ? await registerAccount({ name, email, phone, password, confirmPassword })
          : await loginAccount({ email, password })
        if (mode === 'register') {
          showVerification('verifyEmail', email.trim(), 30)
          setSuccess(result.message)
        } else {
          onAuthenticated(result, rememberMe, mode)
        }
      }
    } catch (requestError) {
      setError(requestError.message)
      if (
        requestError.data?.verificationRequired
        && (mode === 'login' || mode === 'register')
      ) {
        showVerification(
          'verifyEmail',
          requestError.data.email || email.trim(),
          requestError.data.retryAfterSeconds || 0,
        )
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function handleResendCode() {
    setError('')
    setSuccess('')
    setSubmitting(true)
    try {
      const result = isEmailVerification
        ? await resendEmailVerification({ email: email.trim() })
        : await requestPasswordReset({ email: email.trim() })
      setSuccess(result.message)
      setResendSeconds(30)
    } catch (requestError) {
      setError(requestError.message)
      if (requestError.data?.retryAfterSeconds) {
        setResendSeconds(requestError.data.retryAfterSeconds)
      }
    } finally {
      setSubmitting(false)
    }
  }

  const isReset = mode === 'reset' || mode === 'resetOtpPassword'
  const hasPasswordField = isLogin || isRegister || isReset
  const heading = {
    login: 'Welcome back',
    register: 'Create your account',
    forgot: 'Reset your password',
    verifyEmail: 'Verify your email',
    verifyResetOtp: 'Check your email',
    resetOtpPassword: 'Choose a new password',
    reset: 'Choose a new password',
  }[mode]
  const description = {
    login: 'Your daily care routine is just a sign-in away.',
    register: 'A calmer, more organized health routine starts here.',
    forgot: 'We’ll email you a secure, one-time password reset code.',
    verifyEmail: 'Enter the 6-digit code we sent to finish creating your account.',
    verifyResetOtp: 'Enter the 6-digit code we sent to verify your password reset.',
    resetOtpPassword: 'Choose a strong password you have not used before.',
    reset: 'Choose a strong password you have not used before.',
  }[mode]

  return (
    <main className="auth-shell">
      <aside className="auth-showcase" aria-label="Smart Medicine Reminder">
        <a className="auth-brand" href="/" aria-label="Medinest home">
          <span className="auth-brand-mark"><Icon name="pulse" size={23} /></span>
          <span><strong>medinest</strong><small>SMART MEDICINE REMINDER</small></span>
        </a>

        <div className="auth-showcase-copy">
          <span className="auth-eyebrow"><span /> CARE THAT KEEPS YOU IN RHYTHM</span>
          <h1>Small routines.<br /><span>Stronger days.</span></h1>
          <p>One thoughtful space for your medicines, reminders, and peace of mind.</p>
        </div>

        <div className="care-visual" aria-hidden="true">
          <div className="care-orbit care-orbit-one" />
          <div className="care-orbit care-orbit-two" />
          <div className="care-plus care-plus-one">+</div>
          <div className="care-plus care-plus-two">+</div>
          <div className="care-card">
            <div className="care-card-head">
              <span className="care-pill-icon"><Icon name="capsule" size={20} /></span>
              <span className="care-card-title"><i /><i /></span>
              <span className="care-check"><Icon name="check" size={15} /></span>
            </div>
            <div className="care-card-divider" />
            <div className="care-schedule">
              <span className="care-time">08:00</span><span className="care-schedule-line" /><span className="care-dose"><i /> Daily dose</span>
            </div>
            <div className="care-schedule">
              <span className="care-time">20:00</span><span className="care-schedule-line" /><span className="care-dose"><i /> Evening reminder</span>
            </div>
          </div>
        </div>

        <div className="auth-showcase-foot">
          <span className="auth-shield"><Icon name="shield" size={17} /></span>
          <span><strong>Your care, kept personal</strong><small>Your health information belongs to you.</small></span>
        </div>
        <div className="auth-glow auth-glow-one" />
        <div className="auth-glow auth-glow-two" />
      </aside>

      <section className="auth-main">
        <div className="auth-card">
          <div className="auth-card-brand">
            <span className="auth-brand-mark"><Icon name="pulse" size={20} /></span>
            <span>medinest</span>
          </div>

          <div className="auth-heading">
            <span className="auth-kicker">{isRegister ? 'GET STARTED' : isLogin ? 'YOUR HEALTH SPACE' : 'ACCOUNT SECURITY'}</span>
            <h2>{heading}</h2>
            <p>{description}</p>
            {isOtpStep && <p className="auth-destination">Code sent to <strong>{email}</strong></p>}
          </div>

          {(isLogin || isRegister) && (
            <div className="auth-switch" aria-label="Choose an account action">
              <button type="button" className={isLogin ? 'active' : ''} aria-pressed={isLogin} onClick={() => changeMode('login')}>Sign in</button>
              <button type="button" className={isRegister ? 'active' : ''} aria-pressed={isRegister} onClick={() => changeMode('register')}>Create account</button>
            </div>
          )}

          <form className="auth-form" onSubmit={handleSubmit}>
            {isRegister && (
              <>
                <div className="auth-field">
                  <label htmlFor="auth-name">Full name</label>
                  <span className="auth-input-wrap"><Icon name="user" size={17} /><input autoComplete="name" id="auth-name" maxLength="80" onChange={(event) => setName(event.target.value)} placeholder="Your full name" required value={name} /></span>
                </div>
                <div className="auth-field">
                  <label htmlFor="auth-phone">Phone number</label>
                  <span className="auth-input-wrap"><Icon name="phone" size={17} /><input autoComplete="tel" id="auth-phone" inputMode="tel" maxLength="16" onChange={(event) => setPhone(event.target.value)} placeholder="+91 98765 43210" required type="tel" value={phone} /></span>
                </div>
              </>
            )}

            {mode === 'forgot' && (
              <div className="auth-field">
                <label htmlFor="auth-email">Email address</label>
                <span className="auth-input-wrap"><Icon name="mail" size={17} /><input autoComplete="email" id="auth-email" onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required type="email" value={email} /></span>
              </div>
            )}

            {(isLogin || isRegister) && (
              <div className="auth-field">
                <label htmlFor="auth-email">Email address</label>
                <span className="auth-input-wrap"><Icon name="mail" size={17} /><input autoComplete="email" id="auth-email" onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required type="email" value={email} /></span>
              </div>
            )}

            {isOtpStep && (
              <div className="auth-field">
                <label htmlFor="auth-otp">6-digit verification code</label>
                <span className="auth-input-wrap">
                  <Icon name="lock" size={17} />
                  <input
                    autoComplete="one-time-code"
                    id="auth-otp"
                    inputMode="numeric"
                    maxLength="6"
                    onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    pattern="[0-9]{6}"
                    placeholder="Enter your 6-digit code"
                    required
                    type="text"
                    value={otp}
                  />
                </span>
              </div>
            )}

            {hasPasswordField && (
              <div className="auth-field">
                <label htmlFor="auth-password">{isReset ? 'New password' : 'Password'}</label>
                <span className="auth-input-wrap auth-password-wrap">
                  <Icon name="lock" size={17} />
                  <input autoComplete={isLogin ? 'current-password' : 'new-password'} id="auth-password" minLength="8" maxLength="72" onChange={(event) => setPassword(event.target.value)} placeholder={isReset ? 'At least 8 characters' : 'Enter your password'} required type={showPassword ? 'text' : 'password'} value={password} />
                  <button aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} className="auth-password-toggle" onClick={() => setShowPassword((visible) => !visible)} type="button">{showPassword ? 'Hide' : 'Show'}</button>
                </span>
              </div>
            )}

            {(isRegister || isReset) && (
              <div className="auth-field">
                <label htmlFor="auth-confirm-password">Confirm password</label>
                <span className="auth-input-wrap auth-password-wrap">
                  <Icon name="lock" size={17} />
                  <input autoComplete="new-password" id="auth-confirm-password" minLength="8" maxLength="72" onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter your password again" required type={showPassword ? 'text' : 'password'} value={confirmPassword} />
                  <button aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} className="auth-password-toggle" onClick={() => setShowPassword((visible) => !visible)} type="button">{showPassword ? 'Hide' : 'Show'}</button>
                </span>
              </div>
            )}

            {isLogin && (
              <div className="auth-options">
                <label className="remember-option"><input checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} type="checkbox" /><span>Remember me</span></label>
                <button className="auth-text-button" onClick={() => changeMode('forgot')} type="button">Forgot password?</button>
              </div>
            )}

            {error && <p className="auth-message auth-message-error" role="alert">{error}</p>}
            {success && <p className="auth-message auth-message-success" role="status">{success}</p>}

            <button className="auth-submit" disabled={submitting} type="submit">
              <span>{submitting ? 'Please wait…' : isLogin ? 'Sign in securely' : isRegister ? 'Create my account' : mode === 'forgot' ? 'Send reset code' : isOtpStep ? 'Verify code' : 'Update password'}</span>
              {!submitting && <span aria-hidden="true">→</span>}
            </button>
          </form>

          {isGoogleVisible && (
            <div className="google-auth">
              <div className="auth-divider"><span>OR</span></div>
              {googleClientId ? (
                <div className="google-button-container" ref={googleButtonRef} />
              ) : (
                <>
                  <button className="google-fallback-button" disabled={submitting} onClick={handleUnconfiguredGoogleClick} type="button">
                    <svg aria-hidden="true" viewBox="0 0 48 48">
                      <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-2 4.6-4.2 6l6.7 5.2c3.9-3.6 6.1-8.8 6.1-14.9z" />
                      <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.7-5.2c-1.9 1.3-4.2 2-6.8 2-5.2 0-9.6-3.5-11.2-8.2l-7 5.4C9.2 39.6 16.1 44 24 44z" />
                      <path fill="#FBBC05" d="M12.8 27.8a12 12 0 0 1 0-7.6l-7-5.4a20 20 0 0 0 0 18.4l7-5.4z" />
                      <path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3l5.9-5.9C34.1 5.8 29.4 4 24 4 16.1 4 9.2 8.4 5.8 14.8l7 5.4C14.4 15.5 18.8 12 24 12z" />
                    </svg>
                    <span>Continue with Google</span>
                  </button>
                  <p className="google-config-message">Local demo account: mock-google-local@example.test. This does not sign in to Google.</p>
                </>
              )}
            </div>
          )}

          {isOtpStep && (
            <p className="auth-switch-copy auth-resend-copy">
              Didn’t receive a code?{' '}
              <button disabled={submitting || resendSeconds > 0} onClick={handleResendCode} type="button">
                {resendSeconds > 0 ? `Resend in ${resendSeconds}s` : 'Resend code'}
              </button>
            </p>
          )}
          {isLogin && <p className="auth-switch-copy">New to Medinest? <button onClick={() => changeMode('register')} type="button">Create an account</button></p>}
          {isRegister && <p className="auth-switch-copy">Already have an account? <button onClick={() => changeMode('login')} type="button">Sign in</button></p>}
          {(mode === 'forgot' || isReset || isOtpStep) && <p className="auth-switch-copy"><button onClick={() => changeMode('login')} type="button">← Back to sign in</button></p>}

          <div className="auth-secure-note"><Icon name="shield" size={15} /><span>Passwords are securely hashed. Your health data stays private.</span></div>
        </div>
        <p className="auth-copyright">SMART MEDICINE REMINDER <span>·</span> CARE, MADE SIMPLE</p>
      </section>
    </main>
  )
}

export default AuthPage
