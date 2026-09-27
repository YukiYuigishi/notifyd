import { Hono } from 'hono'
import { getDiscordTarget, sendToDiscord } from '../discord'
import type { AppEnv, NotificationInput } from '../types'
import { parseNotificationRequest, RequestValidationError } from '../validation'

export const notifyRoutes = new Hono<AppEnv>()

notifyRoutes.post('/notify', async (c) => {
  let notification: NotificationInput
  let files: File[]
  try {
    ;({ notification, files } = await parseNotificationRequest(c.req.raw))
  } catch (error) {
    if (error instanceof RequestValidationError) {
      return c.json({ error: error.message }, error.statusCode)
    }
    throw error
  }

  const sender = c.get('sender')
  if (sender.projects && !sender.projects.includes(notification.project)) {
    return c.json({ error: 'project_forbidden' }, 403)
  }
  const target = getDiscordTarget(c.env)
  if (!target) {
    return c.json({ error: 'server_misconfigured' }, 500)
  }
  if (notification.feedback && target.kind !== 'bot') {
    return c.json({ error: 'feedback_requires_bot' }, 422)
  }
  const delivery = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    sender: sender.label,
  }
  c.header('X-Notification-ID', delivery.id)

  try {
    await sendToDiscord(notification, target, delivery, files)
  } catch {
    console.error('Discord notification failed')
    return c.json(
      {
        error:
          target.kind === 'webhook'
            ? 'discord_webhook_failed'
            : 'discord_delivery_failed',
      },
      502,
    )
  }

  return c.body(null, 204)
})
