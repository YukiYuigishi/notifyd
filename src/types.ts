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
  metadata?: Partial<
    Record<'environment' | 'workflow' | 'run_id' | 'commit', string>
  >
  feedback?: boolean
}

export type ApiKey = {
  label: string
  token: string
  enabled: boolean
  projects?: string[]
  rateLimit: number
}

export type Sender = Omit<ApiKey, 'token'> & { rateLimitKey: string }

export type DeliveryMetadata = {
  id: string
  timestamp: string
  sender: string
}

export type AppEnv = {
  Bindings: CloudflareBindings & {
    API_TOKEN?: string
    API_KEYS_JSON?: string
    DISCORD_WEBHOOK_URL?: string
    DISCORD_BOT_TOKEN?: string
    DISCORD_API_KEY?: string
    DISCORD_CHANNEL_ID?: string
    DISCORD_PUBLIC_KEY?: string
    DISCORD_ALLOWED_GUILD_IDS?: string
    DISCORD_ALLOWED_CHANNEL_IDS?: string
    DISCORD_ALLOWED_USER_IDS?: string
  }
  Variables: { sender: Sender }
}

export type DiscordEmbed = {
  title: string
  description?: string
  url?: string
  color: number
  timestamp?: string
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
  multipartBytes: 11 * 1024 * 1024,
  fileBytes: 5 * 1024 * 1024,
  totalFileBytes: 10 * 1024 * 1024,
  fileCount: 3,
  projectLength: 100,
  titleLength: 240,
  summaryLength: 4_000,
  urlLength: 2_048,
  sourceLength: 100,
} as const
