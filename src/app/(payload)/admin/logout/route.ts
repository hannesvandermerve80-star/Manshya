import { redirect } from 'next/navigation'
import type { NextRequest } from 'next/server'
import { createPayloadRequest, getPayload, logoutOperation } from 'payload'
import { generateExpiredPayloadCookie } from 'payload/shared'
import config from '@payload-config'
import { isFigmaHosted } from '@/lib/hosting'

// Figma Make hosting: Payload's default /admin/logout lands on /admin/login, which the Make preview iframe auto-login
// re-authenticates. Route through the platform's SSO logout endpoint (clears the session) and land on the site index.
function figmaLogout(request: NextRequest) {
  // Next standalone constructs nextUrl from its internal listener. Gatekeeper
  // rewrites Host to the viewer hostname before invoking the Lambda.
  const host = request.headers.get('host')
  const viewerOrigin = host ? `${request.nextUrl.protocol}//${host}` : undefined
  const origin = process.env.FIGMA_PUBLIC_URL || viewerOrigin
  const logoutRedirect = new URL('/', origin).toString()

  // Logout is a collection endpoint, so its path uses the Admins collection slug.
  redirect(`/api/admins/sso/logout?redirect=${encodeURIComponent(logoutRedirect)}`)
}

/**
 * Standalone (Railway, Docker, local): there is no SSO endpoint, so log out here with Payload's own logout operation.
 * It removes this sign-in's session from the admin record, so the old token stops working even if it was copied, and
 * the sign-in cookie is expired. The browser then lands on the back-office sign-in page. If Payload cannot start or
 * the session cannot be ended, the cookie is still expired (the session then ends when it expires).
 */
async function standaloneLogout(request: NextRequest) {
  // A logout started from another site (a link or image elsewhere) is ignored: browsers send Sec-Fetch-Site.
  if (request.headers.get('sec-fetch-site') === 'cross-site') return new Response(null, { status: 303, headers: { Location: '/admin', 'Cache-Control': 'no-store' } })
  // Payload's default cookie (prefix "payload"), used when Payload cannot start.
  let expired = 'payload-token=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; HttpOnly; SameSite=Lax'
  try {
    const payload = await getPayload({ config })
    const collection = payload.collections.admins
    expired = generateExpiredPayloadCookie({ collectionAuthConfig: collection.config.auth, config: payload.config, cookiePrefix: payload.config.cookiePrefix })
    try {
      const { user } = await payload.auth({ headers: request.headers })
      if (user && user.collection === 'admins') {
        const req = await createPayloadRequest({ payload, user, req: { headers: request.headers } })
        await logoutOperation({ collection, req })
      }
    } catch (error) {
      payload.logger.warn(`[admin] logout could not end the session: ${error instanceof Error ? error.message : 'unknown error'}`)
    }
  } catch (error) {
    console.error('[admin] logout could not start Payload:', error instanceof Error ? error.message : 'unknown error')
  }
  // A relative Location: behind a proxy, nextUrl.origin can be the internal listener rather than the public host.
  return new Response(null, { status: 303, headers: { Location: '/admin/login', 'Set-Cookie': expired, 'Cache-Control': 'no-store' } })
}

export async function GET(request: NextRequest) {
  if (isFigmaHosted()) return figmaLogout(request)
  return standaloneLogout(request)
}
