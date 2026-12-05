async function request(path, { token, method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`

  let response
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error('Unable to reach the application API. Make sure the backend is running and try again.')
  }

  if (!response.headers.get('content-type')?.includes('application/json')) {
    if (response.status === 502 || response.status === 504) {
      throw new Error('The Express API is not reachable at 127.0.0.1:5000. Start the backend with `cd backend` and `npm run dev`, then retry.')
    }
    throw new Error(`The API returned an unexpected response (${response.status}). Check that the backend is running.`)
  }

  const data = await response.json()

  if (!response.ok) {
    const error = new Error(data.message || `Request failed with status ${response.status}.`)
    error.status = response.status
    error.data = data
    throw error
  }

  return data
}

export async function fetchHealth() {
  return request('/health')
}

export async function registerAccount(values) {
  return request('/auth/register', { method: 'POST', body: values })
}

export async function loginAccount(values) {
  return request('/auth/login', { method: 'POST', body: values })
}

export async function googleSignIn(credential) {
  return request('/auth/google', { method: 'POST', body: { credential } })
}

export async function mockGoogleSignIn() {
  return request('/auth/google/mock', { method: 'POST', body: {} })
}

export async function verifyEmailToken(values) {
  return request('/auth/verify-email', { method: 'POST', body: values })
}

export async function resendEmailVerification(values) {
  return request('/auth/resend-verification', { method: 'POST', body: values })
}

export async function requestPasswordReset(values) {
  return request('/auth/password/forgot', { method: 'POST', body: values })
}

export async function verifyPasswordResetOtp(values) {
  return request('/auth/password/verify', { method: 'POST', body: values })
}

export async function resetPassword(values) {
  return request('/auth/password/reset', { method: 'POST', body: values })
}

export async function fetchCurrentUser(token) {
  return request('/auth/me', { token })
}

export async function logoutAccount(token) {
  return request('/auth/logout', { token, method: 'POST' })
}

export async function fetchMedicines(token) {
  const data = await request('/medicines', { token })
  return data.medicines
}

export async function createMedicine(token, values) {
  const data = await request('/medicines', { token, method: 'POST', body: values })
  return data.medicine
}

export async function updateMedicine(token, id, values) {
  const data = await request(`/medicines/${encodeURIComponent(id)}`, {
    token,
    method: 'PUT',
    body: values,
  })
  return data.medicine
}

export async function createMedicineReminder(token, medicineId, time) {
  const data = await request(`/medicines/${encodeURIComponent(medicineId)}/reminders`, {
    token,
    method: 'POST',
    body: { time },
  })
  return data.reminder
}

export async function removeMedicine(token, id) {
  return request(`/medicines/${encodeURIComponent(id)}`, { token, method: 'DELETE' })
}

export async function updateMedicineReminder(token, id, enabled) {
  return request(`/medicines/${encodeURIComponent(id)}/reminders`, {
    token,
    method: 'PATCH',
    body: { enabled },
  })
}

export async function ensureReminderEvents(token, occurrences, timeZone) {
  const data = await request('/reminders/ensure', {
    token,
    method: 'POST',
    body: { occurrences, timeZone },
  })
  return data.events
}

export async function fetchReminderEvents(token, from, to) {
  const query = new URLSearchParams({ from, to })
  const data = await request(`/reminders?${query.toString()}`, { token })
  return data.events
}

export async function updateReminderEvent(token, id, action, snoozeMinutes) {
  const data = await request(`/reminders/${encodeURIComponent(id)}/status`, {
    token,
    method: 'PATCH',
    body: { action, snoozeMinutes },
  })
  return data.event
}
