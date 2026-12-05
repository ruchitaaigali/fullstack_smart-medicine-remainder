import { useEffect, useMemo, useRef, useState } from 'react'
import AuthPage from './components/AuthPage.jsx'
import Icon from './components/Icon.jsx'
import MedicineManager from './components/MedicineManager.jsx'
import ReminderAlert from './components/ReminderAlert.jsx'
import ReminderCenter from './components/ReminderCenter.jsx'
import useReminderAudio from './hooks/useReminderAudio.js'
import useReminderSystem from './hooks/useReminderSystem.js'
import { getReminderAlertKey, getUnseenReminderAlertKeys } from './utils/reminderAlerts.js'
import {
  createMedicine,
  createMedicineReminder,
  fetchCurrentUser,
  fetchHealth,
  fetchMedicines,
  logoutAccount,
  removeMedicine,
  updateMedicine as updateMedicineRecord,
  updateMedicineReminder,
} from './services/api.js'
import './App.css'

const today = new Intl.DateTimeFormat('en', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
}).format(new Date())

const navigation = [
  { label: 'Dashboard', icon: 'grid', view: 'dashboard' },
  { label: 'My medicines', icon: 'capsule', view: 'medicines' },
  { label: 'Reminders', icon: 'bell', view: 'reminders' },
]

function getStoredToken() {
  const search = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.slice(1))
  if (search.has('resetToken') || hash.has('verify-email')) {
    clearStoredToken()
    return ''
  }

  return window.localStorage.getItem('medinest-token')
    || window.sessionStorage.getItem('medinest-token')
    || ''
}

function clearStoredToken() {
  window.localStorage.removeItem('medinest-token')
  window.sessionStorage.removeItem('medinest-token')
}

function localDateValue(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function medicineIsActive(medicine, date) {
  const start = medicine.startDate.slice(0, 10)
  const end = medicine.endDate ? medicine.endDate.slice(0, 10) : null
  return start <= date && (!end || end >= date)
}

function formatReminderTime(value) {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
    .format(new Date(value))
}

function formatCountdown(value, now) {
  const remaining = Math.max(0, new Date(value).getTime() - now)
  const hours = Math.floor(remaining / 3600000)
  const minutes = Math.floor((remaining % 3600000) / 60000)
  const seconds = Math.floor((remaining % 60000) / 1000)
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':')
}

function Dashboard({
  user,
  medicines,
  events,
  onAddMedicine,
  onEnableAlarmSound,
  soundEnabled,
  health,
  onRefreshHealth,
  refreshing,
  actionError,
  successMessage,
}) {
  const currentDate = localDateValue()
  const [clock, setClock] = useState(() => Date.now())
  const activeMedicines = medicines.filter((medicine) => medicineIsActive(medicine, currentDate))
  const todayEvents = events.filter((event) => event.localDate === currentDate)
  const dueByToday = todayEvents.filter((event) => new Date(event.scheduledAt).getTime() <= clock)
  const takenToday = dueByToday.filter((event) => event.status === 'taken').length
  const completion = dueByToday.length ? Math.round((takenToday / dueByToday.length) * 100) : 0
  const scheduleCount = activeMedicines.reduce(
    (count, medicine) => count + medicine.reminders.filter((reminder) => reminder.enabled).length,
    0,
  )

  useEffect(() => {
    const intervalId = window.setInterval(() => setClock(Date.now()), 1000)
    return () => window.clearInterval(intervalId)
  }, [])

  const upcoming = useMemo(() => {
    return events
      .filter((event) => event.status === 'upcoming' || event.status === 'snoozed')
      .sort((left, right) => new Date(left.nextDueAt) - new Date(right.nextDueAt))
      .slice(0, 4)
  }, [events])
  const nextReminder = upcoming[0]

  const apiOnline = health.status === 'online'
  const databaseConnected = health.mongodb === 'connected'

  return (
    <>
      <section className="welcome-row">
        <div>
          <div className="eyebrow"><span className="eyebrow-dot" /> YOUR DAILY HEALTH SPACE</div>
          <h1>Good to see you, <span>{user.name.split(' ')[0]}.</span></h1>
          <p className="welcome-copy">Your personal space for a more mindful medication routine.</p>
        </div>
        <div className="date-chip"><Icon name="calendar" size={16} /> {today}</div>
      </section>
      {successMessage && <p className="form-success page-success" role="status">{successMessage}</p>}
      {actionError && <p className="form-error page-error" role="alert">{actionError}</p>}

      <section className="hero-card" aria-labelledby="setup-title">
        <div className="hero-content">
          <div className="hero-kicker"><span className="sparkle">✳</span> A LITTLE MORE PEACE OF MIND</div>
          <h2 id="setup-title">{medicines.length ? 'A thoughtful routine starts with one small step.' : <>Build a routine that<br />takes care of you.</>}</h2>
          <p>{medicines.length ? 'Your medicines and reminders are kept together in your private health space.' : 'Add your medicines and choose the times you want a gentle reminder.'}</p>
          <button className="hero-action" onClick={onAddMedicine} type="button"><Icon name="plus" size={16} /> Add a medicine</button>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="art-orbit orbit-one" />
          <div className="art-orbit orbit-two" />
          <div className="art-glow" />
          <div className="art-card">
            <div className="art-card-top"><span className="art-pill"><Icon name="capsule" size={20} /></span><span className="art-lines"><i /><i /></span><span className="art-check"><Icon name="check" size={15} /></span></div>
            <div className="art-card-bottom"><span /><span /><span /></div>
          </div>
          <span className="floating-plus plus-one">+</span>
          <span className="floating-plus plus-two">✳</span>
        </div>
      </section>

      <section className="section-heading">
        <div><h2>Your overview</h2><p>A clear picture of your health routine starts here.</p></div>
        <span className="setup-label"><span /> PERSONAL OVERVIEW</span>
      </section>

      <section className="overview-grid" aria-label="Dashboard overview">
        <article className="overview-card">
          <div className="overview-card-top"><span className="metric-icon purple"><Icon name="capsule" size={19} /></span><span className="metric-caption">YOUR MEDICINES</span></div>
          <strong className="metric-value">{medicines.length}</strong>
          <span className="metric-footnote">{medicines.length === 1 ? 'Medicine in your list' : 'Medicines in your list'}</span>
          <div className="metric-decoration purple-decoration" />
        </article>
        <article className="overview-card">
          <div className="overview-card-top"><span className="metric-icon blue"><Icon name="calendar" size={19} /></span><span className="metric-caption">TODAY’S SCHEDULE</span></div>
          <strong className="metric-value">{scheduleCount}</strong>
          <span className="metric-footnote">Scheduled reminders today</span>
          <div className="metric-decoration blue-decoration" />
        </article>
        <article className="overview-card">
          <div className="overview-card-top"><span className="metric-icon mint"><Icon name="bell" size={19} /></span><span className="metric-caption">ACTIVE REMINDERS</span></div>
          <strong className="metric-value">{medicines.reduce((count, medicine) => count + medicine.reminders.filter((reminder) => reminder.enabled).length, 0)}</strong>
          <span className="metric-footnote">Daily reminder times enabled</span>
          <div className="metric-decoration mint-decoration" />
        </article>
        <article className="overview-card completion-overview-card">
          <div className="overview-card-top"><span className="metric-icon teal"><Icon name="check" size={19} /></span><span className="metric-caption">DOSES COMPLETED</span></div>
          <strong className="metric-value">{completion}<small>%</small></strong>
          <span className="metric-footnote">{takenToday} of {dueByToday.length} due today</span>
          <div className="completion-progress-track"><span style={{ width: `${completion}%` }} /></div>
        </article>
      </section>

      <section className="dashboard-lower-grid">
        <section className="upcoming-panel">
          <div className="upcoming-panel-heading">
            <div>
              <h2>Upcoming reminders</h2>
              <p>{nextReminder ? `Next in ${formatCountdown(nextReminder.nextDueAt, clock)}` : 'Your next scheduled medicine times.'}</p>
            </div>
            <span className={`upcoming-heading-icon${nextReminder ? ' reminder-bell-active' : ''}`}><Icon name="bell" size={18} /></span>
          </div>
          {upcoming.length ? (
            <div className="upcoming-list">
              {upcoming.map((event) => (
                <div className="upcoming-row" key={event.id}>
                  <span className="upcoming-time">{formatReminderTime(event.nextDueAt)}</span>
                  <span className="upcoming-timeline" />
                  <span className="upcoming-medicine"><strong>{event.medicine.name}</strong><small>{event.medicine.dosage}{event.status === 'snoozed' ? ' · Snoozed' : ''}</small></span>
                  <span className="upcoming-date">{event.localDate === currentDate ? 'Today' : event.localDate}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="upcoming-empty"><Icon name="clock" size={20} /><span>No upcoming reminders. Add a medicine and schedule a time.</span></div>
          )}
          <p className="notification-footnote">
            Reminders sync while the app is open. Browser and OS settings can limit background alerts; closed-browser alerts need a push service.
            {!soundEnabled && <button className="alarm-enable-button" onClick={onEnableAlarmSound} type="button">Enable alarm sound</button>}
          </p>
        </section>

        <section className="connection-panel">
          <div className="connection-heading">
            <div className="connection-title-icon"><Icon name="pulse" size={19} /></div>
            <div><h2>System status</h2><p>Live connection checks for your app services.</p></div>
            <button className="refresh-button" type="button" onClick={onRefreshHealth} disabled={refreshing}>
              <span className={refreshing ? 'refresh-symbol spinning' : 'refresh-symbol'}>↻</span>
              {refreshing ? 'Checking…' : 'Refresh'}
            </button>
          </div>
          <div className="service-list">
            <div className="service-row">
              <div className={`service-status ${apiOnline ? 'connected' : health.status === 'checking' ? 'checking' : 'disconnected'}`} />
              <div className="service-info"><strong>Application API</strong><span>{apiOnline ? `Connected${health.version ? ` · v${health.version}` : ''}` : health.status === 'checking' ? 'Checking connection…' : 'Not reachable — start the backend server'}</span></div>
              <span className={`service-badge ${apiOnline ? 'badge-connected' : 'badge-disconnected'}`}>{apiOnline ? 'ONLINE' : health.status === 'checking' ? 'CHECKING' : 'OFFLINE'}</span>
            </div>
            <div className="service-row">
              <div className={`service-status ${databaseConnected ? 'connected' : apiOnline ? 'disconnected' : 'checking'}`} />
              <div className="service-info"><strong>MongoDB database</strong><span>{databaseConnected ? 'Database connection established' : health.mongodb === 'not_configured' ? 'Add MONGODB_URI to backend/.env' : apiOnline ? 'Database is not connected' : 'Waiting for the API connection'}</span></div>
              <span className={`service-badge ${databaseConnected ? 'badge-connected' : health.mongodb === 'not_configured' ? 'badge-pending' : 'badge-disconnected'}`}>{databaseConnected ? 'CONNECTED' : health.mongodb === 'not_configured' ? 'NOT CONFIGURED' : apiOnline ? 'DISCONNECTED' : 'WAITING'}</span>
            </div>
          </div>
          {health.status === 'offline' && <p className="connection-error" role="status">{health.message}</p>}
        </section>
      </section>

      <footer className="page-footer"><span>Made for better days.</span><span>Smart Medicine Reminder System <b>·</b> Personal reminders</span></footer>
    </>
  )
}

function App() {
  const [token, setToken] = useState(getStoredToken)
  const [user, setUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(Boolean(token))
  const [authError, setAuthError] = useState('')
  const [authSuccess, setAuthSuccess] = useState('')
  const [health, setHealth] = useState({ status: 'checking' })
  const [refreshing, setRefreshing] = useState(false)
  const [medicines, setMedicines] = useState([])
  const [medicinesLoading, setMedicinesLoading] = useState(Boolean(token))
  const [actionError, setActionError] = useState('')
  const [reminderActionError, setReminderActionError] = useState('')
  const [alarmMuted, setAlarmMuted] = useState(false)
  const [view, setView] = useState('dashboard')
  const [showMedicineForm, setShowMedicineForm] = useState(false)
  const userId = user?.id
  const reminderSystem = useReminderSystem(medicines, userId, token)
  const dueEvents = useMemo(
    () => reminderSystem.events.filter((event) => event.status === 'due'),
    [reminderSystem.events],
  )
  const dueEventKey = dueEvents.map((event) => `${event.id}:${event.snoozeCount}`).sort().join(',')
  const [visibleAlertState, setVisibleAlertState] = useState({ userId: null, keys: [] })
  const seenAlertKeys = useRef(new Set())
  const visibleAlertKeys = visibleAlertState.userId === userId ? visibleAlertState.keys : []
  const visibleDueEvents = dueEvents.filter((event) => (
    visibleAlertKeys.includes(getReminderAlertKey(userId, event))
  ))
  const reminderAudio = useReminderAudio(
    reminderSystem.preferences,
    dueEvents.length > 0 && !alarmMuted,
    dueEventKey,
  )

  useEffect(() => {
    if (!userId) {
      setVisibleAlertState({ userId: null, keys: [] })
      return
    }

    const currentKeys = dueEvents.map((event) => getReminderAlertKey(userId, event))
    const { keys, error } = getUnseenReminderAlertKeys(
      dueEvents,
      userId,
      window.localStorage,
      seenAlertKeys.current,
    )
    setVisibleAlertState((current) => {
      const nextKeys = [
        ...(current.userId === userId ? current.keys.filter((key) => currentKeys.includes(key)) : []),
        ...keys,
      ]
      if (
        current.userId === userId
        && current.keys.length === nextKeys.length
        && current.keys.every((key, index) => key === nextKeys[index])
      ) {
        return current
      }
      return { userId, keys: nextKeys }
    })
    if (error) {
      setReminderActionError(`Reminder alert history could not be saved in this browser: ${error}`)
    }
  }, [dueEvents, userId])

  useEffect(() => {
    let active = true
    let retryTimer
    let retryDelay = 5000

    async function checkHealth() {
      try {
        const result = await fetchHealth()
        if (active) {
          setHealth({ ...result, status: 'online' })
          retryDelay = 30000
        }
      } catch (error) {
        if (active) {
          setHealth({ status: 'offline', message: error.message })
          retryDelay = 5000
        }
      } finally {
        if (active) retryTimer = window.setTimeout(checkHealth, retryDelay)
      }
    }

    checkHealth()

    return () => {
      active = false
      window.clearTimeout(retryTimer)
    }
  }, [])

  useEffect(() => {
    if (!token) return undefined

    let active = true
    fetchCurrentUser(token)
      .then(({ user: currentUser }) => {
        if (active) setUser(currentUser)
      })
      .catch((error) => {
        if (!active) return
        clearStoredToken()
        setToken('')
        setUser(null)
        setMedicines([])
        setAuthError(error.message)
      })
      .finally(() => {
        if (active) setAuthLoading(false)
      })

    return () => { active = false }
  }, [token])

  useEffect(() => {
    if (!token || !userId) return undefined

    let active = true
    fetchMedicines(token)
      .then((result) => {
        if (active) setMedicines(result)
      })
      .catch((error) => {
        if (active) setActionError(error.message)
      })
      .finally(() => {
        if (active) setMedicinesLoading(false)
      })

    return () => { active = false }
  }, [token, userId])

  async function refreshHealth() {
    setRefreshing(true)
    try {
      const result = await fetchHealth()
      setHealth({ ...result, status: 'online' })
    } catch (error) {
      setHealth({ status: 'offline', message: error.message })
    } finally {
      setRefreshing(false)
    }
  }

  function handleAuthenticated(result, rememberMe, mode) {
    clearStoredToken()
    const storage = rememberMe ? window.localStorage : window.sessionStorage
    storage.setItem('medinest-token', result.token)
    setAuthError('')
    setAuthSuccess(mode === 'register' ? 'Your account is ready. Welcome to Medinest!' : 'You’re signed in. Your dashboard is ready.')
    setUser(result.user)
    setToken(result.token)
    setMedicinesLoading(true)
    setView('dashboard')
  }

  async function logout() {
    const currentToken = token
    clearStoredToken()
    setToken('')
    setUser(null)
    setMedicines([])
    setMedicinesLoading(false)
    setView('dashboard')
    setAuthSuccess('')
    setAuthError('')
    if (currentToken) {
      try {
        await logoutAccount(currentToken)
      } catch (error) {
        setAuthError(`You are signed out on this device, but the server could not revoke the session: ${error.message}`)
      }
    }
  }

  async function handleReminderAction(event, action, snoozeMinutes) {
    reminderAudio.stopNow()
    setAlarmMuted(true)
    setReminderActionError('')
    try {
      await reminderSystem.updateEvent(event.id, action, snoozeMinutes)
      return true
    } catch (error) {
      setReminderActionError(error.message)
      return false
    } finally {
      setAlarmMuted(false)
    }
  }

  async function enableAlarmSound(enabled) {
    setReminderActionError('')
    if (!enabled) {
      reminderAudio.stopNow()
      reminderSystem.updatePreferences({ soundEnabled: false })
      return
    }
    try {
      await reminderAudio.playPreview()
      reminderSystem.updatePreferences({ soundEnabled: true })
    } catch (error) {
      setReminderActionError(error.message)
    }
  }

  async function previewAlarmSound() {
    setReminderActionError('')
    try {
      await reminderAudio.playPreview()
    } catch (error) {
      setReminderActionError(error.message)
    }
  }

  async function addMedicine(values) {
    const medicine = await createMedicine(token, values)
    setMedicines((current) => [medicine, ...current])
    return medicine
  }

  async function editMedicine(id, values) {
    const medicine = await updateMedicineRecord(token, id, values)
    setMedicines((current) => current.map((item) => (item.id === id ? medicine : item)))
    return medicine
  }

  async function addMedicineReminder(medicineId, time) {
    const reminder = await createMedicineReminder(token, medicineId, time)
    setMedicines((current) => current.map((medicine) => (
      medicine.id === medicineId
        ? { ...medicine, reminders: [...medicine.reminders, reminder].sort((left, right) => left.time.localeCompare(right.time)) }
        : medicine
    )))
  }

  async function deleteMedicine(id) {
    await removeMedicine(token, id)
    reminderSystem.removeEventsForMedicine(id)
    setMedicines((current) => current.filter((medicine) => medicine.id !== id))
  }

  async function toggleMedicineReminder(id, enabled) {
    await updateMedicineReminder(token, id, enabled)
    setMedicines((current) => current.map((medicine) => (
      medicine.id === id
        ? { ...medicine, reminders: medicine.reminders.map((reminder) => ({ ...reminder, enabled })) }
        : medicine
    )))
  }

  function showAddMedicine() {
    setView('medicines')
    setShowMedicineForm(true)
  }

  if (authLoading) {
    return <main className="auth-loading"><span className="loading-spinner" /> Loading your private health space…</main>
  }

  if (!token || !user) {
    return <AuthPage initialError={authError} onAuthenticated={handleAuthenticated} />
  }

  const displayName = user.name
  const initials = displayName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="Medinest home">
          <span className="brand-mark"><Icon name="pulse" size={23} /></span>
          <span className="brand-copy"><strong>medinest</strong><small>YOUR HEALTH, IN RHYTHM</small></span>
        </a>

        <div className="nav-caption">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          {navigation.map((item) => (
            <button
              className={`nav-item${item.view === view ? ' active' : ''}`}
              key={item.view}
              onClick={() => { setView(item.view); setShowMedicineForm(false); setActionError('') }}
              type="button"
              aria-label={item.label}
              aria-current={item.view === view ? 'page' : undefined}
              title={item.label}
            >
              <Icon name={item.icon} size={19} />
              <span>{item.label}</span>
              {(item.view === 'reminders' && dueEvents.length > 0) && <span className="nav-count">{dueEvents.length}</span>}
              {item.view === view && <span className="nav-indicator" />}
            </button>
          ))}
        </nav>

        <div className="sidebar-spacer" />
        <div className="privacy-card">
          <span className="privacy-icon"><Icon name="shield" size={18} /></span>
          <strong>Your health data stays yours</strong>
          <p>Your medicine records are private to your account.</p>
        </div>
        <div className="profile-link">
          <span className="avatar">{initials}</span>
          <span><strong>{displayName}</strong><small>{user.email}</small></span>
          <button className="logout-button" onClick={logout} type="button" title="Sign out" aria-label="Sign out"><Icon name="logout" size={16} /></button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb"><span>Workspace</span><span className="breadcrumb-divider">/</span><strong>{view === 'dashboard' ? 'Dashboard' : view === 'reminders' ? 'Reminders' : 'My medicines'}</strong></div>
          <div className="topbar-right">
            <span className="date-label">{today}</span>
            <button className={`icon-button${dueEvents.length ? ' topbar-reminder-due' : ''}`} onClick={() => { setView('reminders'); setShowMedicineForm(false) }} type="button" aria-label="View reminders">
              <Icon name="bell" size={19} />
              {dueEvents.length > 0 && <span className="notification-dot" />}
            </button>
            <button className="icon-button topbar-logout" onClick={logout} type="button" aria-label="Sign out"><Icon name="logout" size={17} /></button>
            <span className="avatar avatar-small">{initials}</span>
          </div>
        </header>

        <div className="page-content">
          {view === 'dashboard' ? (
            <Dashboard
              user={user}
              medicines={medicines}
              events={reminderSystem.events}
              onAddMedicine={showAddMedicine}
              onEnableAlarmSound={() => enableAlarmSound(true)}
              soundEnabled={reminderSystem.preferences.soundEnabled}
              health={health}
              onRefreshHealth={refreshHealth}
              refreshing={refreshing}
              actionError={actionError || reminderActionError || reminderSystem.error || reminderSystem.notificationError}
              successMessage={authSuccess}
            />
          ) : view === 'reminders' ? (
            <ReminderCenter
              medicines={medicines}
              loading={medicinesLoading}
              events={reminderSystem.events}
              onAddMedicine={addMedicine}
              onUpdateMedicine={editMedicine}
              onDeleteMedicine={deleteMedicine}
              onToggleMedicineReminder={toggleMedicineReminder}
              permission={reminderSystem.permission}
              onEnableNotifications={reminderSystem.enableNotifications}
              preferences={reminderSystem.preferences}
              onUpdatePreferences={reminderSystem.updatePreferences}
              onEnableSound={enableAlarmSound}
              onPreviewSound={previewAlarmSound}
              audioError={reminderAudio.error}
              reminderError={reminderSystem.error || reminderActionError}
              notificationError={reminderSystem.notificationError}
            />
          ) : (
            <MedicineManager
              medicines={medicines}
              loading={medicinesLoading}
              onAdd={addMedicine}
              onAddReminderTime={addMedicineReminder}
              onDelete={deleteMedicine}
              onToggleReminder={toggleMedicineReminder}
              showForm={showMedicineForm}
              onShowForm={() => setShowMedicineForm(true)}
              onHideForm={() => setShowMedicineForm(false)}
              permission={reminderSystem.permission}
              onEnableNotifications={reminderSystem.enableNotifications}
              actionError={actionError}
            />
          )}
        </div>
      </main>
      <ReminderAlert
        events={visibleDueEvents}
        onAction={handleReminderAction}
        actionError={reminderActionError}
        audioError={reminderAudio.error}
        soundEnabled={reminderSystem.preferences.soundEnabled}
        onEnableSound={() => enableAlarmSound(true)}
      />
    </div>
  )
}

export default App
