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
