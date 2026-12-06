import { describe, expect, it } from 'vitest';
import { keyFromParts, toKeyText } from '../src/key.js';
import { AtError } from '../src/error.js';

describe('toKeyText', () => {
  const self = '@alice';

  it('composes the recipient, key, session namespace and session atSign', () => {
    expect(toKeyText({ key: 'note', sharedWith: '@bob' }, 'wavi', self)).toBe('@bob:note.wavi@alice');
  });

  it('keeps an explicit namespace, lowercased, and an explicit owner', () => {
    expect(
      toKeyText({ key: 'k', namespace: 'Other', sharedWith: '@bob', sharedBy: '@carol' }, 'wavi', self),
    ).toBe('@bob:k.other@carol');
  });

  it('adds no namespace, and ignores a given one, when noNamespace is true', () => {
    expect(toKeyText({ key: 'k', sharedWith: '@bob', noNamespace: true }, 'wavi', self)).toBe('@bob:k@alice');
    expect(
      toKeyText({ key: 'k', namespace: 'other', sharedWith: '@bob', noNamespace: true }, 'wavi', self),
    ).toBe('@bob:k@alice');
  });

  it('leaves off a recipient that is not given, for the bridge to refuse', () => {
    expect(toKeyText({ key: 'k' }, 'wavi', self)).toBe('k.wavi@alice');
  });

  it('refuses a public key, naming the flag', () => {
    expect(refusal({ key: 'k', sharedWith: '@bob', public: true })).toMatchObject({
      code: 'invalid_argument',
      message: 'AtKey.public: cannot be sent in a notification',
    });
  });

  it('refuses a cached key, naming the flag', () => {
    expect(refusal({ key: 'k', sharedWith: '@bob', cached: true })).toMatchObject({
      code: 'invalid_argument',
      message: 'AtKey.cached: cannot be sent in a notification',
    });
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
