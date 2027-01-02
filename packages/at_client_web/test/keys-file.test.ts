import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { AtError } from '../src/error.js';
import { decryptField, FIELDS, readAtKeysDocument } from '../src/keys-file.js';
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

describe('decryptField', () => {
  it('decrypts a one-block openssl vector', async () => {
    expect(await decryptField('aesPkamPublicKey', OPENSSL_KEY, SHORT_CIPHERTEXT)).toBe(
      SHORT_PLAINTEXT,
    );
  });

  it('decrypts a three-block vector, where the counter crosses blocks', async () => {
    expect(await decryptField('aesPkamPrivateKey', OPENSSL_KEY, ALIGNED_CIPHERTEXT)).toBe(
      ALIGNED_PLAINTEXT,
    );
  });
});

it('decryptField rejects ciphertext that is not base64 naming the field', async () => {
  const error = await badKey(decryptField('aesPkamPrivateKey', OPENSSL_KEY, 'not base64 !!'));
  expect(error.message).toBe('AtKeys: aesPkamPrivateKey is not valid base64');
});

it('decryptField rejects bad_key naming the field when WebCrypto fails', async () => {
  const decrypt = vi.spyOn(globalThis.crypto.subtle, 'decrypt').mockRejectedValueOnce(
    new Error('boom'),
  );
  try {
    const error = await badKey(decryptField('aesPkamPrivateKey', OPENSSL_KEY, SHORT_CIPHERTEXT));
    expect(error.message).toBe(
      'AtKeys: aesPkamPrivateKey cannot be decrypted with the selfEncryptionKey',
    );
  } finally {
    decrypt.mockRestore();
  }
});

describe('readAtKeysDocument', () => {
  const key32 = randomBytes(32);

  it('a plain .atKeys document is passed through unchanged', async () => {
    const plain = plainDocument(key32);
    const text = JSON.stringify(plain);
    expect(await readAtKeysDocument(plain)).toBe(plain);
    expect(await readAtKeysDocument(text)).toBe(text);
  });

  describe('decrypts fields under a 16-byte or 32-byte key', () => {
    it.each([16, 32])('%i-byte key', async (length) => {
      const key = randomBytes(length);
      const plain = plainDocument(key);
      const encrypted = encryptedDocument(plain, key);
      const decrypted = (await readAtKeysDocument(encrypted)) as Record<string, unknown>;
      expect(decrypted).toEqual(plain);
      expect(decrypted.apkamSymmetricKey).toBe(plain.apkamSymmetricKey);
      const text = await readAtKeysDocument(JSON.stringify(encrypted));
      expect(typeof text).toBe('string');
      expect(JSON.parse(text)).toEqual(plain);
    });
  });

  it(
    'a field of one short-form DER sequence is plain and an indefinite-length one is not',
    async () => {
      const doc = {
        ...plainDocument(key32),
        aesPkamPublicKey: Buffer.from([0x30, 0x03, 0x02, 0x01, 0x00]).toString('base64'),
      };
      expect(await readAtKeysDocument(doc)).toBe(doc);
      const indefinite = Buffer.from([0x30, 0x80, 0x02, 0x01, 0x00, 0x00, 0x00]).toString('base64');
      await badKey(readAtKeysDocument({ ...doc, aesPkamPublicKey: indefinite }));
    },
  );

  it('does not mutate the caller object', async () => {
    const encrypted = encryptedDocument(plainDocument(key32), key32);
    const before = JSON.stringify(encrypted);
    const out = await readAtKeysDocument(encrypted);
    expect(out).not.toBe(encrypted);
    expect(JSON.stringify(encrypted)).toBe(before);
  });

  it('decrypts a file written by the real Dart writer', async () => {
    const dir = new URL('./fixtures/', import.meta.url);
    const written = readFileSync(new URL('legacy.atKeys.json', dir), 'utf8');
    const plain = JSON.parse(readFileSync(new URL('legacy.plain.json', dir), 'utf8'));
    expect(JSON.parse(written).aesPkamPrivateKey).not.toBe(plain.aesPkamPrivateKey);
    expect(JSON.parse(await readAtKeysDocument(written))).toEqual(plain);
    expect(await readAtKeysDocument(JSON.parse(written))).toEqual(plain);
  });

  it('normalises a mixed document', async () => {
    const plain = plainDocument(key32);
    const encrypted = encryptedDocument(plain, key32);
    const mixed = {
      ...plain,
      aesEncryptPublicKey: encrypted.aesEncryptPublicKey,
      aesEncryptPrivateKey: encrypted.aesEncryptPrivateKey,
    };
    expect(await readAtKeysDocument(mixed)).toEqual(plain);
  });

  it('normalises a versioned document carrying encrypted flat fields', async () => {
    const plain = { ...plainDocument(key32), version: 1 };
    const encrypted = encryptedDocument(plain, key32);
    expect(await readAtKeysDocument(encrypted)).toEqual(plain);
  });

  it('treats a null field as absent', async () => {
    const plain = plainDocument(key32);
    const encrypted = { ...encryptedDocument(plain, key32), aesPkamPublicKey: null };
    expect(await readAtKeysDocument(encrypted)).toEqual({ ...plain, aesPkamPublicKey: null });
  });

  it(
    'decrypts the encrypted fields of a partial document and leaves absent ones absent',
    async () => {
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
    },
  );

  describe('bad_key', () => {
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

    it(
      'an encrypted field that cannot be decrypted rejects bad_key naming the field and no key text',
      async () => {
        await expectBadKey(
          withField('aesPkamPrivateKey', 'not base64 !!'),
          'aesPkamPrivateKey',
          ['not base64'],
        );
        await expectBadKey(
          withField('aesPkamPrivateKey', 'AAAAAAAAAAAAAAAAAAAAAA=='),
          'aesPkamPrivateKey',
        );
      },
    );

    it('a non-null non-string field', async () => {
      await expectBadKey(
        withField('aesEncryptPublicKey', 42),
        'AtKeys: aesEncryptPublicKey must be a string',
      );
      await expectBadKey(
        { ...plain, aesEncryptPublicKey: { a: 1 } },
        'AtKeys: aesEncryptPublicKey must be a string',
      );
    });

    it('encrypted fields without a selfEncryptionKey', async () => {
      const { selfEncryptionKey: _omitted, ...rest } = good;
      await expectBadKey(
        rest,
        'aesPkamPublicKey is not a plain key and the file has no selfEncryptionKey',
      );
      await expectBadKey(
        { ...rest, selfEncryptionKey: null },
        'aesPkamPublicKey is not a plain key and the file has no selfEncryptionKey',
      );
    });

    it('a selfEncryptionKey that is not base64', async () => {
      await expectBadKey(
        withField('selfEncryptionKey', 'not base64 !!'),
        'AtKeys: selfEncryptionKey is not valid base64',
        ['not base64'],
      );
      await expectBadKey(
        withField('selfEncryptionKey', 7),
        'AtKeys: selfEncryptionKey is not a base64 string',
      );
    });

    it('a field that is not base64 names the field, not selfEncryptionKey', async () => {
      const { selfEncryptionKey: _omitted, ...noKey } = good;
      expect((await badKey(readAtKeysDocument({ ...noKey, aesPkamPrivateKey: '!!' }))).message).toBe(
        'AtKeys: aesPkamPrivateKey is not valid base64',
      );
      const error = await badKey(
        readAtKeysDocument({ ...good, selfEncryptionKey: 'bad !!', aesPkamPrivateKey: '!!' }),
      );
      expect(error.message).toBe('AtKeys: aesPkamPrivateKey is not valid base64');
    });

    it('a 20-byte selfEncryptionKey', async () => {
      const key = Buffer.alloc(20, 3);
      const error = await badKey(
        readAtKeysDocument(withField('selfEncryptionKey', key.toString('base64'))),
      );
      expect(error.message).toBe('AtKeys: selfEncryptionKey must be 16 or 32 bytes');
      expect(error.message).not.toContain(key.toString('base64'));
      const direct = await badKey(
        decryptField('aesPkamPrivateKey', key.toString('base64'), SHORT_CIPHERTEXT),
      );
      expect(direct.message).toBe('AtKeys: selfEncryptionKey must be 16 or 32 bytes');
    });

    it('a 24-byte selfEncryptionKey rejects bad_key as not supported', async () => {
      const key = Buffer.alloc(24, 3);
      const error = await badKey(
        readAtKeysDocument(withField('selfEncryptionKey', key.toString('base64'))),
      );
      expect(error.message).toContain('selfEncryptionKey');
      expect(error.message).not.toContain(key.toString('base64'));
      expect(error.message).toBe('AtKeys: a 24-byte selfEncryptionKey is not supported; it must be 16 or 32 bytes');
    });

    it('ciphertext that is not a multiple of 16', async () => {
      for (const bad of [Buffer.alloc(20, 1).toString('base64'), '']) {
        const decrypt = vi.spyOn(globalThis.crypto.subtle, 'decrypt')
          .mockResolvedValueOnce(new Uint8Array(16).fill(1) as never);
        try {
          const error = await badKey(
            decryptField('aesPkamPrivateKey', plain.selfEncryptionKey, bad),
          );
          expect(error.message).toContain('cannot be decrypted');
          expect(decrypt).not.toHaveBeenCalled();
        } finally {
          decrypt.mockRestore();
        }
      }
      await expectBadKey(
        withField('aesPkamPrivateKey', Buffer.alloc(20, 1).toString('base64')),
        'aesPkamPrivateKey',
      );
      await expectBadKey(withField('aesPkamPrivateKey', ''), 'aesPkamPrivateKey');
      // The first field read, so no other field is decrypted before it.
      const read = vi.spyOn(globalThis.crypto.subtle, 'decrypt');
      try {
        for (const bad of [Buffer.alloc(20, 1).toString('base64'), '']) {
          await expectBadKey(withField('aesPkamPublicKey', bad), 'aesPkamPublicKey');
        }
        expect(read).not.toHaveBeenCalled();
      } finally {
        read.mockRestore();
      }
    });

    const block = (last: number, fill = 0x41) => {
      const bytes = Buffer.alloc(16, fill);
      bytes[15] = last;
      return encryptRaw(key32, bytes);
    };

    it('padding byte 0 or 17', async () => {
      const bad17 = encryptRaw(
        key32,
        Buffer.concat([Buffer.alloc(15, 0x41), Buffer.alloc(17, 0x11)]),
      );
      for (const cipher of [block(0), block(17), bad17]) {
        const error = await badKey(
          decryptField('aesPkamPrivateKey', plain.selfEncryptionKey, cipher),
        );
        expect(error.message).toContain('cannot be decrypted');
      }
      await expectBadKey(withField('aesPkamPrivateKey', block(0)), 'aesPkamPrivateKey');
      await expectBadKey(withField('aesPkamPrivateKey', block(17)), 'aesPkamPrivateKey');
    });

    it('inconsistent padding bytes', async () => {
      const cipher = block(4);
      const error = await badKey(decryptField('aesPkamPrivateKey', plain.selfEncryptionKey, cipher));
      expect(error.message).toContain('cannot be decrypted');
      await expectBadKey(withField('aesPkamPrivateKey', cipher), 'aesPkamPrivateKey');
    });

    it('well-padded text that is not DER', async () => {
      const cases = [
        Buffer.from([0x31, 0x00]),
        Buffer.from([0x30, 0x00, 0x00]),
        Buffer.from([0x30, 0x05]),
        Buffer.from([0x30, 0x81, 0x01, 0x00, 0x00]),
        Buffer.from([0x30, 0x81, 0x02, 0x00]),
        Buffer.from([0x30, 0x80]),
        Buffer.from([0x30, 0x85, 0x00, 0x00, 0x00, 0x00, 0x00]),
        Buffer.concat([Buffer.from([0x30, 0x80]), Buffer.alloc(128)]),
      ];
      for (const bad of cases) {
        const text = bad.toString('base64');
        const cipher = selfEncrypt(key32, text);
        expect(await decryptField('aesPkamPrivateKey', plain.selfEncryptionKey, cipher)).toBe(text);
        const error = await badKey(readAtKeysDocument(withField('aesPkamPrivateKey', cipher)));
        expect(error.message).toContain('aesPkamPrivateKey cannot be decrypted');
      }
      await expectBadKey(
        withField('aesPkamPrivateKey', selfEncrypt(key32, 'aGVsbG8=')),
        'aesPkamPrivateKey',
        ['aGVsbG8='],
      );
    });

    it('well-padded plaintext that is not UTF-8', async () => {
      const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.alloc(14, 14)]);
      const cipher = encryptRaw(key32, bytes);
      const error = await badKey(decryptField('aesPkamPrivateKey', plain.selfEncryptionKey, cipher));
      expect(error.message).toContain('cannot be decrypted');
      await expectBadKey(
        withField('aesPkamPrivateKey', cipher),
        'aesPkamPrivateKey cannot be decrypted',
      );
    });
  });

  it('a key field or selfEncryptionKey over the length cap rejects bad_key before decoding it', async () => {
    const good = encryptedDocument(plainDocument(key32), key32);
    const long = 'A'.repeat(16_385);
    const longSelfKey = 'A'.repeat(68);
    const decode = vi.spyOn(globalThis, 'atob');
    try {
      for (const field of FIELDS) {
        const tooLong = `AtKeys: ${field} is longer than 16384 characters`;
        expect((await badKey(readAtKeysDocument({ ...good, [field]: long }))).message).toBe(tooLong);
        expect((await badKey(decryptField(field, good.selfEncryptionKey, long))).message).toBe(tooLong);
      }
      const selfKey = await badKey(readAtKeysDocument({ ...good, selfEncryptionKey: longSelfKey }));
      expect(selfKey.message).toBe('AtKeys: selfEncryptionKey must be 16 or 32 bytes');
      expect(decode).not.toHaveBeenCalledWith(long);
      expect(decode).not.toHaveBeenCalledWith(longSelfKey);
    } finally {
      decode.mockRestore();
    }
    const atCap = await badKey(readAtKeysDocument({ ...good, aesPkamPublicKey: 'A'.repeat(16_384) }));
    expect(atCap.message).toBe('AtKeys: aesPkamPublicKey cannot be decrypted with the selfEncryptionKey');
  });

  it('reads each key field and selfEncryptionKey once', async () => {
    const plain = plainDocument(key32);
    const source = { ...encryptedDocument(plain, key32), aesPkamPublicKey: plain.aesPkamPublicKey! };
    const reads: Record<string, number> = {};
    const keys = {};
    for (const [name, value] of Object.entries(source)) {
      Object.defineProperty(keys, name, {
        enumerable: true,
        get: () => ((reads[name] = (reads[name] ?? 0) + 1) === 1 ? value : 'changed'),
      });
    }
    const out = (await readAtKeysDocument(keys)) as Record<string, unknown>;
    expect(out).toEqual(plain);
    expect(Object.keys(out)).toEqual(Object.keys(source));
    expect(reads).toEqual(Object.fromEntries(Object.keys(source).map((name) => [name, 1])));
  });

  describe('pass-through', () => {
    it.each([42, null, true, [], ['a']])(
      'a keys value that is not an object or a string is returned unchanged',
      async (value) => {
        expect(await readAtKeysDocument(value)).toBe(value);
      },
    );

    it('a string that is not JSON, or JSON of a non-object', async () => {
      for (const text of ['not json', '42', '[]', 'null', '']) {
        expect(await readAtKeysDocument(text)).toBe(text);
      }
    });

    it('an object without the encrypted fields', async () => {
      const doc = { '@alice': { k: 'v' } };
      expect(await readAtKeysDocument(doc)).toBe(doc);
      const text = JSON.stringify({ selfEncryptionKey: 'x' });
      expect(await readAtKeysDocument(text)).toBe(text);
    });

    const plainKeys = [Buffer.alloc(24, 5).toString('base64'), 'junk !!', 12, null];
    describe('a plain document with an unused or junk selfEncryptionKey passes unchanged', () => {
      it.each(plainKeys)('selfEncryptionKey %j', async (selfEncryptionKey) => {
        const doc = { ...plainDocument(key32), selfEncryptionKey };
        expect(await readAtKeysDocument(doc)).toBe(doc);
        const text = JSON.stringify(doc);
        expect(await readAtKeysDocument(text)).toBe(text);
      });
    });
  });
});
