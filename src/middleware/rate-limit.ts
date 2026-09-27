import { createMiddleware } from 'hono/factory'
import type { AppEnv } from '../types'

// Isolate-local abuse guard; not a distributed quota.
export function createRateLimitMiddleware() {
  const requests = new Map<string, number[]>()
  const windowMs = 60_000

  return createMiddleware<AppEnv>(async (c, next) => {
    const now = Date.now()
    const sender = c.get('sender')
    const key = sender.rateLimitKey
    for (const [bucket, timestamps] of requests) {
      if (now - timestamps[timestamps.length - 1] >= windowMs)
        requests.delete(bucket)
    }
    const recentRequests = (requests.get(key) ?? []).filter(
      (timestamp) => now - timestamp < windowMs,
    )

    if (recentRequests.length >= sender.rateLimit) {
      const retryAfter = Math.max(
        1,
        Math.ceil((windowMs - (now - recentRequests[0])) / 1000),
      )
      c.header('Retry-After', String(retryAfter))
      return c.json({ error: 'rate_limited' }, 429)
    }

    recentRequests.push(now)
    requests.set(key, recentRequests)
    await next()
  })
}

export const rateLimitMiddleware = createRateLimitMiddleware()
