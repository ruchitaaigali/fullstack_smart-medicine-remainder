import { useEffect, useMemo, useState } from 'react'
import Icon from './Icon.jsx'
import './ReminderCenter.css'

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function localDateValue(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatTime(value) {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
    .format(new Date(value))
}

function countdown(value, now) {
  const remaining = Math.max(0, new Date(value).getTime() - now)
  const hours = Math.floor(remaining / 3600000)
  const minutes = Math.floor((remaining % 3600000) / 60000)
  const seconds = Math.floor((remaining % 60000) / 1000)
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':')
}

function scheduledForDate(date, medicines) {
  const localDate = localDateValue(date)
  return medicines.flatMap((medicine) => {
    const startDate = medicine.startDate.slice(0, 10)
    const endDate = medicine.endDate ? medicine.endDate.slice(0, 10) : null
    if (localDate < startDate || (endDate && localDate > endDate)) return []
    return medicine.reminders
      .filter((reminder) => reminder.enabled)
      .map((reminder) => ({
        medicine,
        reminder,
        key: `${medicine.id}-${reminder.id}`,
      }))
  }).sort((left, right) => left.reminder.time.localeCompare(right.reminder.time))
}

function buildCalendarDays(month) {
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1)
  const mondayOffset = (firstDay.getDay() + 6) % 7
  const gridStart = new Date(month.getFullYear(), month.getMonth(), 1 - mondayOffset)
  return Array.from({ length: 42 }, (_, index) => (
    new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index)
  ))
}

function ReminderCenter({
  medicines,
  events,
  permission,
  onEnableNotifications,
  preferences,
  onUpdatePreferences,
  onEnableSound,
  onPreviewSound,
  audioError,
  reminderError,
  notificationError,
}) {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const [selectedDate, setSelectedDate] = useState(() => localDateValue(new Date()))
  const [now, setNow] = useState(() => Date.now())
  const [permissionError, setPermissionError] = useState('')

  useEffect(() => {
    const intervalId = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(intervalId)
  }, [])

  const today = localDateValue(new Date(now))
  const todayEvents = events.filter((event) => event.localDate === today)
  const scheduledToday = todayEvents.filter((event) => new Date(event.scheduledAt).getTime() <= now)
  const takenToday = scheduledToday.filter((event) => event.status === 'taken').length
  const completion = scheduledToday.length ? Math.round((takenToday / scheduledToday.length) * 100) : 0
  const upcoming = useMemo(() => events
    .filter((event) => event.status === 'upcoming' || event.status === 'snoozed')
    .sort((left, right) => new Date(left.nextDueAt) - new Date(right.nextDueAt)), [events])
  const nextEvent = upcoming[0]
  const calendarDays = useMemo(() => buildCalendarDays(month), [month])
  const history = events
    .filter((event) => event.status === 'taken' || event.status === 'missed')
    .sort((left, right) => new Date(right.scheduledAt) - new Date(left.scheduledAt))
    .slice(0, 25)
  const selectedSchedules = scheduledForDate(
    new Date(`${selectedDate}T12:00:00`),
    medicines,
  )

  async function enableNotifications() {
    setPermissionError('')
    try {
      await onEnableNotifications()
    } catch (error) {
      setPermissionError(error.message)
    }
  }

  return (
    <section className="reminder-center">
      <header className="reminder-center-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-dot" /> YOUR DAILY CARE RHYTHM</div>
          <h1>Reminders</h1>
          <p>Every dose, gently on time. Your reminder activity stays in your account.</p>
        </div>
        <div className="reminder-bell-art" aria-hidden="true"><Icon name="bell" size={25} /><i /><i /><i /></div>
      </header>

      <div className="reminder-summary-grid">
        <article className="reminder-summary-card reminder-countdown-card">
          <span className="reminder-summary-icon"><Icon name="clock" size={18} /></span>
          <span className="reminder-summary-label">NEXT REMINDER</span>
          {nextEvent ? (
            <>
              <strong className="reminder-countdown-value">{countdown(nextEvent.nextDueAt, now)}</strong>
              <span className="reminder-summary-detail">{nextEvent.medicine.name} · {formatTime(nextEvent.nextDueAt)}</span>
            </>
          ) : (
            <>
              <strong className="reminder-countdown-value">All clear</strong>
              <span className="reminder-summary-detail">No upcoming reminders in the next 7 days.</span>
            </>
          )}
        </article>
        <article className="reminder-summary-card">
          <span className="reminder-summary-icon reminder-summary-icon-teal"><Icon name="check" size={18} /></span>
          <span className="reminder-summary-label">TODAY’S COMPLETION</span>
          <strong className="reminder-completion-value">{completion}<small>%</small></strong>
          <div className="reminder-progress-track"><span style={{ width: `${completion}%` }} /></div>
          <span className="reminder-summary-detail">{takenToday} of {scheduledToday.length} due reminders taken</span>
        </article>
        <article className="reminder-summary-card">
          <span className="reminder-summary-icon reminder-summary-icon-lilac"><Icon name="capsule" size={18} /></span>
          <span className="reminder-summary-label">SCHEDULED TODAY</span>
          <strong className="reminder-completion-value">{todayEvents.length}</strong>
          <span className="reminder-summary-detail">{todayEvents.filter((event) => event.status === 'due').length} due now · {todayEvents.filter((event) => event.status === 'missed').length} missed</span>
        </article>
      </div>

      <div className="reminder-settings-grid">
        <section className="reminder-settings-card">
          <div className="reminder-card-heading">
            <span className="reminder-settings-icon"><Icon name="bell" size={18} /></span>
            <div><h2>Browser notifications</h2><p>Get a timely alert while Medinest is open.</p></div>
          </div>
          <div className="reminder-setting-row">
            <div><strong>{permission === 'granted' ? 'Notifications enabled' : permission === 'denied' ? 'Notifications blocked' : permission === 'unsupported' ? 'Not supported here' : 'Allow notifications'}</strong>
              <span>{permission === 'granted'
                ? 'Background-tab alerts work where browser and operating-system settings allow.'
                : permission === 'denied'
                  ? 'Change this site’s notification permission in your browser settings.'
                  : permission === 'unsupported'
                    ? 'This browser does not provide the Notification API.'
                    : 'Your browser will ask before showing medicine details in notifications.'}</span>
            </div>
            {permission === 'default' && <button className="reminder-secondary-button" onClick={enableNotifications} type="button">Enable notifications</button>}
            {permission === 'granted' && <span className="reminder-enabled-badge">ENABLED</span>}
          </div>
          {permissionError && <p className="reminder-settings-error" role="alert">{permissionError}</p>}
        </section>

        <section className="reminder-settings-card">
          <div className="reminder-card-heading">
            <span className="reminder-settings-icon reminder-sound-icon"><Icon name="pulse" size={18} /></span>
            <div><h2>Alarm sound</h2><p>Choose a gentle tone and comfortable volume.</p></div>
          </div>
          <div className="reminder-setting-row sound-toggle-row">
            <div><strong>Repeat alarm sound</strong><span>Repeats while a reminder is due until you act.</span></div>
            <label className="reminder-switch">
              <input checked={preferences.soundEnabled} onChange={(event) => onEnableSound(event.target.checked)} type="checkbox" />
              <span />
              <span className="visually-hidden">Enable alarm sound</span>
            </label>
          </div>
          {!preferences.soundEnabled && (
            <button className="reminder-secondary-button reminder-enable-sound-button" onClick={() => onEnableSound(true)} type="button">
              Enable alarm sound
            </button>
          )}
          <div className="reminder-sound-controls">
            <label>Sound
              <select value={preferences.tone} onChange={(event) => onUpdatePreferences({ tone: event.target.value })}>
                <option value="soft-chime">Soft chime</option>
                <option value="warm-bell">Warm bell</option>
                <option value="calm-pulse">Calm pulse</option>
              </select>
            </label>
            <label className="reminder-volume-control">Volume
              <input aria-label="Alarm volume" max="1" min="0" onChange={(event) => onUpdatePreferences({ volume: Number(event.target.value) })} step="0.05" type="range" value={preferences.volume} />
              <span>{Math.round(preferences.volume * 100)}%</span>
            </label>
            <button className="reminder-secondary-button reminder-preview-button" onClick={onPreviewSound} type="button"><Icon name="pulse" size={15} /> Preview</button>
          </div>
          {(audioError || reminderError || notificationError) && (
            <p className="reminder-settings-error" role="alert">{audioError || reminderError || notificationError}</p>
          )}
          <p className="reminder-browser-note">Sound needs a user gesture in some browsers. Use Preview to unlock audio after reloading.</p>
        </section>
      </div>

      <div className="reminder-content-grid">
        <section className="reminder-calendar-card">
          <div className="reminder-card-heading reminder-calendar-heading">
            <div><h2>Medicine calendar</h2><p>Saved schedule across your active medicine dates.</p></div>
            <div className="calendar-month-controls">
              <button aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} type="button">‹</button>
              <strong>{new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(month)}</strong>
              <button aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} type="button">›</button>
            </div>
          </div>
          <div className="reminder-calendar-grid" role="grid" aria-label="Medicine schedule calendar">
            {weekdays.map((day) => <span className="calendar-weekday" key={day} role="columnheader">{day}</span>)}
            {calendarDays.map((date) => {
              const dateKey = localDateValue(date)
              const count = scheduledForDate(date, medicines).length
              const selected = dateKey === selectedDate
              const inMonth = date.getMonth() === month.getMonth()
              return (
                <button
                  aria-label={`${dateKey}${count ? `, ${count} scheduled doses` : ''}`}
                  aria-pressed={selected}
                  className={`calendar-day${inMonth ? '' : ' outside-month'}${selected ? ' selected' : ''}${dateKey === today ? ' today' : ''}`}
                  key={dateKey}
                  onClick={() => setSelectedDate(dateKey)}
                  role="gridcell"
                  type="button"
                >
                  <span>{date.getDate()}</span>
                  {count > 0 && <i className="calendar-dose-dots">{Array.from({ length: Math.min(count, 3) }, (_, index) => <b key={index} />)}</i>}
                </button>
              )
            })}
          </div>
          <div className="calendar-legend"><span><i /> Scheduled doses</span><span><i className="calendar-today-dot" /> Today</span></div>
          <div className="calendar-selected-schedule">
            <strong>{new Intl.DateTimeFormat(undefined, { dateStyle: 'full' }).format(new Date(`${selectedDate}T12:00:00`))}</strong>
            {selectedSchedules.length
              ? selectedSchedules.map(({ medicine, reminder, key }) => (
                <div className="calendar-selected-row" key={key}>
                  <span>{reminder.time}</span><Icon name="capsule" size={15} />
                  <strong>{medicine.name}</strong><small>{medicine.dosage}</small>
                </div>
              ))
              : <p>No active medicine reminders scheduled for this date.</p>}
          </div>
        </section>

        <section className="reminder-history-card">
          <div className="reminder-card-heading">
            <div><h2>Recent reminder history</h2><p>Last 30 days · saved to your account</p></div>
            <span className="history-heading-icon"><Icon name="clock" size={17} /></span>
          </div>
          {history.length ? (
            <div className="reminder-history-list">
              {history.map((event) => (
                <article className="reminder-history-row" key={event.id}>
                  <span className={`history-status-icon ${event.status === 'taken' ? 'history-taken' : 'history-missed'}`}>
                    <Icon name={event.status === 'taken' ? 'check' : 'clock'} size={15} />
                  </span>
                  <div className="reminder-history-copy">
                    <strong>{event.medicine.name}</strong>
                    <span>{event.medicine.dosage} · {new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(event.scheduledAt))} at {formatTime(event.scheduledAt)}</span>
                  </div>
                  <span className={`history-status-label ${event.status}`}>{event.resolution === 'skipped' ? 'Skipped' : event.status === 'taken' ? 'Taken' : 'Missed'}</span>
                </article>
              ))}
            </div>
          ) : (
            <div className="reminder-history-empty"><Icon name="clock" size={21} /><strong>No completed reminders yet</strong><span>Taken and missed doses will appear here.</span></div>
          )}
          {reminderError && <p className="reminder-settings-error" role="alert">{reminderError}</p>}
        </section>
      </div>
    </section>
  )
}

export default ReminderCenter
