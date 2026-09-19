export const notificationStatuses = [
  'success',
  'needs_action',
  'failure',
  'info',
] as const

export type NotificationStatus = (typeof notificationStatuses)[number]

export type NotificationInput = {
  status: NotificationStatus
  project: string
  title: string
  summary?: string
  url?: string
  source?: string
}

export type AppEnv = {
  Bindings: CloudflareBindings & {
    API_TOKEN?: string
    DISCORD_WEBHOOK_URL?: string
  }
}

export type DiscordEmbed = {
  title: string
  description?: string
  url?: string
  color: number
  fields: Array<{
    name: string
    value: string
    inline?: boolean
  }>
  footer?: {
    text: string
  }
}

export type DiscordWebhookPayload = {
  embeds: [DiscordEmbed]
  allowed_mentions: {
    parse: []
  }
}

export const requestLimits = {
  bodyBytes: 16 * 1024,
  projectLength: 100,
  titleLength: 240,
  summaryLength: 4_000,
  urlLength: 2_048,
  sourceLength: 100,
} as const
