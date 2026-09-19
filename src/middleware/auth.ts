import { createMiddleware } from 'hono/factory'
import type { AppEnv } from '../types'

function equalSecret(left: string, right: string): boolean {
  const leftBytes = new TextEncoder().encode(left)
  const rightBytes = new TextEncoder().encode(right)
  const length = Math.max(leftBytes.length, rightBytes.length)
  let difference = leftBytes.length ^ rightBytes.length

  for (let index = 0; index < length; index += 1) {
    difference |= (leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0)
  }

  return difference === 0
}

export const authMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  const expectedToken = c.env.API_TOKEN
  if (!expectedToken) {
    return c.json({ error: 'server_misconfigured' }, 500)
  }

  const authorization = c.req.header('Authorization')?.trim() ?? ''
  const match = /^Bearer\s+(\S+)$/i.exec(authorization)
  if (!match || !equalSecret(match[1], expectedToken)) {
    c.header('WWW-Authenticate', 'Bearer')
    return c.json({ error: 'unauthorized' }, 401)
  }

  await next()
})
