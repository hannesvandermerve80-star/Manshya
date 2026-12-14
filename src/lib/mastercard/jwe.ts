import { createCipheriv, createDecipheriv, createHash, privateDecrypt, publicEncrypt, randomBytes, constants, type KeyObject, X509Certificate } from 'node:crypto'

/**
 * Mastercard payload encryption: JWE compact serialisation with RSA-OAEP-256 key wrapping and A256GCM content
 * encryption. The request body is encrypted with the client encryption certificate and sent as
 * {"encryptedValue": "<JWE>"}; encrypted responses are decrypted with the Mastercard encryption private key.
 * The key id (kid) is the SHA-256 fingerprint of the certificate's public key, as Mastercard identifies it.
 */
const b64u = (b: Buffer) => b.toString('base64url')

/** The public key fingerprint Mastercard uses as kid: hex SHA-256 of the DER SubjectPublicKeyInfo. */
export const publicKeyFingerprint = (cert: X509Certificate) => createHash('sha256').update(cert.publicKey.export({ type: 'spki', format: 'der' })).digest('hex')

export function encryptJwe(plaintext: string, cert: X509Certificate): string {
  const header = { alg: 'RSA-OAEP-256', enc: 'A256GCM', kid: publicKeyFingerprint(cert), cty: 'application/json' }
  const protectedHeader = b64u(Buffer.from(JSON.stringify(header)))
  const cek = randomBytes(32), iv = randomBytes(12)
  const encryptedKey = publicEncrypt({ key: cert.publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, cek)
  const cipher = createCipheriv('aes-256-gcm', cek, iv)
  cipher.setAAD(Buffer.from(protectedHeader, 'ascii'))
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return [protectedHeader, b64u(encryptedKey), b64u(iv), b64u(ciphertext), b64u(cipher.getAuthTag())].join('.')
}

export function decryptJwe(jwe: string, privateKey: KeyObject): string {
  const parts = jwe.split('.')
  if (parts.length !== 5) throw new Error('Not a compact JWE.')
  const [protectedHeader, encryptedKey, iv, ciphertext, tag] = parts
  const header = JSON.parse(Buffer.from(protectedHeader, 'base64url').toString('utf8')) as { alg?: string; enc?: string }
  if (header.alg !== 'RSA-OAEP-256' || header.enc !== 'A256GCM') throw new Error('Unsupported JWE algorithms.')
  const cek = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(encryptedKey, 'base64url'))
  // A256GCM: 96-bit IV and a full 128-bit tag. A shorter tag is refused, never accepted as authentication.
  const ivBytes = Buffer.from(iv, 'base64url'), tagBytes = Buffer.from(tag, 'base64url')
  if (ivBytes.length !== 12 || tagBytes.length !== 16 || cek.length !== 32) throw new Error('Invalid JWE.')
  const decipher = createDecipheriv('aes-256-gcm', cek, ivBytes, { authTagLength: 16 })
  decipher.setAAD(Buffer.from(protectedHeader, 'ascii'))
  decipher.setAuthTag(tagBytes)
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8')
}
