import { createHash } from 'node:crypto'
import { APIError } from 'payload'

/** Requests per subject and operation in the current minute (in memory: the service runs as one instance). */
const windows = new Map<string, { count: number; expires: number }>()

/**
 * Rate limit for a signed-in subject (for example a staff account), whatever address the requests come from:
 * `limit` requests per minute per subject and operation.
 */
export function rateLimitSubject(subject: string, operation: string, limit = 60) {
  const now = Date.now()
  for (const [key, value] of windows) if (value.expires < now) windows.delete(key)
  const key = createHash('sha256').update(`${operation}:${subject}`).digest('hex')
  const value = windows.get(key) ?? { count: 0, expires: now + 60_000 }
  value.count += 1
  windows.set(key, value)
  if (windows.size > 2000) windows.delete(windows.keys().next().value!)
  if (value.count > limit) throw new APIError('Too many requests. Please wait a minute and try again.', 429)
}
