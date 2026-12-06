import { createCipheriv, generateKeyPairSync } from 'node:crypto';

export const FIELDS = [
  'aesPkamPublicKey',
  'aesPkamPrivateKey',
  'aesEncryptPublicKey',
  'aesEncryptPrivateKey',
] as const;

/** Base64 AES-CTR ciphertext of [plaintext], PKCS#7-padded to 16 bytes, zero IV: the C1 at-rest format. */
export function selfEncrypt(key: Buffer, plaintext: string): string {
  const text = Buffer.from(plaintext, 'utf8');
  const pad = 16 - (text.length % 16);
  return encryptRaw(key, Buffer.concat([text, Buffer.alloc(pad, pad)]));
}

/** Base64 AES-CTR ciphertext of [bytes] as given, with no padding added. */
export function encryptRaw(key: Buffer, bytes: Buffer): string {
  const cipher = createCipheriv(`aes-${key.length * 8}-ctr`, key, Buffer.alloc(16));
  return Buffer.concat([cipher.update(bytes), cipher.final()]).toString('base64');
}

/** A fresh RSA-2048 pair as the base64 DER text the .atKeys fields hold. */
export function rsaPair(): { publicKey: string; privateKey: string } {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    publicKey: pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
  };
}

/** A plain document with real DER fields and a selfEncryptionKey [key]. */
export function plainDocument(key: Buffer): Record<string, string> {
  const pkam = rsaPair();
  const enc = rsaPair();
  return {
    aesPkamPublicKey: pkam.publicKey,
    aesPkamPrivateKey: pkam.privateKey,
    aesEncryptPublicKey: enc.publicKey,
    aesEncryptPrivateKey: enc.privateKey,
    selfEncryptionKey: key.toString('base64'),
    apkamSymmetricKey: 'left-alone',
  };
}

/** [plain] with the four fields self-encrypted under [key]. */
export function encryptedDocument<T extends Record<string, unknown>>(plain: T, key: Buffer): T {
  const out = { ...plain };
  for (const field of FIELDS) (out as Record<string, unknown>)[field] = selfEncrypt(key, plain[field] as string);
  return out;
}
