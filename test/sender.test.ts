import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import app from '../src/index'
import type { AppEnv, NotificationInput } from '../src/types'
import { requestLimits } from '../src/types'

const webhookUrl = 'https://discord.example/webhooks/test'
const botToken = 'bot-secret'
const botChannelId = '123456789012345678'

const webhookBindings: AppEnv['Bindings'] = {
  API_TOKEN: 'api-token',
  DISCORD_WEBHOOK_URL: webhookUrl,
}

const botBindings: AppEnv['Bindings'] = {
  API_TOKEN: 'api-token',
  DISCORD_BOT_TOKEN: botToken,
  DISCORD_CHANNEL_ID: botChannelId,
}

const validNotification: NotificationInput = {
  status: 'success',
  project: 'notifyd',
  title: 'Implementation completed',
  summary: 'The implementation and tests are complete.',
  source: 'codex',
}

let requestNumber = 0
let testTime = Date.now()
let discordFetch: ReturnType<typeof vi.fn>
let outgoingRequests: Request[]

type DiscordPayload = {
  embeds: Array<{
    title: string
    fields: Array<{ name: string; value: string; inline?: boolean }>
    timestamp?: string
    footer?: { text: string }
  }>
  nonce?: string
  enforce_nonce?: boolean
  attachments?: Array<{ id: number; filename: string }>
  components?: Array<{
    components: Array<{ custom_id: string; label: string }>
  }>
}

async function makeRequest(
  bindings: AppEnv['Bindings'],
  body: BodyInit | null,
  options: {
    token?: string | null
    contentType?: string
    ip?: string
    headers?: HeadersInit
  } = {},
): Promise<Response> {
  const headers = new Headers(options.headers)
  if (options.token !== null && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${options.token ?? 'api-token'}`)
  }
  if (!(body instanceof FormData)) {
    headers.set('Content-Type', options.contentType ?? 'application/json')
  }
  headers.set(
    'CF-Connecting-IP',
    options.ip ?? `sender-test-${requestNumber++}`,
  )
  return app.fetch(
    new Request('https://notifyd.test/v1/notify', {
      method: 'POST',
      headers,
      body,
    }),
    bindings,
  )
}

function notifyRequest(
  bindings: AppEnv['Bindings'],
  body: unknown,
  options: Parameters<typeof makeRequest>[2] = {},
): Promise<Response> {
  return makeRequest(
    bindings,
    body instanceof FormData
      ? body
      : typeof body === 'string'
        ? body
        : JSON.stringify(body),
    options,
  )
}

function readJsonDiscordPayload(call = 0): DiscordPayload {
  const [, init] = discordFetch.mock.calls[call] as [string, RequestInit]
  expect(typeof init.body).toBe('string')
  return JSON.parse(init.body as string) as DiscordPayload
}

function multipartRequest(
  notification: NotificationInput = validNotification,
  files: File[] = [],
): FormData {
  const form = new FormData()
  form.set('payload', JSON.stringify(notification))
  for (const file of files) form.append('files', file, file.name)
  return form
}

function makeFile(size: number, name = 'report.txt'): File {
  return new File([new Uint8Array(size)], name, { type: 'text/plain' })
}

function useRealRequestTransport(responses: Array<Response | Error>): void {
  discordFetch.mockImplementation(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      outgoingRequests.push(request)
      const response = responses.shift() ?? new Response(null, { status: 204 })
      return response instanceof Error
        ? Promise.reject(response)
        : Promise.resolve(response)
    },
  )
}

beforeEach(() => {
  // rateLimitMiddleware is intentionally a process-local singleton. Move the
  // clock beyond its window before every test so credentials do not bleed over.
  vi.useFakeTimers({ toFake: ['Date'] })
  testTime += 60_001
  vi.setSystemTime(new Date(testTime))
  outgoingRequests = []
  discordFetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', discordFetch)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('Discord sender target selection', () => {
  it('prioritizes a configured Bot channel over a webhook', async () => {
    const response = await notifyRequest(
      {
        ...botBindings,
        DISCORD_WEBHOOK_URL: webhookUrl,
      },
      validNotification,
    )

    expect(response.status).toBe(204)
    expect(await response.text()).toBe('')
    expect(response.headers.get('X-Notification-ID')).toMatch(/^[0-9a-f-]{36}$/)
    const [url, init] = discordFetch.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(
      `https://discord.com/api/v10/channels/${botChannelId}/messages`,
    )
    expect(init.headers).toEqual(
      expect.objectContaining({
        Authorization: `Bot ${botToken}`,
        'Content-Type': 'application/json',
      }),
    )
  })

  it('supports DISCORD_API_KEY as the migration alias for a Bot token', async () => {
    const response = await notifyRequest(
      {
        ...botBindings,
        DISCORD_BOT_TOKEN: undefined,
        DISCORD_API_KEY: 'alias-secret',
      },
      validNotification,
    )

    expect(response.status).toBe(204)
    const [url, init] = discordFetch.mock.calls[0] as [string, RequestInit]
    expect(url).toContain(`/channels/${botChannelId}/messages`)
    expect(init.headers).toEqual(
      expect.objectContaining({
        Authorization: 'Bot alias-secret',
      }),
    )
  })

  it.each([
    ['missing channel', { DISCORD_CHANNEL_ID: undefined }],
    ['missing token', { DISCORD_BOT_TOKEN: undefined }],
  ])(
    'fails closed for a partial Bot configuration (%s)',
    async (_name, partial) => {
      const response = await notifyRequest(
        {
          ...webhookBindings,
          ...botBindings,
          ...partial,
        },
        validNotification,
      )

      expect(response.status).toBe(500)
      await expect(response.json()).resolves.toEqual({
        error: 'server_misconfigured',
      })
      expect(discordFetch).not.toHaveBeenCalled()
    },
  )

  it.each([
    {
      name: 'Bot',
      bindings: botBindings,
      url: `https://discord.com/api/v10/channels/${botChannelId}/messages`,
      authorization: `Bot ${botToken}`,
    },
    {
      name: 'Webhook',
      bindings: webhookBindings,
      url: webhookUrl,
      authorization: null,
    },
  ])(
    'constructs a valid real Request for a successful $name delivery',
    async ({ bindings, url, authorization }) => {
      useRealRequestTransport([new Response(null, { status: 204 })])

      const response = await notifyRequest(bindings, validNotification)

      expect(response.status).toBe(204)
      expect(outgoingRequests).toHaveLength(1)
      expect(outgoingRequests[0].url).toBe(url)
      expect(outgoingRequests[0].method).toBe('POST')
      expect(outgoingRequests[0].redirect).toBe('manual')
      expect(outgoingRequests[0].headers.get('Authorization')).toBe(
        authorization,
      )
    },
  )

  it.each([
    {
      name: 'Bot',
      bindings: botBindings,
      url: `https://discord.com/api/v10/channels/${botChannelId}/messages`,
      authorization: `Bot ${botToken}`,
    },
    {
      name: 'Webhook',
      bindings: webhookBindings,
      url: webhookUrl,
      authorization: null,
    },
  ])(
    'rejects an unexpected $name redirect without following it',
    async ({ bindings, url, authorization }) => {
      const redirectUrl = 'https://attacker.example/redirect-target'
      useRealRequestTransport([
        new Response(null, {
          status: 302,
          headers: { Location: redirectUrl },
        }),
      ])

      const response = await notifyRequest(bindings, validNotification)

      expect(response.status).toBe(502)
      expect(discordFetch).toHaveBeenCalledTimes(1)
      expect(outgoingRequests).toHaveLength(1)
      expect(outgoingRequests[0].url).toBe(url)
      expect(outgoingRequests[0].url).not.toBe(redirectUrl)
      expect(outgoingRequests[0].redirect).toBe('manual')
      expect(outgoingRequests[0].headers.get('Authorization')).toBe(
        authorization,
      )
    },
  )
})

describe('API key sender identity and authorization', () => {
  const keys = JSON.stringify([
    {
      label: 'deploy',
      token: 'deploy-secret',
      projects: ['notifyd'],
      rateLimit: 2,
    },
    { label: 'disabled', token: 'disabled-secret', enabled: false },
  ])

  it('accepts enabled keys, exposes their label in metadata, and enforces project restrictions', async () => {
    const bindings = { ...webhookBindings, API_KEYS_JSON: keys }
    const accepted = await notifyRequest(bindings, validNotification, {
      token: 'deploy-secret',
    })

    expect(accepted.status).toBe(204)
    const acceptedPayload = readJsonDiscordPayload()
    expect(acceptedPayload.embeds[0].footer?.text).toContain('sender: deploy')

    const forbidden = await notifyRequest(
      bindings,
      {
        ...validNotification,
        project: 'other-project',
      },
      { token: 'deploy-secret' },
    )

    expect(forbidden.status).toBe(403)
    await expect(forbidden.json()).resolves.toEqual({
      error: 'project_forbidden',
    })
    expect(discordFetch).toHaveBeenCalledTimes(1)
  })

  it('does not let API_TOKEN bypass a disabled matching API key', async () => {
    const response = await notifyRequest(
      {
        ...webhookBindings,
        API_TOKEN: 'disabled-secret',
        API_KEYS_JSON: keys,
      },
      validNotification,
      { token: 'disabled-secret' },
    )

    expect(response.status).toBe(401)
    expect(discordFetch).not.toHaveBeenCalled()
  })

  it('keeps API_TOKEN as a fallback when no configured key matches', async () => {
    const response = await notifyRequest(
      {
        ...webhookBindings,
        API_KEYS_JSON: JSON.stringify([
          { label: 'deploy', token: 'deploy-secret' },
        ]),
      },
      validNotification,
      { token: 'api-token' },
    )

    expect(response.status).toBe(204)
    expect(readJsonDiscordPayload().embeds[0].footer?.text).toContain(
      'sender: legacy',
    )
  })

  it('does not let API_TOKEN bypass project restrictions or an empty project list', async () => {
    for (const projects of [['other-project'], []]) {
      const response = await notifyRequest(
        {
          ...botBindings,
          API_KEYS_JSON: JSON.stringify([
            { label: 'restricted', token: 'api-token', projects },
          ]),
        },
        validNotification,
      )
      expect(response.status).toBe(403)
    }
    expect(discordFetch).not.toHaveBeenCalled()
  })

  it.each([
    ['malformed JSON', '{'],
    [
      'invalid key shape',
      JSON.stringify([{ label: 'bad label', token: 'secret' }]),
    ],
    [
      'duplicate labels',
      JSON.stringify([
        { label: 'same', token: 'a' },
        { label: 'same', token: 'b' },
      ]),
    ],
    [
      'duplicate tokens',
      JSON.stringify([
        { label: 'a', token: 'same' },
        { label: 'b', token: 'same' },
      ]),
    ],
    [
      'invalid rate limit',
      JSON.stringify([{ label: 'a', token: 'a', rateLimit: 0 }]),
    ],
  ])('returns a configuration error for %s', async (_name, apiKeys) => {
    const response = await notifyRequest(
      {
        ...webhookBindings,
        API_KEYS_JSON: apiKeys,
      },
      validNotification,
    )

    expect(response.status).toBe(500)
    await expect(response.json()).resolves.toEqual({
      error: 'server_misconfigured',
    })
    expect(discordFetch).not.toHaveBeenCalled()
  })
})

describe('per-key rate limiting', () => {
  it('tracks credentials independently of each other and of client IP', async () => {
    const bindings = {
      ...webhookBindings,
      API_KEYS_JSON: JSON.stringify([
        { label: 'one', token: 'one-secret', rateLimit: 2 },
        { label: 'two', token: 'two-secret', rateLimit: 1 },
      ]),
    }

    expect(
      (
        await notifyRequest(bindings, validNotification, {
          token: 'one-secret',
          ip: 'same-client',
        })
      ).status,
    ).toBe(204)
    expect(
      (
        await notifyRequest(bindings, validNotification, {
          token: 'one-secret',
          ip: 'different-client',
        })
      ).status,
    ).toBe(204)
    const oneLimited = await notifyRequest(bindings, validNotification, {
      token: 'one-secret',
      ip: 'another-client',
    })
    expect(oneLimited.status).toBe(429)
    expect(oneLimited.headers.get('Retry-After')).toMatch(/^\d+$/)

    const twoIndependent = await notifyRequest(bindings, validNotification, {
      token: 'two-secret',
      ip: 'same-client',
    })
    expect(twoIndependent.status).toBe(204)
  })
})

describe('multipart delivery', () => {
  it('sends payload_json and each file as Discord multipart fields', async () => {
    const files = [makeFile(3, 'a.txt'), makeFile(5, 'b.log')]
    const response = await notifyRequest(
      botBindings,
      multipartRequest(validNotification, files),
    )

    expect(response.status).toBe(204)
    const [, init] = discordFetch.mock.calls[0] as [string, RequestInit]
    expect(init.body).toBeInstanceOf(FormData)
    const outgoing = init.body as FormData
    const payload = JSON.parse(
      outgoing.get('payload_json') as string,
    ) as DiscordPayload
    expect(payload.embeds[0].title).toContain(validNotification.title)
    expect(payload.attachments).toEqual([
      { id: 0, filename: 'a.txt' },
      { id: 1, filename: 'b.log' },
    ])
    expect(outgoing.getAll('files[0]')).toHaveLength(1)
    expect(outgoing.getAll('files[1]')).toHaveLength(1)
    expect((outgoing.get('files[0]') as File).name).toBe('a.txt')
    expect((outgoing.get('files[0]') as File).size).toBe(3)
    expect((outgoing.get('files[1]') as File).size).toBe(5)
    expect(new Headers(init.headers).has('Content-Type')).toBe(false)
  })

  it('rejects duplicate JSON payloads and oversized chunked requests', async () => {
    const form = multipartRequest()
    form.append('payload', JSON.stringify(validNotification))
    const duplicate = await notifyRequest(botBindings, form)
    expect(duplicate.status).toBe(422)
    const cancel = vi.fn()
    let sent = 0
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          sent += 1
          controller.enqueue(new Uint8Array(4096))
        },
        cancel,
      },
      { highWaterMark: 0 },
    )
    const oversized = await makeRequest(botBindings, stream)
    expect(oversized.status).toBe(413)
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(sent).toBe(5)
    expect(discordFetch).not.toHaveBeenCalled()
  })

  it.each([
    [
      'too many files',
      [makeFile(1), makeFile(1), makeFile(1), makeFile(1)],
      'too_many_files',
      422,
    ],
    [
      'an oversized file',
      [makeFile(requestLimits.fileBytes + 1)],
      'files_too_large',
      413,
    ],
    [
      'oversized total files',
      [
        makeFile(3_500_000, 'a'),
        makeFile(3_500_000, 'b'),
        makeFile(3_500_000, 'c'),
      ],
      'files_too_large',
      413,
    ],
    [
      'an invalid filename',
      [makeFile(1, 'path/to/file.txt')],
      'invalid_file',
      422,
    ],
  ])(
    'rejects %s before Discord delivery',
    async (_name, files, error, status) => {
      const response = await notifyRequest(
        botBindings,
        multipartRequest(validNotification, files),
      )

      expect(response.status).toBe(status)
      await expect(response.json()).resolves.toEqual({ error })
      expect(discordFetch).not.toHaveBeenCalled()
    },
  )
})

describe('metadata, feedback, and delivery IDs', () => {
  it('adds standard metadata, a generated ID, and Bot feedback buttons', async () => {
    const response = await notifyRequest(botBindings, {
      ...validNotification,
      metadata: {
        environment: 'production',
        workflow: 'release',
        run_id: 'run-42',
        commit: 'abc123',
      },
      feedback: true,
    })

    expect(response.status).toBe(204)
    expect(await response.text()).toBe('')
    const id = response.headers.get('X-Notification-ID')
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    const payload = readJsonDiscordPayload()
    expect(payload.embeds[0]).toMatchObject({
      timestamp: expect.any(String),
      fields: expect.arrayContaining([
        { name: 'environment', value: 'production', inline: true },
        { name: 'workflow', value: 'release', inline: true },
        { name: 'run_id', value: 'run-42', inline: true },
        { name: 'commit', value: 'abc123', inline: true },
      ]),
    })
    expect(payload.embeds[0].footer?.text).toContain(`id: ${id}`)
    expect(payload.components?.[0].components).toEqual([
      expect.objectContaining({
        custom_id: `notifyd:ack:${id}`,
        label: '確認',
      }),
      expect.objectContaining({
        custom_id: `notifyd:feedback:${id}`,
        label: 'フィードバック',
      }),
    ])
  })

  it.each([
    { metadata: { unknown: 'value' } },
    { metadata: { commit: 'x'.repeat(101) } },
    { metadata: { run_id: 42 } },
    { feedback: 'yes' },
  ])('rejects invalid metadata or feedback input %j', async (extra) => {
    expect(
      (await notifyRequest(botBindings, { ...validNotification, ...extra }))
        .status,
    ).toBe(422)
    expect(discordFetch).not.toHaveBeenCalled()
  })

  it('rejects feedback on a Webhook target', async () => {
    const response = await notifyRequest(webhookBindings, {
      ...validNotification,
      feedback: true,
    })
    expect(response.status).toBe(422)
    expect(discordFetch).not.toHaveBeenCalled()
  })
})

describe('bounded Discord retries and error handling', () => {
  it('retries 429 and 5xx responses at most three times with a stable nonce', async () => {
    discordFetch
      .mockResolvedValueOnce(
        new Response(null, {
          status: 500,
          headers: { 'Retry-After': '0' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 429,
          headers: { 'Retry-After': '0' },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))

    const response = await notifyRequest(botBindings, validNotification)

    expect(response.status).toBe(204)
    expect(discordFetch).toHaveBeenCalledTimes(3)
    const nonces = discordFetch.mock.calls.map(
      ([, init]) =>
        (JSON.parse((init as RequestInit).body as string) as DiscordPayload)
          .nonce,
    )
    expect(new Set(nonces).size).toBe(1)
    expect(nonces[0]).toHaveLength(25)
    expect(readJsonDiscordPayload().enforce_nonce).toBe(true)
  })

  it.each([
    [0, 204, 2],
    [3, 502, 1],
    [-1, 502, 1],
  ])(
    'honors Discord JSON retry_after=%s',
    async (retryAfter, status, attempts) => {
      discordFetch.mockResolvedValueOnce(
        Response.json({ retry_after: retryAfter }, { status: 429 }),
      )
      const response = await notifyRequest(botBindings, validNotification)
      expect(response.status).toBe(status)
      expect(discordFetch).toHaveBeenCalledTimes(attempts)
    },
  )

  it('does not retry non-retryable 4xx responses or network failures', async () => {
    discordFetch.mockResolvedValueOnce(new Response(null, { status: 400 }))
    const badRequest = await notifyRequest(botBindings, validNotification)
    expect(badRequest.status).toBe(502)
    expect(discordFetch).toHaveBeenCalledTimes(1)

    discordFetch.mockReset()
    discordFetch.mockRejectedValueOnce(new Error('network failure'))
    const networkFailure = await notifyRequest(botBindings, validNotification)
    expect(networkFailure.status).toBe(502)
    expect(discordFetch).toHaveBeenCalledTimes(1)
  })

  it('does not shorten an over-budget Retry-After wait', async () => {
    discordFetch.mockResolvedValueOnce(
      new Response(null, {
        status: 429,
        headers: { 'Retry-After': '3' },
      }),
    )

    const response = await notifyRequest(botBindings, validNotification)

    expect(response.status).toBe(502)
    expect(discordFetch).toHaveBeenCalledTimes(1)
  })

  it('does not log Discord credentials or raw failure details', async () => {
    const error = new Error(`Discord failed with ${botToken}`)
    discordFetch.mockRejectedValueOnce(error)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const response = await notifyRequest(botBindings, validNotification)

    expect(response.status).toBe(502)
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(botToken)
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain(error.message)
  })
})
