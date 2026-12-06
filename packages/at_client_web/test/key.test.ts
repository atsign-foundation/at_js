import { describe, expect, it } from 'vitest';
import { keyFromParts, toKeyText } from '../src/key.js';
import { AtError } from '../src/error.js';

describe('toKeyText', () => {
  const self = '@alice';

  it('composes the recipient, key, session namespace and session atSign', () => {
    expect(toKeyText({ key: 'note', sharedWith: '@bob' }, 'wavi', self)).toBe('@bob:note.wavi@alice');
  });

  it('notify with a sharedBy other than the session atSign rejects invalid_argument and sends nothing', () => {
    expect(
      refusal({ key: 'k', namespace: 'Other', sharedWith: '@bob', sharedBy: '@carol' } as never),
    ).toMatchObject({
      code: 'invalid_argument',
      message: 'NotifyKey.sharedBy: must be the session atSign',
    });
  });

  it('notify accepts a sharedBy equal to the session atSign in any case', () => {
    expect(
      toKeyText({ key: 'k', sharedWith: '@bob', sharedBy: '@ALICE' } as never, 'wavi', self),
    ).toBe('@bob:k.wavi@alice');
  });

  it('adds no namespace, and ignores a given one, when noNamespace is true', () => {
    expect(toKeyText({ key: 'k', sharedWith: '@bob', noNamespace: true }, 'wavi', self)).toBe('@bob:k@alice');
    expect(
      toKeyText({ key: 'k', namespace: 'other', sharedWith: '@bob', noNamespace: true }, 'wavi', self),
    ).toBe('@bob:k@alice');
  });

  it('refuses a public key, naming the flag', () => {
    expect(refusal({ key: 'k', sharedWith: '@bob', public: true } as never)).toMatchObject({
      code: 'invalid_argument',
      message: 'NotifyKey.public: cannot be sent in a notification',
    });
  });

  it('refuses a cached key, naming the flag', () => {
    expect(refusal({ key: 'k', sharedWith: '@bob', cached: true } as never)).toMatchObject({
      code: 'invalid_argument',
      message: 'NotifyKey.cached: cannot be sent in a notification',
    });
  });

  it('notify refuses a truthy public or cached flag', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ key: 'k', sharedWith: '@bob', public: true }, 'NotifyKey.public'],
      [{ key: 'k', sharedWith: '@bob', public: 1 }, 'NotifyKey.public'],
      [{ key: 'k', sharedWith: '@bob', public: 'yes' }, 'NotifyKey.public'],
      [{ key: 'k', sharedWith: '@bob', cached: true }, 'NotifyKey.cached'],
      [{ key: 'k', sharedWith: '@bob', cached: 1 }, 'NotifyKey.cached'],
      [{ key: 'k', sharedWith: '@bob', cached: 'yes' }, 'NotifyKey.cached'],
    ];
    for (const [key, field] of cases) {
      expect(refusal(key as never)).toMatchObject({
        code: 'invalid_argument',
        message: `${field}: cannot be sent in a notification`,
      });
    }
  });

  it('notify names control characters in the key name refusal', () => {
    expect(refusal({ key: 'a\x01b', sharedWith: '@bob' })).toMatchObject({
      code: 'invalid_argument',
      message: "NotifyKey.key: must have no '@', ':', whitespace or control character and no leading or trailing '.'",
    });
  });

  it('notify refuses delimiters in key parts with invalid_argument naming the field', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ key: 'k', sharedWith: '@bob', sharedBy: 'x@alice' }, 'NotifyKey.sharedBy'],
      [{ key: 'k', sharedWith: '@bob', namespace: 'a.b' }, 'NotifyKey.namespace'],
      [{ key: 'a@b', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'a:b', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: '.k', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'k.', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'a b', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'a\x00b', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'a\x01b', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'a\x1fb', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'a\x7fb', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'k', sharedWith: 'bob' }, 'NotifyKey.sharedWith'],
      [{ key: 'k', sharedWith: '@a@b' }, 'NotifyKey.sharedWith'],
      [{ key: 'k', sharedWith: '@a:b' }, 'NotifyKey.sharedWith'],
    ];
    for (const [key, field] of cases) {
      const error = refusal(key as never);
      expect(error.code).toBe('invalid_argument');
      expect(error.message.startsWith(`${field}:`)).toBe(true);
    }
  });

  function refusal(key: Parameters<typeof toKeyText>[0]): AtError {
    try {
      toKeyText(key, 'wavi', self);
    } catch (error) {
      expect(error).toBeInstanceOf(AtError);
      return error as AtError;
    }
    throw new Error('expected a refusal');
  }
});

describe('keyFromParts', () => {
  const parts = (over: Record<string, unknown> = {}) => ({
    name: 'note', namespace: 'wavi', sharedWith: null, sharedBy: '@alice', isPublic: false, isCached: false, ...over,
  });

  it('names the key, its namespace and its owner', () => {
    expect(keyFromParts(parts(), '@alice')).toEqual({ key: 'note', namespace: 'wavi', sharedBy: '@alice' });
  });

  it('keeps dots in the name', () => {
    expect(keyFromParts(parts({ name: 'rpc.req.1', namespace: 'tally' }), '@alice')).toEqual({
      key: 'rpc.req.1', namespace: 'tally', sharedBy: '@alice',
    });
  });

  it('takes the owner from the sending atSign', () => {
    expect(keyFromParts(parts({ sharedBy: '@carol' }), '@bob')).toEqual({ key: 'note', namespace: 'wavi', sharedBy: '@bob' });
  });

  it('carries the recipient and the public and cached flags', () => {
    expect(keyFromParts(parts({ sharedWith: '@bob', isCached: true }), '@alice')).toEqual({
      key: 'note', namespace: 'wavi', sharedWith: '@bob', sharedBy: '@alice', cached: true,
    });
    expect(keyFromParts(parts({ isPublic: true, isCached: true }), '@alice')).toEqual({
      key: 'note', namespace: 'wavi', sharedBy: '@alice', public: true, cached: true,
    });
  });

  it('leaves the namespace out of a key that has none and says so', () => {
    expect(keyFromParts(parts({ name: 'shared_key', namespace: null, sharedWith: '@bob' }), '@alice')).toEqual({
      key: 'shared_key', sharedWith: '@bob', sharedBy: '@alice', noNamespace: true,
    });
  });

  it('rejects parts that are missing or of another shape with bad_key', () => {
    for (const bad of [undefined, null, 'note.wavi@alice', parts({ name: '' }), parts({ name: 1 }), parts({ namespace: 1 }), parts({ sharedWith: '' })]) {
      let error: unknown;
      try {
        keyFromParts(bad as never, '@alice');
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(AtError);
      expect((error as AtError).code).toBe('bad_key');
    }
  });
});
