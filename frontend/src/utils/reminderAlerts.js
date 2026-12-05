export function getReminderAlertKey(userId, event) {
  return `medinest-alert-shown:${userId}:${event.id}:${event.snoozeCount}`
}

export function getUnseenReminderAlertKeys(events, userId, storage, seenKeys) {
  if (!userId) return { keys: [], error: '' }

  const keys = []
  let error = ''
  for (const event of events) {
    if (event.status !== 'due') continue

    const key = getReminderAlertKey(userId, event)
    if (seenKeys.has(key)) continue
    seenKeys.add(key)

    try {
      if (storage.getItem(key)) continue
    } catch (storageError) {
      error = storageError.message
    }

    try {
      storage.setItem(key, 'shown')
    } catch (storageError) {
      error = storageError.message
    }
    keys.push(key)
  }

  return { keys, error }
}
