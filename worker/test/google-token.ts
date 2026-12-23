/** A test RSA key pair standing in for Google's, and a signer for test ID tokens. */

const RSA = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }

export const b64url = (bytes: string | ArrayBuffer) => Buffer.from(bytes as ArrayBuffer).toString('base64url')

/** `keys` holds the public key as kid 'key-1'. `signRaw` signs whatever it is given. */
export async function googleSigner() {
  const pair = (await crypto.subtle.generateKey(RSA, true, ['sign', 'verify'])) as CryptoKeyPair
  const keys = [{ ...((await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey), kid: 'key-1' } as JsonWebKey]
  async function signRaw(header: string, payload: string): Promise<string> {
    const data = `${b64url(header)}.${b64url(payload)}`
    const signature = await crypto.subtle.sign(RSA.name, pair.privateKey, new TextEncoder().encode(data))
    return `${data}.${b64url(signature)}`
  }
  return { keys, signRaw }
}
