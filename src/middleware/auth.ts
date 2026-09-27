import { createMiddleware } from 'hono/factory'
import type { ApiKey, AppEnv } from '../types'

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

function parseKeys(raw: string | undefined): ApiKey[] {
  if (raw === undefined) return []
  const keys: unknown = JSON.parse(raw)
  if (!Array.isArray(keys) || keys.length > 100) throw new Error('invalid_keys')
  const labels = new Set<string>()
  const tokens = new Set<string>()
  return keys.map((key): ApiKey => {
    if (
      !key ||
      typeof key !== 'object' ||
      Array.isArray(key) ||
      Object.keys(key).some(
        (name) =>
          !['label', 'token', 'enabled', 'projects', 'rateLimit'].includes(
            name,
          ),
      ) ||
      typeof key.label !== 'string' ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(key.label) ||
      typeof key.token !== 'string' ||
      !/^\S{1,512}$/.test(key.token) ||
      (key.enabled !== undefined && typeof key.enabled !== 'boolean') ||
      (key.rateLimit !== undefined &&
        (!Number.isInteger(key.rateLimit) ||
          key.rateLimit < 1 ||
          key.rateLimit > 1000)) ||
      (key.projects !== undefined &&
        (!Array.isArray(key.projects) ||
          key.projects.length > 100 ||
          key.projects.some(
            (project: unknown) =>
              typeof project !== 'string' ||
              !project.trim() ||
              project.length > 100,
          ))) ||
      labels.has(key.label) ||
      tokens.has(key.token)
    )
      throw new Error('invalid_keys')
    labels.add(key.label)
    tokens.add(key.token)
    return {
      label: key.label,
      token: key.token,
      enabled: key.enabled ?? true,
      projects: key.projects,
      rateLimit: key.rateLimit ?? 30,
    }
  })
}

export const authMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  let keys: ApiKey[]
  try {
    keys = parseKeys(c.env.API_KEYS_JSON)
  } catch {
    return c.json({ error: 'server_misconfigured' }, 500)
  }
  if (!keys.length && !c.env.API_TOKEN && c.env.API_KEYS_JSON === undefined) {
    return c.json({ error: 'server_misconfigured' }, 500)
  }

  const authorization = c.req.header('Authorization')?.trim() ?? ''
  const token = /^Bearer\s+(\S{1,512})$/i.exec(authorization)?.[1]
  let matched: ApiKey | undefined
  if (token) {
    for (const key of keys) {
      if (equalSecret(token, key.token)) matched = key
    }
    if (!matched && c.env.API_TOKEN && equalSecret(token, c.env.API_TOKEN)) {
      matched = { label: 'legacy', token, enabled: true, rateLimit: 30 }
      c.set('sender', {
        label: 'legacy',
        enabled: true,
        rateLimit: 30,
        rateLimitKey: 'legacy',
      })
    } else if (matched?.enabled) {
      c.set('sender', {
        label: matched.label,
        enabled: true,
        projects: matched.projects,
        rateLimit: matched.rateLimit,
        rateLimitKey: `key:${matched.label}`,
      })
    }
  }
  if (!matched?.enabled) {
    c.header('WWW-Authenticate', 'Bearer')
    return c.json({ error: 'unauthorized' }, 401)
  }

  await next()
})
