import { Hono } from 'hono'
import { sendToDiscord } from '../discord'
import type { AppEnv, NotificationInput } from '../types'
import { parseNotificationRequest, RequestValidationError } from '../validation'

export const notifyRoutes = new Hono<AppEnv>()

notifyRoutes.post('/notify', async (c) => {
  let notification: NotificationInput
  try {
    notification = await parseNotificationRequest(c.req.raw)
  } catch (error) {
    if (error instanceof RequestValidationError) {
      return c.json({ error: error.message }, error.statusCode)
    }
    throw error
  }

  const webhookUrl = c.env.DISCORD_WEBHOOK_URL
  if (!webhookUrl) {
    return c.json({ error: 'server_misconfigured' }, 500)
  }

  try {
    await sendToDiscord(notification, webhookUrl)
  } catch (error) {
    console.error('Discord notification failed', error)
    return c.json({ error: 'discord_webhook_failed' }, 502)
  }

  return c.body(null, 204)
})
