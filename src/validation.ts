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

async function readLimitedBody(
  request: Request,
  limit: number,
): Promise<Uint8Array<ArrayBuffer>> {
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
    if (!Number.isFinite(contentLength) || contentLength > limit) {
      throw new RequestValidationError('body_too_large', 413)
    }
  }

  const reader = request.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) {
        await reader.cancel()
        throw new RequestValidationError('body_too_large', 413)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const body = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}

function parseNotification(rawBody: string): NotificationInput {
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
    'metadata',
    'feedback',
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
  let metadata: NotificationInput['metadata']
  if (parsed.metadata !== undefined) {
    if (
      !isRecord(parsed.metadata) ||
      Object.keys(parsed.metadata).some(
        (key) => !['environment', 'workflow', 'run_id', 'commit'].includes(key),
      )
    ) {
      throw new RequestValidationError('invalid_metadata', 422)
    }
    metadata = {}
    for (const key of [
      'environment',
      'workflow',
      'run_id',
      'commit',
    ] as const) {
      const value = validateText(parsed.metadata, key, 100)
      if (value !== undefined) metadata[key] = value
    }
  }
  if (parsed.feedback !== undefined && typeof parsed.feedback !== 'boolean') {
    throw new RequestValidationError('invalid_feedback', 422)
  }

  return {
    status,
    project,
    title,
    ...(summary === undefined ? {} : { summary }),
    ...(url === undefined ? {} : { url }),
    ...(source === undefined ? {} : { source }),
    ...(metadata === undefined ? {} : { metadata }),
    ...(parsed.feedback === undefined ? {} : { feedback: parsed.feedback }),
  }
}

export async function parseNotificationRequest(
  request: Request,
): Promise<{ notification: NotificationInput; files: File[] }> {
  const contentType = request.headers.get('Content-Type') ?? ''
  const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase()
  if (mediaType === 'application/json') {
    const bytes = await readLimitedBody(request, requestLimits.bodyBytes)
    return {
      notification: parseNotification(new TextDecoder().decode(bytes)),
      files: [],
    }
  }
  if (mediaType !== 'multipart/form-data') {
    throw new RequestValidationError('unsupported_content_type', 400)
  }
  const bytes = await readLimitedBody(request, requestLimits.multipartBytes)
  let form: FormData
  try {
    form = await new Response(bytes, {
      headers: { 'Content-Type': contentType },
    }).formData()
  } catch {
    throw new RequestValidationError('malformed_multipart', 400)
  }
  if ([...form.keys()].some((key) => key !== 'payload' && key !== 'files')) {
    throw new RequestValidationError('unknown_field', 422)
  }
  const payloads = form.getAll('payload')
  if (payloads.length !== 1 || typeof payloads[0] !== 'string') {
    throw new RequestValidationError('invalid_payload', 422)
  }
  if (
    new TextEncoder().encode(payloads[0]).byteLength > requestLimits.bodyBytes
  ) {
    throw new RequestValidationError('payload_too_large', 413)
  }
  const files = form.getAll('files')
  if (files.length > requestLimits.fileCount)
    throw new RequestValidationError('too_many_files', 422)
  let total = 0
  const attachments: File[] = []
  for (const file of files) {
    if (
      typeof file === 'string' ||
      !file.name ||
      file.name.length > 100 ||
      /[/\\]/.test(file.name) ||
      [...file.name].some(
        (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
      )
    ) {
      throw new RequestValidationError('invalid_file', 422)
    }
    total += file.size
    if (
      file.size > requestLimits.fileBytes ||
      total > requestLimits.totalFileBytes
    ) {
      throw new RequestValidationError('files_too_large', 413)
    }
    attachments.push(file)
  }
  return { notification: parseNotification(payloads[0]), files: attachments }
}
