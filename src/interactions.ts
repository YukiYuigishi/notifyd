/**
 * Discord's message-component shape is intentionally kept local to the
 * interaction endpoint.  The webhook payload types are not interchangeable
 * with interaction responses.
 */
export type DiscordButton = {
  type: 2
  style: 1 | 3
  label: string
  custom_id: string
}

export type DiscordActionRow = {
  type: 1
  components: [DiscordButton, DiscordButton]
}

const notificationIdPattern = /^[A-Za-z0-9_-]{1,64}$/

/**
 * Build the legacy action-row representation used by Discord message
 * components.  The notification ID is carried by both buttons so the
 * stateless interaction endpoint can identify the originating notification.
 */
export function buildFeedbackComponents(
  notificationId: string,
): [DiscordActionRow] {
  if (!notificationIdPattern.test(notificationId)) {
    throw new Error('invalid notification id')
  }

  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 3,
          label: '確認',
          custom_id: `notifyd:ack:${notificationId}`,
        },
        {
          type: 2,
          style: 1,
          label: 'フィードバック',
          custom_id: `notifyd:feedback:${notificationId}`,
        },
      ],
    },
  ]
}
