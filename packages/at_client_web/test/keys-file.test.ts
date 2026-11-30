import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AtError } from '../src/error.js';
import { decryptField, readAtKeysDocument } from '../src/keys-file.js';
import { encryptRaw, encryptedDocument, plainDocument, selfEncrypt } from './legacy-keys-helpers.js';

// openssl vectors from at_auth legacy_field_self_encryption_test.dart (bytes 0..31 as the key).
const OPENSSL_KEY = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=';
const SHORT_PLAINTEXT = 'YXQtcmVzdCE=';
const SHORT_CIPHERTEXT = 'q8hRwkkkyarNsN9X2SpzhA==';
const ALIGNED_PLAINTEXT = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A';
const ALIGNED_CIPHERTEXT = 'v9lJ9GMj3p7rlPEbtUUex8kqRuwL6Nqj57fUcgmTDnwerKXOpTyTrRi4uSUIPIGJ';

async function badKey(promise: Promise<unknown>): Promise<AtError> {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AtError);
    expect((e as AtError).code).toBe('bad_key');
    return e as AtError;
  }
  throw new Error('expected a rejection');
}

describe('decryptField (T1)', () => {
  it('decrypts a one-block openssl vector', async () => {
    expect(await decryptField('aesPkamPublicKey', OPENSSL_KEY, SHORT_CIPHERTEXT)).toBe(SHORT_PLAINTEXT);
  });

  it('decrypts a three-block vector, where the counter crosses blocks', async () => {
    expect(await decryptField('aesPkamPrivateKey', OPENSSL_KEY, ALIGNED_CIPHERTEXT)).toBe(ALIGNED_PLAINTEXT);
  });
});

describe('readAtKeysDocument', () => {
  const key32 = randomBytes(32);

  it('a plain .atKeys document is passed through unchanged', async () => {
    const plain = plainDocument(key32);
    const text = JSON.stringify(plain);
    expect(await readAtKeysDocument(plain)).toBe(plain);
    expect(await readAtKeysDocument(text)).toBe(text);
  });

  it.each([16, 32])('T3: decrypts fields under a %i-byte key', async (length) => {
    const key = randomBytes(length);
    const plain = plainDocument(key);
    const encrypted = encryptedDocument(plain, key);
    expect(await readAtKeysDocument(encrypted)).toEqual(plain);
    const text = await readAtKeysDocument(JSON.stringify(encrypted));
    expect(typeof text).toBe('string');
    expect(JSON.parse(text)).toEqual(plain);
  });

  it('does not mutate the caller object', async () => {
    const encrypted = encryptedDocument(plainDocument(key32), key32);
    const before = JSON.stringify(encrypted);
    const out = await readAtKeysDocument(encrypted);
    expect(out).not.toBe(encrypted);
    expect(JSON.stringify(encrypted)).toBe(before);
  });

  it('T3b: decrypts a file written by the real Dart writer', async () => {
    const dir = new URL('./fixtures/', import.meta.url);
    const written = readFileSync(new URL('legacy.atKeys.json', dir), 'utf8');
    const plain = JSON.parse(readFileSync(new URL('legacy.plain.json', dir), 'utf8'));
    expect(JSON.parse(written).aesPkamPrivateKey).not.toBe(plain.aesPkamPrivateKey);
    expect(JSON.parse(await readAtKeysDocument(written))).toEqual(plain);
    expect(await readAtKeysDocument(JSON.parse(written))).toEqual(plain);
  });

  it('T4: normalises a mixed document', async () => {
    const plain = plainDocument(key32);
    const encrypted = encryptedDocument(plain, key32);
    const mixed = {
      ...plain,
      aesEncryptPublicKey: encrypted.aesEncryptPublicKey,
      aesEncryptPrivateKey: encrypted.aesEncryptPrivateKey,
    };
    expect(await readAtKeysDocument(mixed)).toEqual(plain);
  });

  it('T4: normalises a versioned document carrying encrypted flat fields', async () => {
    const plain = { ...plainDocument(key32), version: 2 };
    const encrypted = encryptedDocument(plain, key32);
    expect(await readAtKeysDocument(encrypted)).toEqual(plain);
  });

  it('T4: treats a null field as absent', async () => {
    const plain = plainDocument(key32);
    const encrypted = { ...encryptedDocument(plain, key32), aesPkamPublicKey: null };
    expect(await readAtKeysDocument(encrypted)).toEqual({ ...plain, aesPkamPublicKey: null });
  });

  it('decrypts the encrypted fields of a partial document and leaves absent ones absent', async () => {
    const plain = plainDocument(key32);
    const encrypted = encryptedDocument(plain, key32);
    const partial = {
      selfEncryptionKey: plain.selfEncryptionKey,
      aesPkamPrivateKey: encrypted.aesPkamPrivateKey,
      aesEncryptPublicKey: encrypted.aesEncryptPublicKey,
    };
    const out = (await readAtKeysDocument(partial)) as Record<string, unknown>;
    expect(out).toEqual({
      selfEncryptionKey: plain.selfEncryptionKey,
      aesPkamPrivateKey: plain.aesPkamPrivateKey,
      aesEncryptPublicKey: plain.aesEncryptPublicKey,
    });
    expect('aesPkamPublicKey' in out).toBe(false);
    expect('aesEncryptPrivateKey' in out).toBe(false);
  });

  describe('T5: bad_key', () => {
    const plain = plainDocument(key32);
    const good = encryptedDocument(plain, key32);
    const withField = (field: string, value: unknown) => ({ ...good, [field]: value });

    async function expectBadKey(document: unknown, mention: string, secrets: string[] = []) {
      const error = await badKey(readAtKeysDocument(document));
      expect(error.message).toContain(mention);
      for (const field of Object.keys(plain)) expect(error.message).not.toContain(plain[field]!);
      for (const secret of secrets) expect(error.message).not.toContain(secret);
      expect(error.message).not.toContain(good.aesPkamPrivateKey!);
      expect(error.message).not.toContain(good.selfEncryptionKey!);
    }

    it('an encrypted field that cannot be decrypted rejects bad_key naming the field and no key text', async () => {
      await expectBadKey(withField('aesPkamPrivateKey', 'not base64 !!'), 'aesPkamPrivateKey', ['not base64']);
      await expectBadKey(withField('aesPkamPrivateKey', 'AAAAAAAAAAAAAAAAAAAAAA=='), 'aesPkamPrivateKey');
    });

    it('a non-null non-string field', async () => {
      await expectBadKey(withField('aesEncryptPublicKey', 42), 'aesEncryptPublicKey');
      await expectBadKey({ ...plain, aesEncryptPublicKey: { a: 1 } }, 'aesEncryptPublicKey');
    });

    it('encrypted fields without a selfEncryptionKey', async () => {
      const { selfEncryptionKey: _omitted, ...rest } = good;
      await expectBadKey(rest, 'aesPkamPublicKey is not a plain key and the file has no selfEncryptionKey');
    });

    it('a selfEncryptionKey that is not base64', async () => {
      await expectBadKey(withField('selfEncryptionKey', 'not base64 !!'), 'selfEncryptionKey', ['not base64']);
      await expectBadKey(withField('selfEncryptionKey', 7), 'selfEncryptionKey');
    });

    it('a 20-byte selfEncryptionKey', async () => {
      const key = Buffer.alloc(20, 3);
      const error = await badKey(readAtKeysDocument(withField('selfEncryptionKey', key.toString('base64'))));
      expect(error.message).toContain('selfEncryptionKey');
      expect(error.message).not.toContain(key.toString('base64'));
    });

    it('a 24-byte selfEncryptionKey rejects bad_key as not supported', async () => {
      const key = Buffer.alloc(24, 3);
      const error = await badKey(readAtKeysDocument(withField('selfEncryptionKey', key.toString('base64'))));
      expect(error.message).toContain('selfEncryptionKey');
      expect(error.message).not.toContain(key.toString('base64'));
      expect(error.message).toContain('24-byte');
    });

    it('ciphertext that is not a multiple of 16', async () => {
      await expectBadKey(withField('aesPkamPrivateKey', Buffer.alloc(20, 1).toString('base64')), 'aesPkamPrivateKey');
      await expectBadKey(withField('aesPkamPrivateKey', ''), 'aesPkamPrivateKey');
    });

    const block = (last: number, fill = 0x41) => {
      const bytes = Buffer.alloc(16, fill);
      bytes[15] = last;
      return encryptRaw(key32, bytes);
    };

    it('padding byte 0 or 17', async () => {
      await expectBadKey(withField('aesPkamPrivateKey', block(0)), 'aesPkamPrivateKey');
      await expectBadKey(withField('aesPkamPrivateKey', block(17)), 'aesPkamPrivateKey');
    });

    it('inconsistent padding bytes', async () => {
      await expectBadKey(withField('aesPkamPrivateKey', block(4)), 'aesPkamPrivateKey');
    });

    it('well-padded text that is not DER', async () => {
      await expectBadKey(withField('aesPkamPrivateKey', selfEncrypt(key32, 'aGVsbG8=')), 'aesPkamPrivateKey', [
        'aGVsbG8=',
      ]);
    });

    it('well-padded plaintext that is not UTF-8', async () => {
      const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.alloc(14, 14)]);
      await expectBadKey(withField('aesPkamPrivateKey', encryptRaw(key32, bytes)), 'aesPkamPrivateKey cannot be decrypted');
    });
  });

  describe('T6: pass-through', () => {
    it.each([42, null, true, [], ['a']])('non-object %j', async (value) => {
      expect(await readAtKeysDocument(value)).toBe(value);
    });

    it('a string that is not JSON, or JSON of a non-object', async () => {
      for (const text of ['not json', '42', '[]', 'null', '']) expect(await readAtKeysDocument(text)).toBe(text);
    });

    it('an object without the encrypted fields', async () => {
      const doc = { '@alice': { k: 'v' } };
      expect(await readAtKeysDocument(doc)).toBe(doc);
      const text = JSON.stringify({ selfEncryptionKey: 'x' });
      expect(await readAtKeysDocument(text)).toBe(text);
    });

    it.each([Buffer.alloc(24, 5).toString('base64'), 'junk !!', 12, null])(
      'plain fields with selfEncryptionKey %j',
      async (selfEncryptionKey) => {
        const doc = { ...plainDocument(key32), selfEncryptionKey };
        expect(await readAtKeysDocument(doc)).toBe(doc);
        const text = JSON.stringify(doc);
        expect(await readAtKeysDocument(text)).toBe(text);
      },
    );
  });
});
