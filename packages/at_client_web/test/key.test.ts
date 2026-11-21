import { describe, expect, it } from 'vitest';
import { keyFromParts, toBridgeKey } from '../src/key.js';
import { AtError } from '../src/error.js';

describe('toBridgeKey', () => {
  it('defaults the namespace and drops absent fields', () => {
    expect(toBridgeKey({ key: 'note' }, 'wavi')).toEqual({ key: 'note', namespace: 'wavi' });
  });

  it('keeps an explicit namespace, sharedWith and sharedBy', () => {
    expect(
      toBridgeKey({ key: 'k', namespace: 'tally', sharedWith: '@bob', sharedBy: '@alice' }, 'wavi'),
    ).toEqual({ key: 'k', namespace: 'tally', sharedWith: '@bob', sharedBy: '@alice' });
  });

  it('does not carry undefined properties onto the bridge object', () => {
    const bridgeKey = toBridgeKey({ key: 'k', sharedWith: undefined }, 'wavi');
    expect(Object.keys(bridgeKey).sort()).toEqual(['key', 'namespace']);
  });
});

describe('keys to the bridge', () => {
  it('sends the flags and no default namespace for a key that had none', () => {
    expect(toBridgeKey({ key: 'plain', sharedBy: '@alice', public: true, noNamespace: true }, 'wavi')).toEqual({
      key: 'plain', sharedBy: '@alice', public: true, noNamespace: true,
    });
  });

  it('sends public and cached through', () => {
    expect(toBridgeKey({ key: 'k', public: true, cached: true }, 'wavi')).toEqual({
      key: 'k', namespace: 'wavi', public: true, cached: true,
    });
  });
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
