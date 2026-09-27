import { buildFeedbackComponents } from './interactions'
import type {
  AppEnv,
  DeliveryMetadata,
  DiscordWebhookPayload,
  NotificationInput,
  NotificationStatus,
} from './types'

const statusPresentation: Record<
  NotificationStatus,
  { emoji: string; color: number }
> = {
  success: { emoji: '✅', color: 0x57f287 },
  needs_action: { emoji: '🟡', color: 0xfee75c },
  failure: { emoji: '🔴', color: 0xed4245 },
  info: { emoji: 'ℹ️', color: 0x5865f2 },
}

export function buildDiscordPayload(
  notification: NotificationInput,
  delivery?: DeliveryMetadata,
): DiscordWebhookPayload {
  const presentation = statusPresentation[notification.status]
  const embed = {
    title: `${presentation.emoji} ${notification.title}`,
    color: presentation.color,
    fields: [
      {
        name: 'Project',
        value: notification.project,
        inline: true,
      },
      ...Object.entries(notification.metadata ?? {})
        .filter(([, value]) => value.length > 0)
        .map(([name, value]) => ({ name, value, inline: true })),
    ],
    ...(notification.summary === undefined
      ? {}
      : { description: notification.summary }),
    ...(notification.url === undefined ? {} : { url: notification.url }),
    ...(notification.source === undefined
      ? {}
      : { footer: { text: `source: ${notification.source}` } }),
    ...(delivery === undefined
      ? {}
      : {
          timestamp: delivery.timestamp,
          footer: {
            text: [
              notification.source && `source: ${notification.source}`,
              `sender: ${delivery.sender}`,
              `id: ${delivery.id}`,
            ]
              .filter(Boolean)
              .join(' | '),
          },
        }),
  }

  return {
    embeds: [embed],
    allowed_mentions: { parse: [] },
  }
}

export type DiscordTarget =
  | { kind: 'bot'; url: string; token: string }
  | { kind: 'webhook'; url: string }

export function getDiscordTarget(
  env: AppEnv['Bindings'],
): DiscordTarget | undefined {
  const token = env.DISCORD_BOT_TOKEN ?? env.DISCORD_API_KEY
  if (token !== undefined || env.DISCORD_CHANNEL_ID !== undefined) {
    if (
      !token ||
      !/^\S{1,512}$/.test(token) ||
      !/^[0-9]{1,20}$/.test(env.DISCORD_CHANNEL_ID ?? '')
    )
      return undefined
    return {
      kind: 'bot',
      token,
      url: `https://discord.com/api/v10/channels/${env.DISCORD_CHANNEL_ID}/messages`,
    }
  }
  if (!env.DISCORD_WEBHOOK_URL) return undefined
  try {
    const url = new URL(env.DISCORD_WEBHOOK_URL)
    if (url.protocol !== 'https:' || url.username || url.password)
      return undefined
  } catch {
    return undefined
  }
  return { kind: 'webhook', url: env.DISCORD_WEBHOOK_URL }
}

async function retryDelay(
  response: Response,
  attempt: number,
): Promise<number | undefined> {
  const header = response.headers.get('Retry-After')
  let delay: number | undefined
  if (header !== null) {
    const seconds = Number(header)
    delay =
      header.trim() && Number.isFinite(seconds)
        ? seconds * 1000
        : Date.parse(header) - Date.now()
  } else if (response.status === 429) {
    try {
      const body: unknown = await response.json()
      if (
        typeof body === 'object' &&
        body !== null &&
        'retry_after' in body &&
        typeof body.retry_after === 'number'
      )
        delay = body.retry_after * 1000
    } catch {
      return undefined
    }
  }
  if (delay === undefined)
    return response.status === 429 ? undefined : 250 * 2 ** attempt
  // Never shorten Discord's wait. Give up if it exceeds our synchronous budget.
  return Number.isFinite(delay) && delay >= 0 && delay <= 2000
    ? Math.ceil(delay)
    : undefined
}

export async function sendToDiscord(
  notification: NotificationInput,
  target: DiscordTarget,
  delivery: DeliveryMetadata,
  files: File[] = [],
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const payload = {
    ...buildDiscordPayload(notification, delivery),
    ...(target.kind === 'bot'
      ? {
          nonce: delivery.id.replaceAll('-', '').slice(0, 25),
          enforce_nonce: true,
        }
      : {}),
    ...(notification.feedback
      ? { components: buildFeedbackComponents(delivery.id) }
      : {}),
    ...(files.length
      ? { attachments: files.map((file, id) => ({ id, filename: file.name })) }
      : {}),
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const headers: Record<string, string> =
      target.kind === 'bot' ? { Authorization: `Bot ${target.token}` } : {}
    let body: string | FormData
    if (files.length) {
      body = new FormData()
      body.set('payload_json', JSON.stringify(payload))
      for (const [index, file] of files.entries()) {
        body.append(`files[${index}]`, file, file.name)
      }
    } else {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(payload)
    }
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 5000)
    let delay: number | undefined
    try {
      const response = await fetcher(target.url, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal,
        redirect: 'manual',
      })
      if (response.ok) {
        await response.body?.cancel()
        return
      }
      if (attempt < 2 && (response.status === 429 || response.status >= 500))
        delay = await retryDelay(response, attempt)
      if (!response.bodyUsed) await response.body?.cancel()
    } finally {
      clearTimeout(timeout)
    }
    if (delay === undefined) throw new Error('Discord delivery failed')
    await new Promise((resolve) => setTimeout(resolve, delay))
  }
}
