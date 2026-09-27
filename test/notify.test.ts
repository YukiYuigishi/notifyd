import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildDiscordPayload } from '../src/discord'
import app from '../src/index'
import type { AppEnv, NotificationInput } from '../src/types'
import { requestLimits } from '../src/types'

const webhookUrl = 'https://discord.example/webhooks/test'
const bindings: AppEnv['Bindings'] = {
  API_TOKEN: 'test-token',
  DISCORD_WEBHOOK_URL: webhookUrl,
}

let requestNumber = 0
let testTime = Date.now()
let discordFetch: ReturnType<typeof vi.fn>

async function makeRequest(
  path: string,
  init: RequestInit = {},
  ip = `test-${requestNumber++}`,
): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('CF-Connecting-IP', ip)
  return app.fetch(
    new Request(`https://notifyd.test${path}`, { ...init, headers }),
    bindings,
  )
}

function notifyRequest(
  body: unknown,
  options: { token?: string | null; contentType?: string; ip?: string } = {},
): Promise<Response> {
  const headers = new Headers({
    'Content-Type': options.contentType ?? 'application/json',
  })
  if (options.token !== null) {
    headers.set('Authorization', `Bearer ${options.token ?? 'test-token'}`)
  }
  return makeRequest(
    '/v1/notify',
    {
      method: 'POST',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    },
    options.ip,
  )
}

const validNotification: NotificationInput = {
  status: 'success',
  project: 'notifyd',
  title: 'Implementation completed',
  summary: 'The implementation and tests are complete.',
  url: 'https://github.com/example/notifyd/issues/1',
  source: 'codex',
}

beforeEach(() => {
  testTime += 61_000
  vi.spyOn(Date, 'now').mockReturnValue(testTime)
  discordFetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', discordFetch)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('routing and authentication', () => {
  it('serves the public health check', async () => {
    const response = await makeRequest('/health')

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ status: 'ok' })
  })

  it('protects the notify endpoint with a bearer token', async () => {
    const missing = await notifyRequest(validNotification, { token: null })
    const invalid = await notifyRequest(validNotification, { token: 'wrong' })

    expect(missing.status).toBe(401)
    expect(missing.headers.get('WWW-Authenticate')).toBe('Bearer')
    expect(invalid.status).toBe(401)
    expect(discordFetch).not.toHaveBeenCalled()
  })

  it('returns method and not-found errors', async () => {
    const wrongMethod = await makeRequest('/health', { method: 'POST' })
    const notifyWrongMethod = await makeRequest('/v1/notify', {
      method: 'GET',
      headers: { Authorization: 'Bearer test-token' },
    })
    const missingRoute = await makeRequest('/missing')

    expect(wrongMethod.status).toBe(405)
    expect(wrongMethod.headers.get('Allow')).toBe('GET')
    expect(notifyWrongMethod.status).toBe(405)
    expect(notifyWrongMethod.headers.get('Allow')).toBe('POST')
    expect(missingRoute.status).toBe(404)
  })
})

describe('notification validation', () => {
  it.each(['webhook', 'bot'])(
    'preserves Japanese, line breaks and escaped text for %s delivery',
    async (transport) => {
      const summary =
        '実装が完了しました。\n\n確認結果:\n- テスト: 成功\n- "引用符"とO\'Reilly、C:\\reports、文字としての\\nも保持'
      const response = await app.fetch(
        new Request('https://notifyd.test/v1/notify', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer test-token',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            status: 'success',
            project: 'notifyd',
            title: '日本語・改行の確認',
            summary,
          }),
        }),
        {
          ...bindings,
          ...(transport === 'bot'
            ? { DISCORD_BOT_TOKEN: 'bot-token', DISCORD_CHANNEL_ID: '123' }
            : {}),
        },
      )

      expect(response.status).toBe(204)
      expect(discordFetch).toHaveBeenCalledTimes(1)
      const [url, init] = discordFetch.mock.calls[0] as [string, RequestInit]
      expect(url).toBe(
        transport === 'bot'
          ? 'https://discord.com/api/v10/channels/123/messages'
          : webhookUrl,
      )
      expect(JSON.parse(init.body as string).embeds[0]).toMatchObject({
        title: '✅ 日本語・改行の確認',
        description: summary,
      })
    },
  )

  it('accepts a valid request and sends the Discord embed', async () => {
    const response = await notifyRequest(validNotification)

    expect(response.status).toBe(204)
    expect(await response.text()).toBe('')
    expect(discordFetch).toHaveBeenCalledTimes(1)
    expect(discordFetch).toHaveBeenCalledWith(
      webhookUrl,
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const [, init] = discordFetch.mock.calls[0] as [string, RequestInit]
    const payload = JSON.parse(init.body as string)
    expect(payload.embeds[0]).toMatchObject({
      title: '✅ Implementation completed',
      description: validNotification.summary,
      timestamp: expect.any(String),
    })
    expect(response.headers.get('X-Notification-ID')).toMatch(/^[0-9a-f-]{36}$/)
    expect(payload.embeds[0].footer.text).toContain(
      `id: ${response.headers.get('X-Notification-ID')}`,
    )
    expect(payload.allowed_mentions).toEqual({ parse: [] })
  })

  it.each([
    ['malformed JSON', '{', 'malformed_json', 400],
    [
      'missing status',
      { project: 'notifyd', title: 'Title' },
      'invalid_status',
      422,
    ],
    [
      'invalid status',
      { status: 'unknown', project: 'notifyd', title: 'Title' },
      'invalid_status',
      422,
    ],
    [
      'missing project',
      { status: 'info', title: 'Title' },
      'invalid_project',
      422,
    ],
    [
      'missing title',
      { status: 'info', project: 'notifyd' },
      'invalid_title',
      422,
    ],
    [
      'invalid URL',
      { ...validNotification, url: 'javascript:alert(1)' },
      'invalid_url',
      422,
    ],
    [
      'unknown field',
      { ...validNotification, extra: true },
      'unknown_field',
      422,
    ],
  ])('rejects %s', async (_name, body, error, status) => {
    const response = await notifyRequest(body)

    expect(response.status).toBe(status)
    await expect(response.json()).resolves.toEqual({ error })
    expect(discordFetch).not.toHaveBeenCalled()
  })

  it('requires JSON content and rejects oversized fields and bodies', async () => {
    const wrongContentType = await notifyRequest(validNotification, {
      contentType: 'text/plain',
    })
    const oversizedTitle = await notifyRequest({
      ...validNotification,
      title: 'x'.repeat(241),
    })
    const oversizedBody = await notifyRequest({
      ...validNotification,
      summary: 'x'.repeat(requestLimits.bodyBytes),
    })

    expect(wrongContentType.status).toBe(400)
    expect(oversizedTitle.status).toBe(422)
    expect(oversizedBody.status).toBe(413)
  })
})

describe('Discord delivery', () => {
  it.each([
    ['success', '✅', 0x57f287],
    ['needs_action', '🟡', 0xfee75c],
    ['failure', '🔴', 0xed4245],
    ['info', 'ℹ️', 0x5865f2],
  ] as const)('uses the %s presentation', (status, emoji, color) => {
    const payload = buildDiscordPayload({
      ...validNotification,
      status,
      title: '@everyone <@123>',
      summary: '@here <@&456>',
    })

    expect(payload.embeds[0]).toMatchObject({
      title: `${emoji} @everyone <@123>`,
      description: '@here <@&456>',
      color,
    })
    expect(payload.allowed_mentions).toEqual({ parse: [] })
  })

  it.each([400, 500])('maps Discord HTTP %s to 502', async (status) => {
    discordFetch.mockImplementation(async () => new Response(null, { status }))

    const response = await notifyRequest(validNotification)

    expect(response.status).toBe(502)
    await expect(response.json()).resolves.toEqual({
      error: 'discord_webhook_failed',
    })
    expect(discordFetch).toHaveBeenCalledTimes(status === 500 ? 3 : 1)
  })

  it('maps Discord network failures to 502', async () => {
    discordFetch.mockRejectedValueOnce(new Error('network failure'))

    const response = await notifyRequest(validNotification)

    expect(response.status).toBe(502)
  })
})

describe('rate limiting', () => {
  it('returns 429 after the configured burst', async () => {
    for (let index = 0; index < 30; index += 1) {
      const response = await notifyRequest(validNotification, {
        ip: 'rate-limit-test',
      })
      expect(response.status).toBe(204)
    }

    const limited = await notifyRequest(validNotification, {
      ip: 'rate-limit-test',
    })

    expect(limited.status).toBe(429)
    expect(limited.headers.get('Retry-After')).toMatch(/^\d+$/)
  })
})
