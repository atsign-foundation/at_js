import { describe, expect, it } from 'vitest';
import {
  keyFromParts,
  toKeyText,
} from '../src/key.js';
import { AtError } from '../src/error.js';

describe('toKeyText', () => {
  const self = '@alice';

  it('composes the recipient, key, session namespace and session atSign', () => {
    expect(toKeyText({ key: 'note', sharedWith: '@bob' }, 'wavi', self)).toBe('@bob:note.wavi@alice');
    expect(toKeyText({ key: 'a.b', sharedWith: '@bob' }, 'wavi', self)).toBe('@bob:a.b.wavi@alice');
    expect(toKeyText({ key: 'k', sharedWith: '@bob.smith' }, 'wavi', self)).toBe('@bob.smith:k.wavi@alice');
    expect(toKeyText({ key: 'note', sharedWith: '@Bob.Smith' }, 'wavi', self)).toBe('@Bob.Smith:note.wavi@alice');
  });

  it('notify sends the key in the namespace it gives', () => {
    expect(toKeyText({ key: 'note', namespace: 'other', sharedWith: '@bob' }, 'wavi', self)).toBe('@bob:note.other@alice');
    expect(toKeyText({ key: 'note', namespace: 'a1_b', sharedWith: '@bob' }, 'wavi', self)).toBe('@bob:note.a1_b@alice');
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
    expect(
      toKeyText({ key: 'k', namespace: 'a.b', sharedWith: '@bob', noNamespace: true }, 'wavi', self),
    ).toBe('@bob:k@alice');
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
      [{ key: 'k', sharedWith: '@bob', namespace: 'a-b' }, 'NotifyKey.namespace'],
      [{ key: 'a@b', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'a:b', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: '.k', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'k.', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'a b', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'a\tb', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'a\nb', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'a\x00b', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'a\x01b', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'a\x1fb', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'a\x7fb', sharedWith: '@bob' }, 'NotifyKey.key'],
      [{ key: 'k', sharedWith: 'bob' }, 'NotifyKey.sharedWith'],
      [{ key: 'k', sharedWith: '@a@b' }, 'NotifyKey.sharedWith'],
      [{ key: 'k', sharedWith: '@a:b' }, 'NotifyKey.sharedWith'],
      [{ key: 'k', sharedWith: '@b ob' }, 'NotifyKey.sharedWith'],
      [{ key: 'k', sharedWith: '@' }, 'NotifyKey.sharedWith'],
      [{ key: 'k', sharedWith: '@bob', sharedBy: '' }, 'NotifyKey.sharedBy'],
      [{ key: 'k', sharedWith: '@bob', sharedBy: null }, 'NotifyKey.sharedBy'],
      [{ key: 'k', sharedWith: '@bob', sharedBy: ['@alice'] }, 'NotifyKey.sharedBy'],
    ];
    for (const [key, field] of cases) {
      const error = refusal(key as never);
      expect(error.code).toBe('invalid_argument');
      expect(error.message.startsWith(`${field}:`)).toBe(true);
      if (field === 'NotifyKey.namespace') {
        expect(error.message).toBe("NotifyKey.namespace: must be one word of letters, digits or '_'");
      }
    }
    expect(refusal({ key: 'k', sharedWith: 'bob' } as never).message).toBe(
      "NotifyKey.sharedWith: must be one @atSign with no ':' or whitespace",
    );
    expect(refusal({ key: 'k', sharedWith: '@bob', sharedBy: 5 } as never).message).toBe(
      'NotifyKey.sharedBy: must be a non-empty string',
    );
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

  it('keeps dots in the name', () => {
    expect(keyFromParts(parts({ name: 'rpc.req.1', namespace: 'tally' }), '@alice')).toEqual({
      key: 'rpc.req.1', namespace: 'tally', sharedBy: '@alice',
    });
  });

  it('carries the recipient and the public and cached flags', () => {
    expect(keyFromParts(parts({ sharedWith: '@bob', isCached: true }), '@alice')).toEqual({
      key: 'note', namespace: 'wavi', sharedWith: '@bob', sharedBy: '@alice', cached: true,
    });
    expect(keyFromParts(parts({ isPublic: true, isCached: true }), '@alice')).toEqual({
      key: 'note', namespace: 'wavi', sharedBy: '@alice', public: true, cached: true,
    });
    expect(keyFromParts(parts({ isPublic: 1, isCached: 'yes' }), '@alice')).toEqual({
      key: 'note', namespace: 'wavi', sharedBy: '@alice',
    });
  });

  it('leaves the namespace out of a key that has none and says so', () => {
    expect(keyFromParts(parts({ name: 'shared_key', namespace: null, sharedWith: '@bob' }), '@alice')).toEqual({
      key: 'shared_key', sharedWith: '@bob', sharedBy: '@alice', noNamespace: true,
    });
  });

  it('rejects parts that are missing or of another shape with bad_key', () => {
    for (const bad of [undefined, null, 'note.wavi@alice', { name: 'note', sharedWith: null }, parts({ name: '' }), parts({ name: 1 }), parts({ name: ['x'] }), parts({ namespace: 1 }), parts({ sharedWith: '' }), parts({ name: undefined }), parts({ namespace: '' }), parts({ sharedWith: 1 })]) {
      let error: unknown;
      try {
        keyFromParts(bad as never, '@alice');
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(AtError);
      expect((error as AtError).code).toBe('bad_key');
      expect((error as AtError).message).toBe('notification keyParts: missing or malformed');
    }
  });
});
