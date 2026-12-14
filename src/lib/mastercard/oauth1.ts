import { createHash, createSign, randomBytes, type KeyObject } from 'node:crypto'

/**
 * Mastercard API request signing: OAuth 1.0a with RSA-SHA256 and a body hash (oauth_body_hash), as Mastercard
 * Developers requires for every request. Implemented with Node's crypto so no extra dependency handles the key.
 * https://developer.mastercard.com/platform/documentation/authentication/using-oauth-1a-to-access-mastercard-apis/
 */

/** RFC 3986 percent-encoding, as OAuth 1.0a requires (encodeURIComponent leaves !'()* unescaped). */
export const oauthEncode = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

/** The signature base string: METHOD & encoded base URI & encoded, sorted parameters (query and oauth_*). */
export function signatureBaseString(method: string, uri: string, oauthParams: Record<string, string>): string {
  const url = new URL(uri)
  const base = `${url.protocol}//${url.host.toLowerCase()}${url.pathname}`
  const pairs: [string, string][] = []
  url.searchParams.forEach((v, k) => pairs.push([oauthEncode(k), oauthEncode(v)]))
  for (const [k, v] of Object.entries(oauthParams)) pairs.push([oauthEncode(k), oauthEncode(v)])
  pairs.sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
  const params = pairs.map(([k, v]) => `${k}=${v}`).join('&')
  return `${method.toUpperCase()}&${oauthEncode(base)}&${oauthEncode(params)}`
}

/** The Authorization header for one request. nonce and timestamp are injectable for tests only. */
export function authorizationHeader(input: { uri: string; method: string; body: string; consumerKey: string; signingKey: KeyObject; nonce?: string; timestamp?: number }): string {
  const params: Record<string, string> = {
    oauth_body_hash: createHash('sha256').update(input.body, 'utf8').digest('base64'),
    oauth_consumer_key: input.consumerKey,
    oauth_nonce: input.nonce ?? randomBytes(12).toString('hex'),
    oauth_signature_method: 'RSA-SHA256',
    oauth_timestamp: String(input.timestamp ?? Math.floor(Date.now() / 1000)),
    oauth_version: '1.0',
  }
  const signature = createSign('RSA-SHA256').update(signatureBaseString(input.method, input.uri, params), 'utf8').sign(input.signingKey, 'base64')
  const all = { ...params, oauth_signature: signature }
  return 'OAuth ' + Object.entries(all).map(([k, v]) => `${k}="${oauthEncode(v)}"`).join(',')
}
