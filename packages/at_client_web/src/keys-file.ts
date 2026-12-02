import { AtError } from './error.js';

/** The `.atKeys` fields a registrar file holds AES-CTR-encrypted under its own `selfEncryptionKey`. */
const FIELDS = ['aesPkamPublicKey', 'aesPkamPrivateKey', 'aesEncryptPublicKey', 'aesEncryptPrivateKey'] as const;

type Document = Record<string, unknown>;

function badKey(message: string): AtError {
  return new AtError(message, 'bad_key');
}

function isDocument(value: unknown): value is Document {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The bytes of base64 [text], or undefined when it is not base64. */
function decodeBase64(text: string): Uint8Array | undefined {
  try {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return undefined;
  }
}

/** The bytes of base64 [text]; throws the `bad_key` [message] when it is not base64. */
function fromBase64(text: string, message: () => AtError): Uint8Array {
  const bytes = decodeBase64(text);
  if (bytes === undefined) throw message();
  return bytes;
}

/** True when [bytes] are exactly one DER SEQUENCE: `0x30`, then a length that matches the byte count. */
function isDerSequence(bytes: Uint8Array): boolean {
  if (bytes.length < 2 || bytes[0] !== 0x30) return false;
  const first = bytes[1]!;
  if (first < 0x80) return bytes.length === 2 + first;
  const lengthBytes = first & 0x7f;
  if (lengthBytes === 0 || lengthBytes > 4 || bytes.length < 2 + lengthBytes) return false;
  let length = 0;
  for (let i = 0; i < lengthBytes; i += 1) length = length * 256 + bytes[2 + i]!;
  return bytes.length === 2 + lengthBytes + length;
}

/** True when [text] is base64 of exactly one DER SEQUENCE. */
function isDerBase64(text: string): boolean {
  const bytes = decodeBase64(text);
  return bytes !== undefined && isDerSequence(bytes);
}

/** The AES key bytes of base64 [selfEncryptionKey], or `bad_key` when absent or unusable. */
function selfKeyBytes(selfEncryptionKey: unknown, field: string): Uint8Array {
  if (selfEncryptionKey === undefined || selfEncryptionKey === null) {
    throw badKey(`AtKeys: ${field} is not a plain key and the file has no selfEncryptionKey to decrypt it`);
  }
  if (typeof selfEncryptionKey !== 'string') throw badKey('AtKeys: selfEncryptionKey is not a base64 string');
  const bytes = fromBase64(selfEncryptionKey, () => badKey('AtKeys: selfEncryptionKey is not valid base64'));
  if (bytes.length === 24) throw badKey('AtKeys: a 24-byte selfEncryptionKey is not supported');
  if (bytes.length !== 16 && bytes.length !== 32) throw badKey('AtKeys: selfEncryptionKey must be 16 or 32 bytes');
  return bytes;
}

/**
 * The text of base64 [ciphertext], decrypted under base64 [selfEncryptionKey]
 * (AES-CTR, all-zero IV, PKCS#7) with its padding removed. Exported for tests;
 * it does not check that the text is a key. Every failure is a `bad_key` whose
 * message names [field] and carries no key material.
 */
export async function decryptField(field: string, selfEncryptionKey: unknown, ciphertext: string): Promise<string> {
  const key = selfKeyBytes(selfEncryptionKey, field);
  const data = fromBase64(ciphertext, () => badKey(`AtKeys: ${field} is not valid base64`));
  const failure = () => badKey(`AtKeys: ${field} cannot be decrypted with the selfEncryptionKey`);
  if (data.length === 0 || data.length % 16 !== 0) throw failure();
  let padded: Uint8Array;
  try {
    const cryptoKey = await globalThis.crypto.subtle.importKey('raw', key as BufferSource, 'AES-CTR', false, ['decrypt']);
    padded = new Uint8Array(
      await globalThis.crypto.subtle.decrypt(
        { name: 'AES-CTR', counter: new Uint8Array(16), length: 128 },
        cryptoKey,
        data as BufferSource,
      ),
    );
  } catch {
    throw failure();
  }
  const pad = padded[padded.length - 1]!;
  if (pad < 1 || pad > 16) throw failure();
  for (let i = padded.length - pad; i < padded.length; i += 1) if (padded[i] !== pad) throw failure();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(padded.subarray(0, padded.length - pad));
  } catch {
    throw failure();
  }
}

/**
 * The `.atKeys` document the bridge can read for [keys]: a registrar file's
 * self-encrypted key fields decrypted in place, in the caller's form (text in,
 * text out; an object in, a new object out). Anything that needs no change (a
 * plain document, a non-document, text that is not JSON) is returned as given.
 * A document whose fields cannot be decrypted rejects `bad_key`.
 */
export async function readAtKeysDocument<T>(keys: T): Promise<T> {
  let document: unknown = keys;
  if (typeof keys === 'string') {
    try {
      document = JSON.parse(keys);
    } catch {
      return keys;
    }
  }
  if (!isDocument(document)) return keys;

  const present = FIELDS.filter((field) => document[field] !== undefined && document[field] !== null);
  const encrypted: string[] = [];
  for (const field of present) {
    const value = document[field];
    if (typeof value !== 'string') throw badKey(`AtKeys: ${field} must be a string`);
    if (!isDerBase64(value)) {
      fromBase64(value, () => badKey(`AtKeys: ${field} is not valid base64`));
      encrypted.push(field);
    }
  }
  if (encrypted.length === 0) return keys;

  const result: Document = { ...document };
  for (const field of encrypted) {
    const text = await decryptField(field, document.selfEncryptionKey, document[field] as string);
    if (!isDerBase64(text)) throw badKey(`AtKeys: ${field} cannot be decrypted with the selfEncryptionKey`);
    result[field] = text;
  }
  return (typeof keys === 'string' ? JSON.stringify(result) : result) as T;
}
