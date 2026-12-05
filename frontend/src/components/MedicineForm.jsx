import { useState } from 'react'
import { getPastReminderTimes, getZonedParts } from '../utils/reminderTime.js'

function localDateValue(date = new Date()) {
  return getZonedParts(date).date
}

function frequencyForCount(count) {
  if (count === 1) return 'once'
  if (count === 2) return 'twice'
  if (count === 3) return 'three-times'
  return 'custom'
}

function timePartsFromValue(value) {
  if (!value) return { hour: '', minute: '', period: '' }
  const [hourValue, minute] = value.split(':')
  const hour24 = Number(hourValue)
  return {
    hour: String(hour24 % 12 || 12),
    minute,
    period: hour24 < 12 ? 'AM' : 'PM',
  }
}

function timeValueFromParts({ hour, minute, period }) {
  if (!hour || !minute || !period) return ''
  const hour12 = Number(hour) % 12
  const hour24 = hour12 + (period === 'PM' ? 12 : 0)
  return `${String(hour24).padStart(2, '0')}:${minute}`
}

function MedicineForm({
  onSubmit,
  onCancel,
  initialValues,
  showFrequency = false,
  requireFutureTimes = false,
  submitLabel,
}) {
  const [values, setValues] = useState(() => ({
    name: initialValues?.name || '',
    dosage: initialValues?.dosage || '',
    type: initialValues?.type || 'tablet',
    times: initialValues?.times || (showFrequency ? [''] : ['08:00']),
    startDate: initialValues?.startDate?.slice(0, 10) || localDateValue(),
    endDate: initialValues?.endDate?.slice(0, 10) || '',
    foodRelation: initialValues?.foodRelation || 'any',
    instructions: initialValues?.instructions || '',
  }))
  const [timeParts, setTimeParts] = useState(() => (
    initialValues?.times || (showFrequency ? [''] : ['08:00'])
  ).map(timePartsFromValue))
  const [frequency, setFrequency] = useState(() => frequencyForCount(initialValues?.times?.length || 1))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  function updateField(event) {
    const { name, value } = event.target
    setValues((current) => ({ ...current, [name]: value }))
  }

  function updateTime(index, value) {
    setValues((current) => ({
      ...current,
      times: current.times.map((time, timeIndex) => timeIndex === index ? value : time),
    }))
  }

  function addTime() {
    if (values.times.length < 6) {
      const newTime = showFrequency ? '' : '12:00'
      setValues((current) => ({ ...current, times: [...current.times, newTime] }))
      setTimeParts((current) => [...current, timePartsFromValue(newTime)])
      setFrequency(frequencyForCount(values.times.length + 1))
    }
  }

  function removeTime(index) {
    setValues((current) => ({
      ...current,
      times: current.times.filter((_, timeIndex) => timeIndex !== index),
    }))
    setTimeParts((current) => current.filter((_, timeIndex) => timeIndex !== index))
    setFrequency(frequencyForCount(values.times.length - 1))
  }

  function updateFrequency(event) {
    const nextFrequency = event.target.value
    setFrequency(nextFrequency)
    const count = { once: 1, twice: 2, 'three-times': 3 }[nextFrequency]
    if (!count) return

    setValues((current) => {
      const times = current.times.slice(0, count)
      while (times.length < count) times.push('')
      return { ...current, times }
    })
    setTimeParts((current) => {
      const parts = current.slice(0, count)
      while (parts.length < count) parts.push(timePartsFromValue(''))
      return parts
    })
  }

  function updateReminderTime(index, part, value) {
    const nextParts = { ...timeParts[index], [part]: value }
    setTimeParts((current) => current.map((parts, timeIndex) => (
      timeIndex === index ? nextParts : parts
    )))
    updateTime(index, timeValueFromParts(nextParts))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    const now = new Date()
    const pastTimes = getPastReminderTimes(values.times, values.startDate, now)
      .filter((time) => !initialValues?.times?.includes(time))

    if (pastTimes.length) {
      const message = `${pastTimes.join(', ')} has already passed today.`
      if (requireFutureTimes) {
        setError(`${message} Choose a future reminder time.`)
        return
      }
      if (!window.confirm(`${message} Save this daily reminder for its next occurrence tomorrow?`)) {
        return
      }
    }

    setSubmitting(true)

    try {
      await onSubmit({ ...values, endDate: values.endDate || null })
    } catch (submitError) {
      setError(submitError.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="medicine-form" onSubmit={handleSubmit}>
      <div className="form-grid">
        <label className="field-span">
          Medicine name
          <input autoFocus maxLength="100" name="name" onChange={updateField} placeholder="e.g. Vitamin D" required value={values.name} />
        </label>
        <label>
          Dosage
          <input maxLength="60" name="dosage" onChange={updateField} placeholder="e.g. 1 tablet" required value={values.dosage} />
        </label>
        <label>
          Medicine type
          <select name="type" onChange={updateField} value={values.type}>
            <option value="tablet">Tablet</option>
            <option value="capsule">Capsule</option>
            <option value="syrup">Syrup</option>
            <option value="injection">Injection</option>
            <option value="drops">Drops</option>
            <option value="other">Other</option>
          </select>
        </label>
        <label>
          Start date
          <input name="startDate" onChange={updateField} required type="date" value={values.startDate} />
        </label>
        <label>
          End date <span className="field-optional">Optional</span>
          <input min={values.startDate} name="endDate" onChange={updateField} type="date" value={values.endDate} />
        </label>
        <label className="field-span">
          Food instruction
          <select name="foodRelation" onChange={updateField} value={values.foodRelation}>
            <option value="any">No preference</option>
            <option value="before_food">Before food</option>
            <option value="after_food">After food</option>
          </select>
        </label>
        <fieldset className="time-fieldset field-span">
          <legend>Reminder times</legend>
          <p>{showFrequency
            ? 'Choose an hour, minute, and AM/PM. Times are saved in IST.'
            : 'Daily Asia/Kolkata time in 24-hour format (21:23 = 9:23 PM).'}</p>
          {showFrequency && (
            <label className="reminder-frequency-control">
              Frequency
              <select onChange={updateFrequency} value={frequency}>
                <option value="once">Once daily</option>
                <option value="twice">Twice daily</option>
                <option value="three-times">Three times daily</option>
                <option value="custom">Custom</option>
              </select>
            </label>
          )}
          <div className="time-input-list">
            {values.times.map((time, index) => (
              <div className="time-input-row" key={`time-${index}`}>
                {showFrequency ? (
                  <div className="reminder-time-selects">
                    <select
                      aria-label={`Hour for reminder time ${index + 1}`}
                      onChange={(event) => updateReminderTime(index, 'hour', event.target.value)}
                      required
                      value={timeParts[index]?.hour || ''}
                    >
                      <option value="">Hour</option>
                      {Array.from({ length: 12 }, (_, hourIndex) => String(hourIndex + 1)).map((hour) => (
                        <option key={hour} value={hour}>{hour}</option>
                      ))}
                    </select>
                    <select
                      aria-label={`Minute for reminder time ${index + 1}`}
                      onChange={(event) => updateReminderTime(index, 'minute', event.target.value)}
                      required
                      value={timeParts[index]?.minute || ''}
                    >
                      <option value="">Minute</option>
                      {Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, '0')).map((minute) => (
                        <option key={minute} value={minute}>{minute}</option>
                      ))}
                    </select>
                    <select
                      aria-label={`AM or PM for reminder time ${index + 1}`}
                      onChange={(event) => updateReminderTime(index, 'period', event.target.value)}
                      required
                      value={timeParts[index]?.period || ''}
                    >
                      <option value="">AM/PM</option>
                      <option value="AM">AM</option>
                      <option value="PM">PM</option>
                    </select>
                  </div>
                ) : (
                  <input aria-label={`Reminder time ${index + 1}`} onChange={(event) => updateTime(index, event.target.value)} required type="time" value={time} />
                )}
                {values.times.length > 1 && <button className="remove-time-button" onClick={() => removeTime(index)} type="button" aria-label={`Remove reminder time ${index + 1}`}>×</button>}
              </div>
            ))}
            {values.times.length < 6 && <button className="add-time-button" onClick={addTime} type="button">+ Add another time</button>}
          </div>
        </fieldset>
        <label className="field-span">
          Instructions <span className="field-optional">Optional</span>
          <textarea maxLength="500" name="instructions" onChange={updateField} placeholder="Any notes you want to remember" rows="3" value={values.instructions} />
        </label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions">
        <button className="secondary-button" onClick={onCancel} type="button">Cancel</button>
        <button className="primary-button" disabled={submitting} type="submit">{submitting ? 'Saving…' : submitLabel || 'Save medicine'}</button>
      </div>
    </form>
  )
}

export default MedicineForm
