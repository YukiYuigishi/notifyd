import { createMiddleware } from 'hono/factory'
import type { AppEnv } from '../types'

type RateLimitOptions = {
  limit: number
  windowMs: number
}

const defaultOptions: RateLimitOptions = {
  limit: 30,
  windowMs: 60_000,
}

function requestKey(request: Request): string {
  return request.headers.get('CF-Connecting-IP') ?? 'global'
}

export function createRateLimitMiddleware(
  options: RateLimitOptions = defaultOptions,
) {
  const requests = new Map<string, number[]>()

  return createMiddleware<AppEnv>(async (c, next) => {
    const now = Date.now()
    const key = requestKey(c.req.raw)
    const recentRequests = (requests.get(key) ?? []).filter(
      (timestamp) => now - timestamp < options.windowMs,
    )

    if (recentRequests.length >= options.limit) {
      const retryAfter = Math.max(
        1,
        Math.ceil((options.windowMs - (now - recentRequests[0])) / 1000),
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
