import { Hono } from 'hono'
import { authMiddleware } from './middleware/auth'
import { rateLimitMiddleware } from './middleware/rate-limit'
import { discordInteractionRoutes } from './routes/discord-interactions'
import { notifyRoutes } from './routes/notify'
import type { AppEnv } from './types'

const app = new Hono<AppEnv>()

app.get('/health', (c) => c.json({ status: 'ok' }))
app.all('/health', (c) => {
  c.header('Allow', 'GET')
  return c.json({ error: 'method_not_allowed' }, 405)
})

app.route('/v1', discordInteractionRoutes)
app.use('/v1/*', authMiddleware)
app.use('/v1/notify', rateLimitMiddleware)
app.route('/v1', notifyRoutes)
app.all('/v1/notify', (c) => {
  c.header('Allow', 'POST')
  return c.json({ error: 'method_not_allowed' }, 405)
})

app.notFound((c) => c.json({ error: 'not_found' }, 404))

app.onError((_error, c) => {
  console.error('Unhandled request error')
  return c.json({ error: 'internal_server_error' }, 500)
})

export default app
