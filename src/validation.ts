import {
  type NotificationInput,
  type NotificationStatus,
  notificationStatuses,
  requestLimits,
} from './types'

export class RequestValidationError extends Error {
  constructor(
    message: string,
    readonly statusCode: 400 | 413 | 422,
  ) {
    super(message)
    this.name = 'RequestValidationError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNotificationStatus(value: unknown): value is NotificationStatus {
  return (
    typeof value === 'string' &&
    notificationStatuses.includes(value as NotificationStatus)
  )
}

function validateText(
  body: Record<string, unknown>,
  field: string,
  maxLength: number,
): string | undefined
function validateText(
  body: Record<string, unknown>,
  field: string,
  maxLength: number,
  required: true,
): string
function validateText(
  body: Record<string, unknown>,
  field: string,
  maxLength: number,
  required = false,
): string | undefined {
  const value = body[field]
  if (value === undefined && !required) {
    return undefined
  }

  if (typeof value !== 'string' || (required && value.trim().length === 0)) {
    throw new RequestValidationError(`invalid_${field}`, 422)
  }

  if (value.length > maxLength) {
    throw new RequestValidationError(`${field}_too_long`, 422)
  }

  return value
}

function validateUrl(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined
  }

  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('unsupported protocol')
    }
  } catch {
    throw new RequestValidationError('invalid_url', 422)
  }

  return value
}

export async function parseNotificationRequest(
  request: Request,
): Promise<NotificationInput> {
  const contentType = request.headers.get('Content-Type') ?? ''
  const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase()
  if (mediaType !== 'application/json') {
    throw new RequestValidationError('content_type_must_be_json', 400)
  }

  const contentLengthHeader = request.headers.get('Content-Length')
  if (contentLengthHeader !== null) {
    const normalizedContentLength = contentLengthHeader.trim()
    const contentLength = Number(normalizedContentLength)
    if (
      normalizedContentLength === '' ||
      !/^\d+$/.test(normalizedContentLength)
    ) {
      throw new RequestValidationError('invalid_content_length', 400)
    }
    if (
      !Number.isFinite(contentLength) ||
      contentLength > requestLimits.bodyBytes
    ) {
      throw new RequestValidationError('body_too_large', 413)
    }
  }

  const rawBody = await request.text()
  if (new TextEncoder().encode(rawBody).byteLength > requestLimits.bodyBytes) {
    throw new RequestValidationError('body_too_large', 413)
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody)
  } catch {
    throw new RequestValidationError('malformed_json', 400)
  }

  if (!isRecord(parsed)) {
    throw new RequestValidationError('request_body_must_be_object', 422)
  }

  const allowedFields = new Set([
    'status',
    'project',
    'title',
    'summary',
    'url',
    'source',
  ])
  if (Object.keys(parsed).some((field) => !allowedFields.has(field))) {
    throw new RequestValidationError('unknown_field', 422)
  }

  const status = parsed.status
  if (!isNotificationStatus(status)) {
    throw new RequestValidationError('invalid_status', 422)
  }

  const project = validateText(
    parsed,
    'project',
    requestLimits.projectLength,
    true,
  )
  const title = validateText(parsed, 'title', requestLimits.titleLength, true)
  const summary = validateText(parsed, 'summary', requestLimits.summaryLength)
  const source = validateText(parsed, 'source', requestLimits.sourceLength)
  const url = validateUrl(validateText(parsed, 'url', requestLimits.urlLength))

  return {
    status,
    project,
    title,
    ...(summary === undefined ? {} : { summary }),
    ...(url === undefined ? {} : { url }),
    ...(source === undefined ? {} : { source }),
  }
}
