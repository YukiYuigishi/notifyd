import { Hono } from 'hono'
import type { AppEnv } from '../types'

const interactionBodyLimit = 64 * 1024
const signatureMaxAgeSeconds = 300
const discordIdPattern = /^\d{1,20}$/
const notificationIdPattern = /^[A-Za-z0-9_-]{1,64}$/
const componentIdPattern =
  /^notifyd:(ack|feedback|submit):([A-Za-z0-9_-]{1,64})$/

const interactionTypes = {
  ping: 1,
  applicationCommand: 2,
  messageComponent: 3,
  modalSubmit: 5,
} as const

const componentTypes = {
  actionRow: 1,
  button: 2,
  textInput: 4,
} as const

const responseTypes = {
  pong: 1,
  channelMessage: 4,
  updateMessage: 7,
  modal: 9,
} as const

const ephemeralFlag = 1 << 6

type InteractionBindings = Pick<
  AppEnv['Bindings'],
  | 'DISCORD_PUBLIC_KEY'
  | 'DISCORD_ALLOWED_GUILD_IDS'
  | 'DISCORD_ALLOWED_CHANNEL_IDS'
  | 'DISCORD_ALLOWED_USER_IDS'
>

type JsonRecord = Record<string, unknown>

type Interaction = JsonRecord & {
  type: number
}

type ParsedAllowlist = {
  guildIds: Set<string>
  channelIds: Set<string>
  userIds: Set<string>
}

class InteractionError extends Error {
  constructor(
    readonly errorCode: string,
    readonly statusCode: 400 | 401 | 403 | 413 | 422 | 500,
  ) {
    super(errorCode)
  }
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

function isDiscordId(value: unknown): value is string {
  return isString(value) && discordIdPattern.test(value)
}

function isNotificationId(value: unknown): value is string {
  return isString(value) && notificationIdPattern.test(value)
}

function decodeHex(value: string, expectedBytes: number): Uint8Array | null {
  if (!new RegExp(`^[0-9a-fA-F]{${expectedBytes * 2}}$`).test(value)) {
    return null
  }

  const bytes = new Uint8Array(expectedBytes)
  for (let index = 0; index < expectedBytes; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16)
  }
  return bytes
}

function parseTimestamp(value: string | undefined): number | null {
  if (!value || !/^\d{1,20}$/.test(value)) return null
  const timestamp = Number(value)
  return Number.isSafeInteger(timestamp) ? timestamp : null
}

function parseAllowlist(value: unknown): Set<string> | null {
  if (!isString(value) || value.trim() === '') return null

  const entries = value.split(',').map((entry) => entry.trim())
  if (entries.some((entry) => !isDiscordId(entry))) return null
  return new Set(entries)
}

function getUserId(interaction: Interaction): unknown {
  const member = interaction.member
  if (isRecord(member) && isRecord(member.user)) return member.user.id

  const user = interaction.user
  return isRecord(user) ? user.id : undefined
}

function validateBaseInteraction(interaction: unknown): Interaction {
  if (
    !isRecord(interaction) ||
    typeof interaction.type !== 'number' ||
    !Number.isInteger(interaction.type)
  ) {
    throw new InteractionError('invalid_interaction', 422)
  }

  const supportedTypes: readonly number[] = [
    interactionTypes.ping,
    interactionTypes.applicationCommand,
    interactionTypes.messageComponent,
    interactionTypes.modalSubmit,
  ]
  if (!supportedTypes.includes(interaction.type)) {
    throw new InteractionError('invalid_interaction', 422)
  }

  return interaction as Interaction
}

function validateInteractionIdentity(
  interaction: Interaction,
  allowlist: ParsedAllowlist,
): void {
  // A DM has no guild_id.  It is deliberately rejected even when an
  // allowlist happens to contain the channel and user IDs.
  if (
    !isDiscordId(interaction.guild_id) ||
    !isDiscordId(interaction.channel_id)
  ) {
    throw new InteractionError('forbidden', 403)
  }

  const userId = getUserId(interaction)
  if (!isDiscordId(userId))
    throw new InteractionError('invalid_interaction', 422)

  if (
    !allowlist.guildIds.has(interaction.guild_id) ||
    !allowlist.channelIds.has(interaction.channel_id) ||
    !allowlist.userIds.has(userId)
  ) {
    throw new InteractionError('forbidden', 403)
  }
}

function parseAllowlists(bindings: InteractionBindings): ParsedAllowlist {
  const guildIds = parseAllowlist(bindings.DISCORD_ALLOWED_GUILD_IDS)
  const channelIds = parseAllowlist(bindings.DISCORD_ALLOWED_CHANNEL_IDS)
  const userIds = parseAllowlist(bindings.DISCORD_ALLOWED_USER_IDS)

  if (!guildIds || !channelIds || !userIds) {
    throw new InteractionError('server_misconfigured', 500)
  }

  return { guildIds, channelIds, userIds }
}

function noMentions() {
  return { parse: [] as [] }
}

function connectedResponse(notificationId?: string): ResponsePayload {
  const suffix = notificationId ? ` (${notificationId})` : ''
  return {
    type: responseTypes.channelMessage,
    data: {
      content: `notifyd is connected${suffix}`,
      flags: ephemeralFlag,
      allowed_mentions: noMentions(),
    },
  }
}

function parseNotifydCommand(interaction: Interaction): ResponsePayload {
  const data = interaction.data
  if (!isRecord(data) || data.name !== 'notifyd') {
    throw new InteractionError('invalid_interaction', 422)
  }

  const options = data.options
  if (options === undefined) return connectedResponse()
  if (!Array.isArray(options) || options.length > 1) {
    throw new InteractionError('invalid_interaction', 422)
  }

  if (options.length === 0) return connectedResponse()
  if (!isRecord(options[0])) {
    throw new InteractionError('invalid_interaction', 422)
  }

  const option = options[0]
  if (
    option.name !== 'notification_id' ||
    option.type !== 3 ||
    !isNotificationId(option.value)
  ) {
    throw new InteractionError('invalid_interaction', 422)
  }

  return connectedResponse(option.value)
}

function parseComponentInteraction(interaction: Interaction): ResponsePayload {
  const data = interaction.data
  if (
    !isRecord(data) ||
    !isString(data.custom_id) ||
    data.component_type !== componentTypes.button
  ) {
    throw new InteractionError('invalid_interaction', 422)
  }

  const match = componentIdPattern.exec(data.custom_id)
  if (!match || !isNotificationId(match[2])) {
    throw new InteractionError('invalid_interaction', 422)
  }

  if (match[1] === 'ack') {
    return {
      type: responseTypes.updateMessage,
      data: {
        content: 'Acknowledged.',
        components: [],
        allowed_mentions: noMentions(),
      },
    }
  }

  if (match[1] !== 'feedback') {
    throw new InteractionError('invalid_interaction', 422)
  }

  return {
    type: responseTypes.modal,
    data: {
      custom_id: `notifyd:submit:${match[2]}`,
      title: 'Feedback',
      components: [
        {
          type: componentTypes.actionRow,
          components: [
            {
              type: componentTypes.textInput,
              custom_id: 'feedback',
              label: 'フィードバック',
              style: 2,
              required: true,
              max_length: 1000,
            },
          ],
        },
      ],
    },
  }
}

function getFeedbackValue(data: JsonRecord): string {
  if (!Array.isArray(data.components) || data.components.length !== 1) {
    throw new InteractionError('invalid_interaction', 422)
  }

  const row = data.components[0]
  if (
    !isRecord(row) ||
    row.type !== componentTypes.actionRow ||
    !Array.isArray(row.components) ||
    row.components.length !== 1
  ) {
    throw new InteractionError('invalid_interaction', 422)
  }

  const input = row.components[0]
  if (
    !isRecord(input) ||
    input.type !== componentTypes.textInput ||
    input.custom_id !== 'feedback' ||
    !isString(input.value) ||
    input.value.length > 1000
  ) {
    throw new InteractionError('invalid_interaction', 422)
  }

  return input.value
}

function parseModalSubmit(interaction: Interaction): ResponsePayload {
  const data = interaction.data
  if (!isRecord(data) || !isString(data.custom_id)) {
    throw new InteractionError('invalid_interaction', 422)
  }

  const match = /^notifyd:submit:([A-Za-z0-9_-]{1,64})$/.exec(data.custom_id)
  if (!match || !isNotificationId(match[1])) {
    throw new InteractionError('invalid_interaction', 422)
  }

  const feedback = getFeedbackValue(data)
  const responseData = {
    content:
      feedback.length > 0
        ? `Feedback received: ${feedback}`
        : 'Feedback received.',
    components: [],
    allowed_mentions: noMentions(),
  }

  if (isRecord(interaction.message)) {
    return { type: responseTypes.updateMessage, data: responseData }
  }

  return {
    type: responseTypes.channelMessage,
    data: { ...responseData, flags: ephemeralFlag },
  }
}

type ResponsePayload = {
  type: number
  data?: JsonRecord
}

function handleInteraction(interaction: Interaction): ResponsePayload {
  switch (interaction.type) {
    case interactionTypes.ping:
      return { type: responseTypes.pong }
    case interactionTypes.applicationCommand:
      return parseNotifydCommand(interaction)
    case interactionTypes.messageComponent:
      return parseComponentInteraction(interaction)
    case interactionTypes.modalSubmit:
      return parseModalSubmit(interaction)
    default:
      throw new InteractionError('invalid_interaction', 422)
  }
}

async function verifySignature(
  body: Uint8Array,
  timestampHeader: string | undefined,
  signatureHeader: string | undefined,
  publicKey: string | undefined,
): Promise<void> {
  const timestamp = parseTimestamp(timestampHeader)
  const keyBytes = publicKey ? decodeHex(publicKey, 32) : null
  const signature = signatureHeader ? decodeHex(signatureHeader, 64) : null

  if (!timestamp || !keyBytes || !signature) {
    throw new InteractionError('invalid_signature', 401)
  }
  if (!timestampHeader) {
    throw new InteractionError('invalid_signature', 401)
  }

  const now = Math.floor(Date.now() / 1000)
  if (Math.abs(now - timestamp) > signatureMaxAgeSeconds) {
    throw new InteractionError('invalid_signature', 401)
  }

  try {
    const ed25519Algorithm = { name: 'Ed25519' } as Parameters<
      SubtleCrypto['importKey']
    >[2]
    const key = await crypto.subtle.importKey(
      'raw',
      keyBytes,
      ed25519Algorithm,
      false,
      ['verify'],
    )
    const signedMessage = new Uint8Array(
      timestampHeader.length + body.byteLength,
    )
    signedMessage.set(new TextEncoder().encode(timestampHeader), 0)
    signedMessage.set(body, timestampHeader.length)
    const valid = await crypto.subtle.verify(
      ed25519Algorithm as Parameters<SubtleCrypto['verify']>[0],
      key,
      signature,
      signedMessage,
    )
    if (!valid) throw new InteractionError('invalid_signature', 401)
  } catch (error) {
    if (error instanceof InteractionError) throw error
    throw new InteractionError('invalid_signature', 401)
  }
}

async function parseSignedInteraction(
  request: Request,
  bindings: InteractionBindings,
): Promise<Interaction> {
  const contentLength = request.headers.get('Content-Length')
  if (contentLength !== null) {
    const normalizedContentLength = contentLength.trim()
    if (!/^\d+$/.test(normalizedContentLength)) {
      throw new InteractionError('invalid_interaction', 422)
    }
    const declaredLength = Number(normalizedContentLength)
    if (
      !Number.isSafeInteger(declaredLength) ||
      declaredLength > interactionBodyLimit
    ) {
      throw new InteractionError('payload_too_large', 413)
    }
  }

  const reader = request.body?.getReader()
  const chunks: Uint8Array[] = []
  let bodyLength = 0
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        bodyLength += value.byteLength
        if (bodyLength > interactionBodyLimit) {
          await reader.cancel()
          throw new InteractionError('payload_too_large', 413)
        }
        chunks.push(value)
      }
    } finally {
      reader.releaseLock()
    }
  }

  const body = new Uint8Array(bodyLength)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }

  await verifySignature(
    body,
    request.headers.get('X-Signature-Timestamp') ?? undefined,
    request.headers.get('X-Signature-Ed25519') ?? undefined,
    bindings.DISCORD_PUBLIC_KEY,
  )

  let parsed: unknown
  try {
    parsed = JSON.parse(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(body),
    )
  } catch {
    throw new InteractionError('invalid_interaction', 422)
  }

  return validateBaseInteraction(parsed)
}

export const discordInteractionRoutes = new Hono<AppEnv>()

discordInteractionRoutes.post('/discord/interactions', async (c) => {
  try {
    const bindings = c.env
    const interaction = await parseSignedInteraction(c.req.raw, bindings)

    if (interaction.type !== interactionTypes.ping) {
      const allowlist = parseAllowlists(bindings)
      validateInteractionIdentity(interaction, allowlist)
    }

    return c.json(handleInteraction(interaction))
  } catch (error) {
    if (error instanceof InteractionError) {
      return c.json({ error: error.errorCode }, error.statusCode)
    }

    // Do not log the request, signature, or exception: Discord payloads can
    // contain user-provided content and must never become application logs.
    return c.json({ error: 'internal_server_error' }, 500)
  }
})

discordInteractionRoutes.all('/discord/interactions', (c) => {
  c.header('Allow', 'POST')
  return c.json({ error: 'method_not_allowed' }, 405)
})
