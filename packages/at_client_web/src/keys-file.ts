import { AtError } from './error.js';

/** The `.atKeys` fields the SDK's `.atKeys` file holds AES-CTR-encrypted under its own `selfEncryptionKey`. */
export const FIELDS = ['aesPkamPublicKey', 'aesPkamPrivateKey', 'aesEncryptPublicKey', 'aesEncryptPrivateKey'] as const;

type Document = Record<string, unknown>;

// An RSA-4096 private key, self-encrypted, is about 4250 base64 characters: this is nearly four times that.
const MAX_FIELD_CHARS = 16_384;
// A 32-byte key is 44 base64 characters; the slack is for line breaks, which `atob` ignores.
const MAX_SELF_KEY_CHARS = 64;
const SELF_KEY_SIZE = 'AtKeys: selfEncryptionKey must be 16 or 32 bytes';

function badKey(message: string): AtError {
  return new AtError(message, 'bad_key');
}

function isDocument(value: unknown): value is Document {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Refuses an over-long field before it is decoded. */
function checkLength(field: string, text: string): void {
  if (text.length > MAX_FIELD_CHARS) throw badKey(`AtKeys: ${field} is longer than ${MAX_FIELD_CHARS} characters`);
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
  if (selfEncryptionKey.length > MAX_SELF_KEY_CHARS) throw badKey(SELF_KEY_SIZE);
  const bytes = fromBase64(selfEncryptionKey, () => badKey('AtKeys: selfEncryptionKey is not valid base64'));
  if (bytes.length === 24) throw badKey('AtKeys: a 24-byte selfEncryptionKey is not supported; it must be 16 or 32 bytes');
  if (bytes.length !== 16 && bytes.length !== 32) throw badKey(SELF_KEY_SIZE);
  return bytes;
}

/**
 * The text of base64 [ciphertext], decrypted under base64 [selfEncryptionKey]
 * (AES-CTR, all-zero IV, PKCS#7) with its padding removed. Exported for tests;
 * it does not check that the text is a key. Every failure is a `bad_key` whose
 * message names the field or `selfEncryptionKey` and carries no key material.
 */
export async function decryptField(field: string, selfEncryptionKey: unknown, ciphertext: string): Promise<string> {
  const key = selfKeyBytes(selfEncryptionKey, field);
  checkLength(field, ciphertext);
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
 * The `.atKeys` document the bridge can read for [keys]: the `.atKeys` file the
 * SDK writes has its self-encrypted key fields decrypted, in the
 * caller's form (text in, text out; an object in, a new object out). A document
 * whose four RSA key fields present are DER base64, or that has none of them,
 * is returned as given, as are a non-document and text that is not
 * JSON. Any other document has its fields decrypted; one that cannot be
 * decrypted rejects `bad_key`.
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
  const source = document;

  // Each property is read once, so the value checked is the value used.
  const read = new Map<string, unknown>(FIELDS.map((field) => [field, source[field]]));
  const encrypted: Array<[string, string]> = [];
  for (const [field, value] of read) {
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string') throw badKey(`AtKeys: ${field} must be a string`);
    checkLength(field, value);
    if (!isDerBase64(value)) {
      fromBase64(value, () => badKey(`AtKeys: ${field} is not valid base64`));
      encrypted.push([field, value]);
    }
  }
  if (encrypted.length === 0) return keys;

  const selfEncryptionKey = source.selfEncryptionKey;
  read.set('selfEncryptionKey', selfEncryptionKey);
  const result: Document = Object.fromEntries(
    Object.keys(source).map((name) => [name, read.has(name) ? read.get(name) : source[name]]),
  );
  for (const [field, value] of encrypted) {
    const text = await decryptField(field, selfEncryptionKey, value);
    if (!isDerBase64(text)) throw badKey(`AtKeys: ${field} cannot be decrypted with the selfEncryptionKey`);
    result[field] = text;
  }
  return (typeof keys === 'string' ? JSON.stringify(result) : result) as T;
}
