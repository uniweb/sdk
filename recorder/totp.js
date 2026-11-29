/**
 * A time-based one-time code (RFC 6238, the form authenticator apps use): six digits from a base32
 * secret and the current 30-second window. For signing in an account whose second factor is a code.
 */
import { createHmac } from 'node:crypto'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/**
 * @param {string} secret - base32, as the engine answers it when the factor is enrolled
 * @param {number} [at] - milliseconds since the epoch
 * @returns {string}
 */
export function totpCode(secret, at = Date.now()) {
  let bits = ''
  for (const ch of secret.replace(/=+$/, '').replace(/\s+/g, '').toUpperCase()) bits += ALPHABET.indexOf(ch).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => Number.parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)))
  const mac = createHmac('sha1', key).update(counter).digest()
  const at4 = mac[mac.length - 1] & 0xf
  return String((mac.readUInt32BE(at4) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

/** Milliseconds until the next window, to wait for a code the engine hasn't seen. */
export const untilNextWindow = (at = Date.now()) => 30_000 - (at % 30_000) + 250
