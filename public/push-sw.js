// Service worker for push notifications
// Handles push events and notification clicks

self.addEventListener('push', event => {
  // Parse the push payload as JSON
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch (e) {
    // Ignore JSON parse errors
  }

  const title = payload.title || 'Ny melding'
  const options = {
    body: payload.body,
    tag: payload.tag,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { url: payload.url || '/' }
  }

  event.waitUntil(
    self.registration.showNotification(title, options).then(() => {
      // Set app badge if provided
      if (typeof payload.badge === 'number' && self.navigator && typeof self.navigator.setAppBadge === 'function') {
        try {
          self.navigator.setAppBadge(payload.badge)
        } catch (e) {
          // Ignore errors
        }
      }
    })
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()

  // Get the target URL from the notification data
  const targetUrl = event.notification.data && event.notification.data.url
  const parsed = new URL(targetUrl || '/', self.location.origin)

  // Only open pages of this app (compare origins exactly, not as a string prefix)
  if (parsed.origin !== self.location.origin) {
    return
  }
  const target = parsed.href

  event.waitUntil(
    // Focus existing window or open new one
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
      if (clients.length > 0) {
        // Focus the first client and navigate
        const client = clients[0]
        client.focus()
        if (typeof client.navigate === 'function') {
          try {
            client.navigate(target)
          } catch (e) {
            // Ignore navigation errors
          }
        }
      } else {
        // Open a new window
        self.clients.openWindow(target)
      }
    })
  )
})
