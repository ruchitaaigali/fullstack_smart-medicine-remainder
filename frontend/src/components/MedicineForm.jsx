import { useState } from 'react'

function localDateValue(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function MedicineForm({ onSubmit, onCancel }) {
  const [values, setValues] = useState({
    name: '',
    dosage: '',
    type: 'tablet',
    times: ['08:00'],
    startDate: localDateValue(),
    endDate: '',
    foodRelation: 'any',
    instructions: '',
  })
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
      setValues((current) => ({ ...current, times: [...current.times, '12:00'] }))
    }
  }

  function removeTime(index) {
    setValues((current) => ({
      ...current,
      times: current.times.filter((_, timeIndex) => timeIndex !== index),
    }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    const now = new Date()
    const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    const pastTimes = values.startDate <= localDateValue(now)
      ? values.times.filter((time) => time < currentTime)
      : []

    if (pastTimes.length && !window.confirm(
      `${pastTimes.join(', ')} has already passed today. Save this daily reminder for its next occurrence tomorrow?`,
    )) {
      return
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
          <p>These are daily times in Asia/Kolkata time.</p>
          <div className="time-input-list">
            {values.times.map((time, index) => (
              <div className="time-input-row" key={`time-${index}`}>
                <input aria-label={`Reminder time ${index + 1}`} onChange={(event) => updateTime(index, event.target.value)} required type="time" value={time} />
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
        <button className="primary-button" disabled={submitting} type="submit">{submitting ? 'Saving…' : 'Save medicine'}</button>
      </div>
    </form>
  )
}

export default MedicineForm
