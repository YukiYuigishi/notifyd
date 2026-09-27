import { beforeAll, describe, expect, it } from 'vitest'
import { buildFeedbackComponents } from '../src/interactions'
import { discordInteractionRoutes } from '../src/routes/discord-interactions'
import type { AppEnv } from '../src/types'

const guildId = '100000000000000001'
const channelId = '200000000000000002'
const userId = '300000000000000003'
const notificationId = '550e8400-e29b-41d4-a716-446655440000'

let keyPair: CryptoKeyPair
let publicKeyHex: string

const configuredBindings = (): AppEnv['Bindings'] =>
  ({
    DISCORD_PUBLIC_KEY: publicKeyHex,
    DISCORD_ALLOWED_GUILD_IDS: guildId,
    DISCORD_ALLOWED_CHANNEL_IDS: channelId,
    DISCORD_ALLOWED_USER_IDS: userId,
  }) as AppEnv['Bindings']

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

async function signedRequest(
  body: string,
  options: { timestamp?: string; signature?: string } = {},
): Promise<Request> {
  const timestamp =
    options.timestamp ?? Math.floor(Date.now() / 1000).toString()
  const signature =
    options.signature ??
    hex(
      await crypto.subtle.sign(
        { name: 'Ed25519' } as Parameters<SubtleCrypto['sign']>[0],
        keyPair.privateKey,
        new TextEncoder().encode(timestamp + body),
      ),
    )

  return new Request('https://notifyd.test/discord/interactions', {
    method: 'POST',
    headers: {
      'X-Signature-Timestamp': timestamp,
      'X-Signature-Ed25519': signature,
      Authorization: 'Bearer this-is-not-required',
    },
    body,
  })
}

async function interactionRequest(
  payload: unknown,
  bindings = configuredBindings(),
): Promise<Response> {
  return discordInteractionRoutes.fetch(
    await signedRequest(JSON.stringify(payload)),
    bindings,
  )
}

const validContext = {
  guild_id: guildId,
  channel_id: channelId,
  member: { user: { id: userId } },
}

beforeAll(async () => {
  keyPair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair
  publicKeyHex = hex(
    (await crypto.subtle.exportKey('raw', keyPair.publicKey)) as ArrayBuffer,
  )
})

describe('Discord interaction signatures', () => {
  it('answers a signed Ping without allowlist configuration or bearer auth', async () => {
    const response = await interactionRequest(
      { type: 1 },
      { DISCORD_PUBLIC_KEY: publicKeyHex },
    )

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ type: 1 })
  })

  it('rejects bad, stale, and future signatures', async () => {
    const body = JSON.stringify({ type: 1 })
    const bad = await discordInteractionRoutes.fetch(
      await signedRequest(body, { signature: '00'.repeat(64) }),
      configuredBindings(),
    )
    const stale = await discordInteractionRoutes.fetch(
      await signedRequest(body, {
        timestamp: (Math.floor(Date.now() / 1000) - 301).toString(),
      }),
      configuredBindings(),
    )
    const future = await discordInteractionRoutes.fetch(
      await signedRequest(body, {
        timestamp: (Math.floor(Date.now() / 1000) + 301).toString(),
      }),
      configuredBindings(),
    )

    expect(bad.status).toBe(401)
    expect(stale.status).toBe(401)
    expect(future.status).toBe(401)
  })

  it('bounds the signed body and rejects malformed JSON', async () => {
    const oversizedBody = 'x'.repeat(64 * 1024 + 1)
    const oversized = await discordInteractionRoutes.fetch(
      await signedRequest(oversizedBody),
      configuredBindings(),
    )
    const malformedBody = '{'
    const malformed = await discordInteractionRoutes.fetch(
      await signedRequest(malformedBody),
      configuredBindings(),
    )

    expect(oversized.status).toBe(413)
    expect(malformed.status).toBe(422)
  })

  it('rejects an oversized streamed body and cancels the reader', async () => {
    let canceled = false
    let chunkNumber = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (chunkNumber === 0) {
          chunkNumber += 1
          controller.enqueue(new Uint8Array(64 * 1024))
          return
        }
        if (chunkNumber === 1) {
          chunkNumber += 1
          controller.enqueue(new Uint8Array([1]))
          return
        }
        // Keep the stream open so the route must cancel it after crossing the
        // limit instead of observing a naturally completed stream.
      },
      cancel() {
        canceled = true
      },
    })
    const request = {
      method: 'POST',
      url: 'https://notifyd.test/discord/interactions',
      headers: new Headers({ 'X-Signature-Timestamp': '0' }),
      body,
    } as unknown as Request
    const response = await discordInteractionRoutes.fetch(
      request,
      configuredBindings(),
    )

    expect(response.status).toBe(413)
    expect(canceled).toBe(true)
  })

  it('rejects a declared oversized body before reading it', async () => {
    const response = await discordInteractionRoutes.fetch(
      new Request('https://notifyd.test/discord/interactions', {
        method: 'POST',
        headers: { 'Content-Length': String(64 * 1024 + 1) },
        body: '{}',
      }),
      configuredBindings(),
    )

    expect(response.status).toBe(413)
  })
})

describe('Discord interaction allowlists and payloads', () => {
  it('requires all non-Ping allowlists and rejects DMs', async () => {
    const command = {
      ...validContext,
      type: 2,
      data: { name: 'notifyd', options: [] },
    }
    const missingConfig = await interactionRequest(command, {
      DISCORD_PUBLIC_KEY: publicKeyHex,
    } as AppEnv['Bindings'])
    const dm = await interactionRequest(
      {
        type: 2,
        channel_id: channelId,
        user: { id: userId },
        data: { name: 'notifyd', options: [] },
      },
      configuredBindings(),
    )

    expect(missingConfig.status).toBe(500)
    expect(dm.status).toBe(403)
  })

  it.each([
    ['guild', { ...validContext, guild_id: '999999999999999999' }],
    ['channel', { ...validContext, channel_id: '999999999999999999' }],
    [
      'user',
      { ...validContext, member: { user: { id: '999999999999999999' } } },
    ],
  ])('rejects a non-allowlisted %s', async (_name, context) => {
    const response = await interactionRequest(
      { ...context, type: 2, data: { name: 'notifyd' } },
      configuredBindings(),
    )
    expect(response.status).toBe(403)
  })

  it('handles /notifyd and validates its optional notification ID', async () => {
    const response = await interactionRequest({
      ...validContext,
      type: 2,
      data: {
        name: 'notifyd',
        options: [{ name: 'notification_id', type: 3, value: notificationId }],
      },
    })
    const invalid = await interactionRequest({
      ...validContext,
      type: 2,
      data: {
        name: 'notifyd',
        options: [{ name: 'notification_id', type: 3, value: 'bad value' }],
      },
    })

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      type: 4,
      data: { flags: 64, content: expect.stringContaining(notificationId) },
    })
    expect(invalid.status).toBe(422)
  })

  it('acknowledges and opens feedback from buttons', async () => {
    const [row] = buildFeedbackComponents(notificationId)
    const [ackButton, feedbackButton] = row.components
    const ack = await interactionRequest({
      ...validContext,
      type: 3,
      message: { id: '400000000000000004' },
      data: { component_type: 2, custom_id: ackButton.custom_id },
    })
    const feedback = await interactionRequest({
      ...validContext,
      type: 3,
      message: { id: '400000000000000004' },
      data: { component_type: 2, custom_id: feedbackButton.custom_id },
    })

    expect(ack.status).toBe(200)
    await expect(ack.json()).resolves.toMatchObject({
      type: 7,
      data: { content: 'Acknowledged.', components: [] },
    })
    expect(feedback.status).toBe(200)
    await expect(feedback.json()).resolves.toMatchObject({
      type: 9,
      data: { custom_id: `notifyd:submit:${notificationId}` },
    })
  })

  it('updates an attached message for modal submit and falls back to ephemeral', async () => {
    const modal = {
      ...validContext,
      type: 5,
      data: {
        custom_id: `notifyd:submit:${notificationId}`,
        components: [
          {
            type: 1,
            components: [
              { type: 4, custom_id: 'feedback', value: '<@everyone> works' },
            ],
          },
        ],
      },
    }
    const attached = await interactionRequest({
      ...modal,
      message: { id: '400000000000000004' },
    })
    const standalone = await interactionRequest(modal)

    expect(attached.status).toBe(200)
    await expect(attached.json()).resolves.toMatchObject({
      type: 7,
      data: {
        components: [],
        allowed_mentions: { parse: [] },
        content: expect.stringContaining('<@everyone>'),
      },
    })
    expect(standalone.status).toBe(200)
    await expect(standalone.json()).resolves.toMatchObject({
      type: 4,
      data: { flags: 64 },
    })
  })

  it('rejects malformed interaction data and malformed component IDs', async () => {
    const malformed = await interactionRequest({
      ...validContext,
      type: 3,
      data: { component_type: 2, custom_id: 'notifyd:ack:not valid' },
    })
    const unknownCommand = await interactionRequest({
      ...validContext,
      type: 2,
      data: { name: 'other-command' },
    })
    const malformedUser = await interactionRequest({
      ...validContext,
      type: 2,
      member: { user: { id: 'not-a-discord-id' } },
      data: { name: 'notifyd' },
    })

    expect(malformed.status).toBe(422)
    expect(unknownCommand.status).toBe(422)
    expect(malformedUser.status).toBe(422)
  })

  it('returns method not allowed for non-POST requests', async () => {
    const response = await discordInteractionRoutes.fetch(
      new Request('https://notifyd.test/discord/interactions', {
        method: 'GET',
      }),
      configuredBindings(),
    )

    expect(response.status).toBe(405)
    expect(response.headers.get('Allow')).toBe('POST')
  })
})
