import { useEffect, useMemo, useState } from 'react'
import Icon from './Icon.jsx'
import MedicineForm from './MedicineForm.jsx'
import { getZonedParts, reminderTimeZone } from '../utils/reminderTime.js'
import './ReminderCenter.css'

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const pendingStatuses = new Set(['upcoming', 'due', 'snoozed'])

function localDateValue(date) {
  return getZonedParts(date).date
}

function dateFromLocalDate(value) {
  return new Date(`${value}T12:00:00Z`)
}

function formatTime(value) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: reminderTimeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(value))
}

function formatScheduledTime(value) {
  const [hours, minutes] = value.split(':').map(Number)
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`
}

function formatDate(value, options) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: reminderTimeZone,
    ...options,
  }).format(dateFromLocalDate(value))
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
  const year = month.getUTCFullYear()
  const monthIndex = month.getUTCMonth()
  const firstDay = new Date(Date.UTC(year, monthIndex, 1))
  const mondayOffset = (firstDay.getUTCDay() + 6) % 7
  const gridStart = new Date(Date.UTC(year, monthIndex, 1 - mondayOffset, 12))
  return Array.from({ length: 42 }, (_, index) => (
    new Date(Date.UTC(
      gridStart.getUTCFullYear(),
      gridStart.getUTCMonth(),
      gridStart.getUTCDate() + index,
      12,
    ))
  ))
}

function isMedicineActive(medicine, localDate) {
  const start = medicine.startDate.slice(0, 10)
  const end = medicine.endDate ? medicine.endDate.slice(0, 10) : null
  return start <= localDate && (!end || end >= localDate)
}

function medicineValues(medicine) {
  return {
    name: medicine.name,
    dosage: medicine.dosage,
    type: medicine.type,
    times: medicine.reminders.map((reminder) => reminder.time),
    startDate: medicine.startDate,
    endDate: medicine.endDate,
    foodRelation: medicine.foodRelation,
    instructions: medicine.instructions,
  }
}

function ReminderCenter({
  medicines,
  loading,
  events,
  onAddMedicine,
  onUpdateMedicine,
  onDeleteMedicine,
  onToggleMedicineReminder,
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
  const [now, setNow] = useState(() => Date.now())
  const [month, setMonth] = useState(() => {
    const nowParts = getZonedParts(new Date(now))
    return new Date(Date.UTC(nowParts.year, nowParts.month - 1, 1, 12))
  })
  const [selectedDate, setSelectedDate] = useState(() => localDateValue(new Date()))
  const [permissionError, setPermissionError] = useState('')
  const [actionError, setActionError] = useState('')
  const [busyMedicineId, setBusyMedicineId] = useState('')
  const [formState, setFormState] = useState(null)

  useEffect(() => {
    const intervalId = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(intervalId)
  }, [])

  const currentDate = localDateValue(new Date(now))
  const todayEvents = events.filter((event) => event.localDate === currentDate)
  const completedSchedule = todayEvents.filter((event) => (
    Date.parse(event.scheduledAt) <= now || event.status !== 'upcoming'
  ))
  const takenToday = completedSchedule.filter((event) => event.status === 'taken').length
  const completion = completedSchedule.length
    ? Math.round((takenToday / completedSchedule.length) * 100)
    : 0
  const upcoming = useMemo(() => events
    .filter((event) => pendingStatuses.has(event.status))
    .sort((left, right) => new Date(left.nextDueAt) - new Date(right.nextDueAt)), [events])
  const nextEvent = upcoming[0]
  const calendarDays = useMemo(() => buildCalendarDays(month), [month])
  const history = events
    .filter((event) => event.status === 'taken' || event.status === 'missed')
    .sort((left, right) => new Date(right.scheduledAt) - new Date(left.scheduledAt))
    .slice(0, 25)
  const selectedSchedules = scheduledForDate(dateFromLocalDate(selectedDate), medicines)
  const liveClock = new Intl.DateTimeFormat('en-IN', {
    timeZone: reminderTimeZone,
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(new Date(now))
  const liveDate = new Intl.DateTimeFormat('en-IN', {
    timeZone: reminderTimeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(now))
  const monthLabel = new Intl.DateTimeFormat('en-IN', {
    timeZone: reminderTimeZone,
    month: 'long',
    year: 'numeric',
  }).format(month)

  async function enableNotifications() {
    setPermissionError('')
    try {
      await onEnableNotifications()
    } catch (error) {
      setPermissionError(error.message)
    }
  }

  async function saveMedicine(values) {
    if (formState.medicine) {
      await onUpdateMedicine(formState.medicine.id, values)
    } else {
      await onAddMedicine(values)
    }
    setFormState(null)
  }

  async function deleteMedicine(medicine) {
    if (!window.confirm(`Delete ${medicine.name}, all its reminders, and its reminder history? This cannot be undone.`)) {
      return
    }

    setActionError('')
    setBusyMedicineId(medicine.id)
    try {
      await onDeleteMedicine(medicine.id)
    } catch (error) {
      setActionError(error.message)
    } finally {
      setBusyMedicineId('')
    }
  }

  async function toggleMedicine(medicine, enabled) {
    setActionError('')
    setBusyMedicineId(medicine.id)
    try {
      await onToggleMedicineReminder(medicine.id, enabled)
    } catch (error) {
      setActionError(error.message)
    } finally {
      setBusyMedicineId('')
    }
  }

  const modalMedicine = formState?.medicine || null
  const modalValues = modalMedicine ? medicineValues(modalMedicine) : undefined

  return (
    <section className="reminder-center">
      <header className="reminder-page-hero">
        <div className="reminder-page-intro">
          <div className="eyebrow"><span className="eyebrow-dot" /> YOUR DAILY CARE RHYTHM</div>
          <h1>Medicine reminders</h1>
          <p>One calm place to plan, track, and stay on time with your medicines.</p>
        </div>
        <div className="reminder-page-hero-actions">
          <div className="reminder-live-clock" aria-label={`Current India time ${liveClock}`}>
            <span><Icon name="clock" size={14} /> LIVE · IST</span>
            <strong>{liveClock}</strong>
            <time>{liveDate}</time>
          </div>
          <button className="reminder-primary-button" onClick={() => setFormState({ mode: 'add' })} type="button">
            <Icon name="plus" size={17} /> Add reminder
          </button>
        </div>
      </header>

      {actionError && <p className="reminder-settings-error" role="alert">{actionError}</p>}

      <section className="reminder-overview-grid" aria-label="Reminder overview">
        <article className="reminder-overview-card reminder-overview-next">
          <span className="reminder-overview-icon"><Icon name="clock" size={18} /></span>
          <span className="reminder-overview-label">{nextEvent?.status === 'due' ? 'DOSE DUE NOW' : 'NEXT DOSE'}</span>
          <strong className="reminder-overview-value">
            {nextEvent ? countdown(nextEvent.nextDueAt, now) : 'All clear'}
          </strong>
          <span className="reminder-overview-detail">
            {nextEvent
              ? `${nextEvent.medicine.name} · ${formatTime(nextEvent.nextDueAt)}`
              : 'No upcoming reminders in the next 7 days.'}
          </span>
        </article>
        <article className="reminder-overview-card">
          <span className="reminder-overview-icon reminder-overview-icon-blue"><Icon name="calendar" size={18} /></span>
          <span className="reminder-overview-label">TODAY’S SCHEDULE</span>
          <strong className="reminder-overview-value">{todayEvents.length}</strong>
          <span className="reminder-overview-detail">{todayEvents.filter((event) => event.status === 'due').length} due now · {todayEvents.filter((event) => event.status === 'missed').length} missed</span>
        </article>
        <article className="reminder-overview-card">
          <span className="reminder-overview-icon reminder-overview-icon-green"><Icon name="check" size={18} /></span>
          <span className="reminder-overview-label">DOSES COMPLETED</span>
          <strong className="reminder-overview-value">{completion}<small>%</small></strong>
          <div className="reminder-progress-track"><span style={{ width: `${completion}%` }} /></div>
          <span className="reminder-overview-detail">{takenToday} of {completedSchedule.length} due doses taken</span>
        </article>
      </section>

      <section className="reminder-page-section">
        <div className="reminder-section-heading">
          <div>
            <h2>Your medicine plan</h2>
            <p>Edit a schedule any time; saved dose history stays in your account.</p>
          </div>
          <span className="reminder-section-count">{medicines.length} {medicines.length === 1 ? 'medicine' : 'medicines'}</span>
        </div>
        {loading ? (
          <div className="reminder-empty-state"><span className="loading-spinner" /> Loading your medicine plan…</div>
        ) : medicines.length ? (
          <div className="reminder-medicine-grid">
            {medicines.map((medicine) => {
              const isActiveToday = isMedicineActive(medicine, currentDate)
              const enabled = medicine.reminders.length > 0 && medicine.reminders.every((reminder) => reminder.enabled)
              const medicineNextEvent = upcoming.find((event) => event.medicine.id === medicine.id)
              return (
                <article className="reminder-medicine-card" key={medicine.id}>
                  <div className="reminder-medicine-card-top">
                    <span className="reminder-medicine-icon"><Icon name="capsule" size={21} /></span>
                    <div className="reminder-medicine-title">
                      <h3>{medicine.name}</h3>
                      <span>{medicine.dosage} · {medicine.type}</span>
                    </div>
                    <span className={`reminder-active-pill${enabled && isActiveToday ? ' active' : ''}`}>
                      {enabled && isActiveToday ? 'Active' : enabled ? 'Scheduled' : 'Inactive'}
                    </span>
                  </div>
                  <div className="reminder-medicine-times">
                    <span className="reminder-card-label"><Icon name="clock" size={14} /> DAILY TIMES · IST</span>
                    <div className="reminder-time-pills">
                      {medicine.reminders.map((reminder) => (
                        <span className={`reminder-time-pill${reminder.enabled ? '' : ' disabled'}`} key={reminder.id}>
                          {formatScheduledTime(reminder.time)}
                        </span>
                      ))}
                      {!medicine.reminders.length && <span className="reminder-card-muted">No times saved</span>}
                    </div>
                  </div>
                  <div className="reminder-next-dose">
                    <span className="reminder-card-label"><Icon name="bell" size={14} /> NEXT REMINDER</span>
                    <strong>
                      {medicineNextEvent
                        ? medicineNextEvent.status === 'due'
                          ? `Due now · ${formatTime(medicineNextEvent.nextDueAt)}`
                          : `${formatTime(medicineNextEvent.nextDueAt)} · ${formatDate(medicineNextEvent.localDate, { month: 'short', day: 'numeric' })}`
                        : isActiveToday ? 'No upcoming dose' : 'Outside active dates'}
                    </strong>
                  </div>
                  <div className="reminder-medicine-card-footer">
                    <label className="reminder-switch">
                      <input
                        checked={enabled}
                        disabled={busyMedicineId === medicine.id || !medicine.reminders.length}
                        onChange={(event) => toggleMedicine(medicine, event.target.checked)}
                        type="checkbox"
                      />
                      <span />
                      <span className="visually-hidden">{enabled ? 'Disable' : 'Enable'} reminders for {medicine.name}</span>
                    </label>
                    <span className="reminder-toggle-caption">{enabled ? 'Reminders on' : 'Reminders off'}</span>
                    <div className="reminder-card-actions">
                      <button
                        aria-label={`Edit ${medicine.name} reminder`}
                        className="reminder-icon-button"
                        onClick={() => setFormState({ mode: 'edit', medicine })}
                        type="button"
                      ><Icon name="edit" size={15} /> Edit</button>
                      <button
                        aria-label={`Delete ${medicine.name}`}
                        className="reminder-icon-button reminder-delete-button"
                        disabled={busyMedicineId === medicine.id}
                        onClick={() => deleteMedicine(medicine)}
                        type="button"
                      ><Icon name="trash" size={15} /> Delete</button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        ) : (
          <div className="reminder-empty-state">
            <span className="reminder-empty-icon"><Icon name="capsule" size={24} /></span>
            <strong>Your reminder plan starts here</strong>
            <span>Add a medicine and choose its daily time, frequency, and date range.</span>
            <button className="reminder-secondary-button" onClick={() => setFormState({ mode: 'add' })} type="button">
              <Icon name="plus" size={15} /> Create first reminder
            </button>
          </div>
        )}
      </section>

      <div className="reminder-dashboard-grid">
        <section className="reminder-today-card">
          <div className="reminder-section-heading reminder-card-heading">
            <div>
              <span className="reminder-card-kicker">{formatDate(currentDate, { weekday: 'long', month: 'long', day: 'numeric' })} · IST</span>
              <h2>Today’s doses</h2>
            </div>
            <span className="reminder-today-count">{todayEvents.length}</span>
          </div>
          {todayEvents.length ? (
            <div className="reminder-today-list">
              {[...todayEvents].sort((left, right) => new Date(left.scheduledAt) - new Date(right.scheduledAt)).map((event) => (
                <article className={`reminder-today-row status-${event.status}`} key={event.id}>
                  <span className="reminder-today-time">{formatTime(event.scheduledAt)}</span>
                  <span className="reminder-timeline-dot"><i /></span>
                  <span className="reminder-today-medicine">
                    <strong>{event.medicine.name}</strong>
                    <small>{event.medicine.dosage}</small>
                  </span>
                  <span className={`reminder-event-status status-${event.status}`}>
                    {event.resolution === 'skipped' ? 'Skipped' : event.status === 'snoozed' ? 'Snoozed' : event.status}
                  </span>
                </article>
              ))}
            </div>
          ) : (
            <div className="reminder-panel-empty">
              <Icon name="calendar" size={21} />
              <span>No doses scheduled for today.</span>
            </div>
          )}
        </section>

        <section className="reminder-preferences-card">
          <div className="reminder-section-heading reminder-card-heading">
            <div><h2>Notifications & sound</h2><p>Alerts work while this app is open.</p></div>
            <span className="reminder-settings-icon"><Icon name="bell" size={17} /></span>
          </div>
          <div className="reminder-preference-row">
            <div>
              <strong>{permission === 'granted' ? 'Browser notifications enabled' : permission === 'denied' ? 'Notifications blocked' : permission === 'unsupported' ? 'Notifications unavailable' : 'Enable browser notifications'}</strong>
              <span>{permission === 'granted'
                ? 'Your browser can show scheduled dose alerts.'
                : permission === 'denied'
                  ? 'Allow notifications in your browser’s site settings.'
                  : permission === 'unsupported'
                    ? 'This browser does not support desktop notifications.'
                    : 'Allow alerts for upcoming medicines.'}</span>
            </div>
            {permission === 'default' && <button className="reminder-secondary-button" onClick={enableNotifications} type="button">Enable</button>}
            {permission === 'granted' && <span className="reminder-enabled-badge">ON</span>}
          </div>
          {permissionError && <p className="reminder-settings-error" role="alert">{permissionError}</p>}
          <div className="reminder-preference-row reminder-sound-row">
            <div><strong>Repeat alarm sound</strong><span>Repeats while a dose is due until you act.</span></div>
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
            <label>Alarm tone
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
            <button className="reminder-secondary-button reminder-preview-button" onClick={onPreviewSound} type="button">
              <Icon name="pulse" size={14} /> Preview
            </button>
          </div>
          {(audioError || reminderError || notificationError) && (
            <p className="reminder-settings-error" role="alert">{audioError || reminderError || notificationError}</p>
          )}
          <p className="reminder-browser-note">Enable sound and preview it once after loading this page so your browser allows playback.</p>
        </section>
      </div>

      <div className="reminder-bottom-grid">
        <section className="reminder-calendar-card">
          <div className="reminder-section-heading reminder-calendar-heading">
            <div><h2>Medicine calendar</h2><p>Your saved schedules across active dates.</p></div>
            <div className="calendar-month-controls">
              <button
                aria-label="Previous month"
                onClick={() => setMonth(new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() - 1, 1, 12)))}
                type="button"
              >‹</button>
              <strong>{monthLabel}</strong>
              <button
                aria-label="Next month"
                onClick={() => setMonth(new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1, 12)))}
                type="button"
              >›</button>
            </div>
          </div>
          <div className="reminder-calendar-grid" role="grid" aria-label="Medicine schedule calendar">
            {weekdays.map((day) => <span className="calendar-weekday" key={day} role="columnheader">{day}</span>)}
            {calendarDays.map((date) => {
              const dateKey = localDateValue(date)
              const count = scheduledForDate(date, medicines).length
              const selected = dateKey === selectedDate
              const inMonth = date.getUTCMonth() === month.getUTCMonth()
              return (
                <button
                  aria-label={`${dateKey}${count ? `, ${count} scheduled doses` : ''}`}
                  aria-pressed={selected}
                  className={`calendar-day${inMonth ? '' : ' outside-month'}${selected ? ' selected' : ''}${dateKey === currentDate ? ' today' : ''}`}
                  key={dateKey}
                  onClick={() => setSelectedDate(dateKey)}
                  role="gridcell"
                  type="button"
                >
                  <span>{date.getUTCDate()}</span>
                  {count > 0 && <i className="calendar-dose-dots">{Array.from({ length: Math.min(count, 3) }, (_, index) => <b key={index} />)}</i>}
                </button>
              )
            })}
          </div>
          <div className="calendar-legend"><span><i /> Scheduled doses</span><span><i className="calendar-today-dot" /> Today · IST</span></div>
          <div className="calendar-selected-schedule">
            <strong>{formatDate(selectedDate, { dateStyle: 'full' })}</strong>
            {selectedSchedules.length
              ? selectedSchedules.map(({ medicine, reminder, key }) => (
                <div className="calendar-selected-row" key={key}>
                  <span>{formatScheduledTime(reminder.time)}</span><Icon name="capsule" size={15} />
                  <strong>{medicine.name}</strong><small>{medicine.dosage}</small>
                </div>
              ))
              : <p>No active medicine reminders scheduled for this date.</p>}
          </div>
        </section>

        <section className="reminder-history-card">
          <div className="reminder-section-heading reminder-card-heading">
            <div><h2>Recent dose history</h2><p>Last 30 days · saved to your account</p></div>
            <span className="reminder-settings-icon"><Icon name="clock" size={17} /></span>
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
                    <span>{event.medicine.dosage} · {formatDate(event.localDate, { month: 'short', day: 'numeric' })} at {formatTime(event.scheduledAt)}</span>
                  </div>
                  <span className={`history-status-label ${event.status}`}>
                    {event.resolution === 'skipped' ? 'Skipped' : event.status === 'taken' ? 'Taken' : 'Missed'}
                  </span>
                </article>
              ))}
            </div>
          ) : (
            <div className="reminder-history-empty"><Icon name="clock" size={21} /><strong>No completed doses yet</strong><span>Taken and missed doses will appear here.</span></div>
          )}
        </section>
      </div>

      {formState && (
        <div className="reminder-form-backdrop">
          <section aria-labelledby="reminder-form-title" aria-modal="true" className="reminder-form-dialog" role="dialog">
            <header className="reminder-form-heading">
              <div>
                <span className="reminder-card-kicker">{formState.mode === 'edit' ? 'UPDATE YOUR PLAN' : 'BUILD YOUR PLAN'}</span>
                <h2 id="reminder-form-title">{formState.mode === 'edit' ? 'Edit medicine reminder' : 'Create medicine reminder'}</h2>
                <p>Times are saved in India Standard Time.</p>
              </div>
              <button aria-label="Close reminder form" className="reminder-form-close" onClick={() => setFormState(null)} type="button">×</button>
            </header>
            <MedicineForm
              key={modalMedicine?.id || 'new-reminder'}
              initialValues={modalValues}
              onCancel={() => setFormState(null)}
              onSubmit={saveMedicine}
              requireFutureTimes
              showFrequency
              submitLabel={modalMedicine ? 'Save changes' : 'Create reminder'}
            />
          </section>
        </div>
      )}
    </section>
  )
}

export default ReminderCenter
