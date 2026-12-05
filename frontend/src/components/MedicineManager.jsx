import { useState } from 'react'
import Icon from './Icon.jsx'
import MedicineForm from './MedicineForm.jsx'

const typeLabels = {
  tablet: 'Tablet',
  capsule: 'Capsule',
  syrup: 'Syrup',
  injection: 'Injection',
  drops: 'Drops',
  other: 'Other',
}

const foodLabels = {
  any: '',
  before_food: 'Before food',
  after_food: 'After food',
}

function formatDate(value) {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(year, month - 1, day))
}

function MedicineManager({
  medicines,
  loading,
  onAdd,
  onAddReminderTime,
  onDelete,
  onToggleReminder,
  showForm,
  onShowForm,
  onHideForm,
  permission,
  onEnableNotifications,
  actionError,
}) {
  const [busyMedicineId, setBusyMedicineId] = useState('')
  const [formError, setFormError] = useState('')
  const [addingTimeMedicineId, setAddingTimeMedicineId] = useState('')
  const [newReminderTime, setNewReminderTime] = useState('')

  async function saveMedicine(values) {
    setFormError('')
    await onAdd(values)
    onHideForm()
  }

  async function enableNotifications() {
    setFormError('')
    try {
      await onEnableNotifications()
    } catch (error) {
      setFormError(error.message)
    }
  }

  async function deleteMedicine(medicine) {
    const confirmed = window.confirm(`Delete ${medicine.name}, all its reminders, and its reminder history? This cannot be undone.`)
    if (!confirmed) return

    setBusyMedicineId(medicine.id)
    try {
      await onDelete(medicine.id)
    } catch (error) {
      setFormError(error.message)
    } finally {
      setBusyMedicineId('')
    }
  }

  async function toggleReminder(medicine, enabled) {
    setBusyMedicineId(medicine.id)
    try {
      await onToggleReminder(medicine.id, enabled)
    } catch (error) {
      setFormError(error.message)
    } finally {
      setBusyMedicineId('')
    }
  }

  async function addReminderTime(event, medicine) {
    event.preventDefault()
    setBusyMedicineId(medicine.id)
    setFormError('')
    try {
      await onAddReminderTime(medicine.id, newReminderTime)
      setAddingTimeMedicineId('')
      setNewReminderTime('')
    } catch (error) {
      setFormError(error.message)
    } finally {
      setBusyMedicineId('')
    }
  }

  return (
    <section className="medicines-page">
      <div className="medicines-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-dot" /> YOUR PERSONAL MEDICINE LIST</div>
          <h1>My medicines</h1>
          <p className="welcome-copy">Keep your schedule close and your routine simple.</p>
        </div>
        <button className="primary-button add-medicine-button" onClick={() => { setFormError(''); onShowForm() }} type="button">
          <Icon name="plus" size={17} /> Add medicine
        </button>
      </div>

      <section className="notification-settings">
        <span className="notification-settings-icon"><Icon name="bell" size={19} /></span>
        <div className="notification-settings-copy">
          <strong>Browser reminders</strong>
          <span>
            {permission === 'granted'
              ? 'Alerts work while Medinest is open. Background-tab delivery depends on browser and OS settings; closed-browser alerts need a push service.'
              : permission === 'denied'
                ? 'Notifications are blocked by your browser. Update site permissions to enable them.'
                : permission === 'unsupported'
                  ? 'This browser does not support desktop notifications.'
                  : 'Allow browser notifications for scheduled medicine reminders.'}
          </span>
        </div>
        {permission === 'default' && <button className="secondary-button notification-enable" onClick={enableNotifications} type="button">Enable notifications</button>}
        {permission === 'granted' && <span className="permission-badge">ENABLED</span>}
      </section>

      {actionError && <p className="form-error page-error" role="alert">{actionError}</p>}
      {formError && <p className="form-error page-error" role="alert">{formError}</p>}

      {showForm && (
        <section className="medicine-form-panel">
          <div className="panel-title-row">
            <div><h2>Add a medicine</h2><p>Set the schedule you want to remember.</p></div>
            <button className="close-form-button" onClick={onHideForm} type="button" aria-label="Close medicine form">×</button>
          </div>
          <MedicineForm onSubmit={saveMedicine} onCancel={onHideForm} />
        </section>
      )}

      <div className="medicine-list-heading">
        <div><h2>Your list</h2><span>{medicines.length} {medicines.length === 1 ? 'medicine' : 'medicines'}</span></div>
      </div>

      {loading ? (
        <div className="empty-medicines"><span className="empty-icon"><Icon name="capsule" size={23} /></span><strong>Loading your medicines…</strong></div>
      ) : medicines.length === 0 ? (
        <div className="empty-medicines">
          <span className="empty-icon"><Icon name="capsule" size={23} /></span>
          <strong>Your medicine list is empty</strong>
          <p>Add your first medicine and set the times you’d like to be reminded.</p>
          {!showForm && <button className="secondary-button" onClick={onShowForm} type="button">Add your first medicine</button>}
        </div>
      ) : (
        <div className="medicine-card-grid">
          {medicines.map((medicine) => {
            const remindersEnabled = medicine.reminders.length > 0 && medicine.reminders.every((reminder) => reminder.enabled)
            return (
              <article className="medicine-card" key={medicine.id}>
                <div className="medicine-card-heading">
                  <span className="medicine-type-icon"><Icon name="capsule" size={20} /></span>
                  <div className="medicine-name-group"><h3>{medicine.name}</h3><span>{typeLabels[medicine.type]} · {medicine.dosage}</span></div>
                  <button className="delete-medicine-button" disabled={busyMedicineId === medicine.id} onClick={() => deleteMedicine(medicine)} type="button" aria-label={`Delete ${medicine.name}`} title="Delete medicine"><Icon name="trash" size={17} /></button>
                </div>
                <div className="medicine-card-details">
                  <div className="medicine-detail-label"><Icon name="clock" size={15} /> REMINDER TIMES</div>
                  <div className="reminder-time-chips">
                    {medicine.reminders.map((reminder) => (
                      <span className={`reminder-time-chip${reminder.enabled ? '' : ' muted'}`} key={reminder.id}>{reminder.time}</span>
                    ))}
                  </div>
                  {medicine.reminders.length < 6 && (
                    addingTimeMedicineId === medicine.id ? (
                      <form className="add-reminder-time-form" onSubmit={(event) => addReminderTime(event, medicine)}>
                        <input
                          aria-label={`New reminder time for ${medicine.name}`}
                          onChange={(event) => setNewReminderTime(event.target.value)}
                          required
                          type="time"
                          value={newReminderTime}
                        />
                        <button className="add-reminder-time-save" disabled={busyMedicineId === medicine.id} type="submit">
                          {busyMedicineId === medicine.id ? 'Saving…' : 'Save time'}
                        </button>
                        <button
                          className="add-reminder-time-cancel"
                          onClick={() => { setAddingTimeMedicineId(''); setNewReminderTime('') }}
                          type="button"
                        >Cancel</button>
                      </form>
                    ) : (
                      <button
                        className="add-reminder-time-trigger"
                        disabled={busyMedicineId === medicine.id}
                        onClick={() => { setFormError(''); setNewReminderTime(''); setAddingTimeMedicineId(medicine.id) }}
                        type="button"
                      >+ Add reminder time</button>
                    )
                  )}
                  <div className="medicine-date-row">
                    <span>From {formatDate(medicine.startDate)}</span>
                    {medicine.endDate && <span>Until {formatDate(medicine.endDate)}</span>}
                  </div>
                  {foodLabels[medicine.foodRelation] && <span className="food-instruction">{foodLabels[medicine.foodRelation]}</span>}
                  {medicine.instructions && <p className="medicine-instructions">{medicine.instructions}</p>}
                </div>
                <div className="medicine-card-footer">
                  <span className={`reminder-state${remindersEnabled ? ' on' : ''}`}><span />{remindersEnabled ? 'Reminders on' : 'Reminders off'}</span>
                  <button
                    className={`toggle-switch${remindersEnabled ? ' active' : ''}`}
                    disabled={busyMedicineId === medicine.id || medicine.reminders.length === 0}
                    onClick={() => toggleReminder(medicine, !remindersEnabled)}
                    type="button"
                    role="switch"
                    aria-checked={remindersEnabled}
                    aria-label={`${remindersEnabled ? 'Disable' : 'Enable'} reminders for ${medicine.name}`}
                  ><span /></button>
                </div>
              </article>
            )
          })}
        </div>
      )}
      <p className="medicine-safety-note"><Icon name="shield" size={15} /> Use this app to organize reminders, not to change medical advice from your healthcare professional.</p>
    </section>
  )
}

export default MedicineManager
