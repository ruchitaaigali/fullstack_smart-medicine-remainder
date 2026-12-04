self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const destination = new URL(event.notification.data?.url || '/', self.location.origin).href
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = windows.find((client) => new URL(client.url).origin === self.location.origin)
    if (existing) {
      await existing.focus()
      existing.postMessage({
        type: 'MEDINEST_REMINDER_OPENED',
        eventId: event.notification.data?.eventId,
      })
      return
    }
    await self.clients.openWindow(destination)
  })())
})
