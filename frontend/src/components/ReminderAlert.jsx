import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { reminderTimeZone } from '../utils/reminderTime.js'
import './ReminderAlert.css'

function formatScheduledTime(value) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: reminderTimeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(new Date(value))
}

function ReminderAlert({ events, onAction, actionError, audioError, soundEnabled, onEnableSound }) {
  const [busyEventId, setBusyEventId] = useState('')
  const [celebratingEventId, setCelebratingEventId] = useState('')
  const celebrationTimer = useRef(null)

  useEffect(() => () => {
    if (celebrationTimer.current) window.clearTimeout(celebrationTimer.current)
  }, [])

  if (!events.length) return null

  async function handleAction(event, action, snoozeMinutes) {
    setBusyEventId(event.id)
    try {
      const succeeded = await onAction(event, action, snoozeMinutes)
      if (succeeded && action === 'taken') {
        setCelebratingEventId(event.id)
        if (celebrationTimer.current) window.clearTimeout(celebrationTimer.current)
        celebrationTimer.current = window.setTimeout(() => setCelebratingEventId(''), 1800)
      }
    } finally {
      setBusyEventId('')
    }
  }

  return (
    <div className="reminder-alert-backdrop">
      <section className="reminder-alert" role="dialog" aria-modal="true" aria-labelledby="reminder-alert-title">
        <div className="reminder-alert-orb reminder-alert-orb-one" />
        <div className="reminder-alert-orb reminder-alert-orb-two" />
        <header className="reminder-alert-header">
          <span className="reminder-alert-icon"><Icon name="bell" size={21} /></span>
          <div>
            <span className="reminder-alert-kicker">A GENTLE MOMENT FOR YOU</span>
            <h2 id="reminder-alert-title">It’s time for your medicine</h2>
            <p>{events.length === 1 ? 'Your scheduled reminder is due now.' : `${events.length} reminders are due now.`}</p>
          </div>
          {(!soundEnabled || audioError) && (
            <button className="reminder-alert-enable-sound" onClick={onEnableSound} type="button">
              <Icon name="pulse" size={14} /> {audioError ? 'Retry sound' : 'Enable sound'}
            </button>
          )}
        </header>

        <div className="reminder-alert-list">
          {events.map((event) => (
            <article className="reminder-alert-item" key={event.id}>
              <span className="reminder-alert-medicine-icon"><Icon name="capsule" size={22} /></span>
              <div className="reminder-alert-medicine">
                <strong>{event.medicine.name}</strong>
                <span>{event.medicine.dosage} <i /> {formatScheduledTime(event.scheduledAt)}</span>
              </div>
              <span className="reminder-alert-due">DUE NOW</span>
              <div className="reminder-alert-actions">
                <button className="reminder-taken-button" disabled={busyEventId === event.id} onClick={() => handleAction(event, 'taken')} type="button">
                  <Icon name="check" size={16} /> Taken
                </button>
                <button className="reminder-snooze-button" disabled={busyEventId === event.id} onClick={() => handleAction(event, 'snooze', 5)} type="button">
                  <Icon name="clock" size={16} /> Snooze 5 min
                </button>
                <button className="reminder-snooze-button" disabled={busyEventId === event.id} onClick={() => handleAction(event, 'snooze', 10)} type="button">
                  <Icon name="clock" size={16} /> Snooze 10 min
                </button>
                <button className="reminder-skip-button" disabled={busyEventId === event.id} onClick={() => handleAction(event, 'skip')} type="button">Skip</button>
              </div>
              {celebratingEventId === event.id && (
                <div className="reminder-confetti" aria-hidden="true">
                  {Array.from({ length: 18 }, (_, index) => (
                    <i key={index} style={{ '--confetti-index': index }} />
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
        {(actionError || audioError) && <p className="reminder-alert-error" role="alert">{actionError || audioError}</p>}
        <p className="reminder-alert-footnote">Follow the dose instructions provided by your healthcare professional.</p>
      </section>
    </div>
  )
}

export default ReminderAlert
