import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ensureReminderEvents,
  fetchReminderEvents,
  updateReminderEvent,
} from '../services/api.js'

const daysToSchedule = 7
const historyDays = 30
const occurrenceBatchSize = 500
const reminderTimeZone = 'Asia/Kolkata'
const defaultPreferences = { soundEnabled: false, tone: 'soft-chime', volume: 0.65 }

function getPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
  return window.Notification.permission
}

function getZonedParts(date, timeZone = reminderTimeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    date: `${values.year}-${values.month}-${values.day}`,
    time: `${values.hour}:${values.minute}`,
  }
}

function localDateValue(date) {
  return getZonedParts(date).date
}

function addLocalDays(date, count) {
  const parts = getZonedParts(date)
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day + count, 12))
}

function dateAtTimeInZone(localDate, localTime, timeZone = reminderTimeZone) {
  const [year, month, day] = localDate.split('-').map(Number)
  const [hours, minutes] = localTime.split(':').map(Number)
  const desiredUtc = Date.UTC(year, month - 1, day, hours, minutes)
  let timestamp = desiredUtc

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const zoned = getZonedParts(new Date(timestamp), timeZone)
    const representedUtc = Date.UTC(zoned.year, zoned.month - 1, zoned.day, ...zoned.time.split(':').map(Number))
    const correction = desiredUtc - representedUtc
    timestamp += correction
    if (!correction) break
  }

  return new Date(timestamp)
}

function isMedicineActive(medicine, localDate) {
  const start = medicine.startDate.slice(0, 10)
  const end = medicine.endDate ? medicine.endDate.slice(0, 10) : null
  return start <= localDate && (!end || end >= localDate)
}

function reminderWasAddedAfterItsTime(reminder, localDate) {
  if (!reminder.createdAt) return false
  const createdAt = new Date(reminder.createdAt)
  if (Number.isNaN(createdAt.getTime())) return false
  const createdParts = getZonedParts(createdAt)
  return createdParts.date === localDate && reminder.time < createdParts.time
}

function buildOccurrences(medicines, now) {
  const occurrences = []

  for (let offset = 0; offset <= daysToSchedule; offset += 1) {
    const date = addLocalDays(now, offset)
    const localDate = localDateValue(date)

    for (const medicine of medicines) {
      if (!isMedicineActive(medicine, localDate)) continue
      for (const reminder of medicine.reminders) {
        if (!reminder.enabled) continue
        if (localDate === localDateValue(now) && reminderWasAddedAfterItsTime(reminder, localDate)) continue
        const scheduledAt = dateAtTimeInZone(localDate, reminder.time)
        const scheduledParts = getZonedParts(scheduledAt)
        if (scheduledParts.date !== localDate || scheduledParts.time !== reminder.time) {
          continue
        }

        occurrences.push({
          reminderId: reminder.id,
          localDate,
          scheduledAt: scheduledAt.toISOString(),
        })
      }
    }
  }

  return occurrences
}

function loadPreferences(userId) {
  if (!userId) return defaultPreferences
  try {
    const saved = window.localStorage.getItem(`medinest-reminder-settings:${userId}`)
    if (!saved) return defaultPreferences
    const parsed = JSON.parse(saved)
    return {
      soundEnabled: Boolean(parsed.soundEnabled),
      tone: ['soft-chime', 'warm-bell', 'calm-pulse'].includes(parsed.tone) ? parsed.tone : defaultPreferences.tone,
      volume: Number.isFinite(parsed.volume) ? Math.min(1, Math.max(0, parsed.volume)) : defaultPreferences.volume,
    }
  } catch {
    return defaultPreferences
  }
}

function useReminderSystem(medicines, userId, token) {
  const [permission, setPermission] = useState(getPermission)
  const [eventState, setEventState] = useState(() => ({ userId, events: [] }))
  const [preferenceState, setPreferenceState] = useState(() => ({
    userId,
    preferences: loadPreferences(userId),
  }))
  const [errorState, setErrorState] = useState(() => ({ userId, message: '' }))
  const [notificationErrorState, setNotificationErrorState] = useState(() => ({ userId, message: '' }))
  const notificationKeys = useRef(new Set())
  const dueCheckTimes = useRef(new Map())
  const events = useMemo(
    () => eventState.userId === userId ? eventState.events : [],
    [eventState, userId],
  )
  const preferences = preferenceState.userId === userId
    ? preferenceState.preferences
    : loadPreferences(userId)
  const error = errorState.userId === userId ? errorState.message : ''
  const notificationError = notificationErrorState.userId === userId ? notificationErrorState.message : ''
  const setError = useCallback((message) => setErrorState({ userId, message }), [userId])
  const setNotificationError = useCallback(
    (message) => setNotificationErrorState({ userId, message }),
    [userId],
  )

  useEffect(() => {
    notificationKeys.current.clear()
    dueCheckTimes.current.clear()
  }, [userId])

  useEffect(() => {
    function updatePermission() {
      setPermission(getPermission())
    }
    window.addEventListener('focus', updatePermission)
    return () => window.removeEventListener('focus', updatePermission)
  }, [])

  useEffect(() => {
    if (permission !== 'granted' || !('serviceWorker' in navigator)) return undefined

    let active = true
    navigator.serviceWorker.register('/medinest-reminders-sw.js')
      .then(() => {
        if (active) setNotificationError('')
      })
      .catch((registrationError) => {
        if (active) {
          setNotificationError(`Background notification support could not be enabled: ${registrationError.message}`)
        }
      })

    return () => { active = false }
  }, [permission, setNotificationError])

  const refresh = useCallback(async (isActive = () => true) => {
    if (!token || !userId) return

    const now = new Date()
    const historyFrom = localDateValue(addLocalDays(now, -historyDays))
    const throughDate = localDateValue(addLocalDays(now, daysToSchedule))
    const timeZone = reminderTimeZone
    const occurrences = buildOccurrences(medicines, now)

    if (!occurrences.length) {
      await ensureReminderEvents(token, [], timeZone)
    } else {
      for (let offset = 0; offset < occurrences.length; offset += occurrenceBatchSize) {
        await ensureReminderEvents(token, occurrences.slice(offset, offset + occurrenceBatchSize), timeZone)
      }
    }
    const nextEvents = await fetchReminderEvents(token, historyFrom, throughDate)
    if (!isActive()) return
    setEventState({ userId, events: nextEvents })
    setError('')

    if (permission !== 'granted') return
    for (const event of nextEvents) {
      if (event.status !== 'due') continue
      const eventNotificationKey = `${event.id}:${event.snoozeCount}`
      const notificationKey = `medinest-notification:${userId}:${eventNotificationKey}`
      let alreadySent = notificationKeys.current.has(eventNotificationKey)
      if (!alreadySent) {
        try {
          alreadySent = Boolean(window.localStorage.getItem(notificationKey))
        } catch (storageError) {
          setNotificationError(`Browser notification deduplication could not be checked: ${storageError.message}`)
        }
      }
      if (alreadySent) continue

      notificationKeys.current.add(eventNotificationKey)
      const title = `Time to take ${event.medicine.name}`
      const scheduledTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
        .format(new Date(event.scheduledAt))
      const options = {
        body: `${event.medicine.dosage} · Scheduled for ${scheduledTime}`,
        tag: notificationKey,
        renotify: false,
        data: { url: '/', eventId: event.id },
      }

      let notificationStored = false
      try {
        window.localStorage.setItem(notificationKey, 'sent')
        notificationStored = true
      } catch (storageError) {
        setNotificationError(`Browser notification deduplication could not be saved: ${storageError.message}`)
      }

      try {
        if ('serviceWorker' in navigator) {
          const registration = await navigator.serviceWorker.ready
          await registration.showNotification(title, options)
        } else {
          new window.Notification(title, options)
        }
        setNotificationError('')
      } catch (notificationError) {
        if (notificationStored) {
          try {
            window.localStorage.removeItem(notificationKey)
          } catch (storageError) {
            setNotificationError(`A failed browser notification could not be cleared: ${storageError.message}`)
          }
        }
        notificationKeys.current.delete(eventNotificationKey)
        setNotificationError(`A browser notification could not be shown: ${notificationError.message}`)
      }
    }
  }, [medicines, permission, setError, setNotificationError, token, userId])

  useEffect(() => {
    if (!token || !userId) return undefined

    let active = true
    let refreshing = false
    const refreshSafely = async () => {
      if (refreshing) return
      refreshing = true
      try {
        await refresh(() => active)
      } catch (refreshError) {
        if (active) setError(refreshError.message)
      } finally {
        refreshing = false
      }
    }

    refreshSafely()
    const intervalId = window.setInterval(refreshSafely, 15000)
    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [refresh, setError, token, userId])

  useEffect(() => {
    if (!token || !userId) return undefined

    let active = true
    const checkDueEvents = () => {
      const now = Date.now()
      const pendingEvents = events.filter((event) => (
        event.status === 'upcoming' || event.status === 'snoozed'
      ))
      const activeKeys = new Set(pendingEvents.map((event) => `${event.id}:${event.nextDueAt}`))
      for (const key of dueCheckTimes.current.keys()) {
        if (!activeKeys.has(key)) dueCheckTimes.current.delete(key)
      }

      const overdue = pendingEvents.filter((event) => {
        const key = `${event.id}:${event.nextDueAt}`
        if (Date.parse(event.nextDueAt) > now || (dueCheckTimes.current.get(key) || 0) > now) return false
        dueCheckTimes.current.set(key, now + 5000)
        return true
      })
      if (!overdue.length) return

      refresh(() => active).catch((refreshError) => {
        if (active) setError(refreshError.message)
      })
    }

    checkDueEvents()
    const intervalId = window.setInterval(checkDueEvents, 1000)
    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [events, refresh, setError, token, userId])

  const enableNotifications = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPermission('unsupported')
      return
    }
    const nextPermission = await window.Notification.requestPermission()
    setPermission(nextPermission)
  }, [])

  const updateEvent = useCallback(async (eventId, action) => {
    const updatedEvent = await updateReminderEvent(token, eventId, action)
    setEventState((current) => current.userId === userId
      ? {
          ...current,
          events: current.events.map((event) => (event.id === eventId ? updatedEvent : event)),
        }
      : current)
    return updatedEvent
  }, [token, userId])

  const removeEventsForMedicine = useCallback((medicineId) => {
    setEventState((current) => current.userId === userId
      ? {
          ...current,
          events: current.events.filter((event) => event.medicine.id !== medicineId),
        }
      : current)
  }, [userId])

  const updatePreferences = useCallback((updates) => {
    const current = preferenceState.userId === userId
      ? preferenceState.preferences
      : loadPreferences(userId)
    const next = { ...current, ...updates }
    setPreferenceState({ userId, preferences: next })
    if (!userId) return
    try {
      window.localStorage.setItem(`medinest-reminder-settings:${userId}`, JSON.stringify(next))
    } catch (storageError) {
      setError(`Reminder settings could not be saved in this browser: ${storageError.message}`)
    }
  }, [preferenceState, setError, userId])

  return {
    permission,
    events,
    preferences,
    error,
    notificationError,
    refresh,
    enableNotifications,
    updateEvent,
    removeEventsForMedicine,
    updatePreferences,
  }
}

export { buildOccurrences, reminderTimeZone }
export default useReminderSystem
