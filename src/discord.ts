import type {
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
    ],
    ...(notification.summary === undefined
      ? {}
      : { description: notification.summary }),
    ...(notification.url === undefined ? {} : { url: notification.url }),
    ...(notification.source === undefined
      ? {}
      : { footer: { text: `source: ${notification.source}` } }),
  }

  return {
    embeds: [embed],
    allowed_mentions: { parse: [] },
  }
}

export async function sendToDiscord(
  notification: NotificationInput,
  webhookUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const response = await fetcher(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildDiscordPayload(notification)),
  })

  if (!response.ok) {
    throw new Error(`Discord webhook returned HTTP ${response.status}`)
  }
}
