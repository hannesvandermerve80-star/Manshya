import 'server-only'
import { cookies } from 'next/headers'
import { createPayloadRequest, getPayload, JWTAuthentication, logoutOperation } from 'payload'
import config from '@payload-config'

const cookieName = 'app-session'
export function createAppAuth(collection: 'users') {
  const currentUser = async () => {
    const token = (await cookies()).get(cookieName)?.value
    if (!token) return null
    const payload = await getPayload({ config })
    const authHeaders = new Headers({ Authorization: `JWT ${token}` })
    // Use Payload's own local strategy for locally issued app-user credentials.
    // The managed CMS strategy validates platform SSO tokens, not these tokens.
    const { user } = await JWTAuthentication({ headers: authHeaders, payload })
    return user?.collection === collection ? user : null
  }
  const login = async (email: string, password: string) => {
    const payload = await getPayload({ config })
    const result = await payload.login({ collection, data: { email, password } })
    if (!result.token) throw new Error('Unable to sign in.')
    const secure = process.env.NODE_ENV === 'production' || Boolean(process.env.FIGMA_PUBLIC_URL?.startsWith('https://'))
    ;(await cookies()).set(cookieName, result.token, { httpOnly: true, secure, sameSite: process.env.FIGMA_PUBLIC_URL && secure ? 'none' : 'lax', path: '/', maxAge: 2 * 60 * 60 })
    return result.user
  }
  const logout = async (allSessions = false) => {
    const payload = await getPayload({ config })
    const token = (await cookies()).get(cookieName)?.value
    if (token) {
      const { user } = await JWTAuthentication({ headers: new Headers({ Authorization: `JWT ${token}` }), payload })
      if (user?.collection === collection) {
        const req = await createPayloadRequest({ payload, user })
        await logoutOperation({ req, collection: payload.collections[collection], allSessions })
      }
    }
    ;(await cookies()).delete(cookieName)
  }
  const confirmPassword = async (email: string, password: string) => {
    const payload = await getPayload({ config })
    // Payload performs password checking and account lockout; no custom hashing.
    const result = await payload.login({ collection, data: { email, password } })
    if (!result.token) throw new Error('Your current password could not be verified.')
    // Remove the temporary verification session rather than leaving an unused login.
    const { user } = await JWTAuthentication({ headers: new Headers({ Authorization: `JWT ${result.token}` }), payload })
    if (user?.collection !== collection) throw new Error('Your current password could not be verified.')
    const req = await createPayloadRequest({ payload, user })
    await logoutOperation({ req, collection: payload.collections[collection], allSessions: false })
  }
  return { currentUser, login, logout, confirmPassword }
}
export const appAuth = createAppAuth('users')
