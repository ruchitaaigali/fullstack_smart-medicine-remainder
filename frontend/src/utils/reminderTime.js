export const reminderTimeZone = 'Asia/Kolkata'

export function getZonedParts(date, timeZone = reminderTimeZone) {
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

function minutesSinceMidnight(time) {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

export function getPastReminderTimes(times, startDate, now) {
  const { date, time } = getZonedParts(now)
  if (startDate > date) return []

  const currentMinute = minutesSinceMidnight(time)
  return times.filter((reminderTime) => minutesSinceMidnight(reminderTime) < currentMinute)
}
