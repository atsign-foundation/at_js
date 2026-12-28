/**
 * The network guard policy: the default keeps a test on loopback.
 */
import { describe, expect, it } from 'vitest';
import { loopbackPolicy } from '../e2e/guard-policy.js';

describe('loopbackPolicy', () => {

  it('allows loopback hosts, refuses everything else and every socket', () => {
    expect(loopbackPolicy.allowRequest(new URL('http://127.0.0.1:4173/'))).toBe(true);
    expect(loopbackPolicy.allowRequest(new URL('http://localhost:4173/'))).toBe(true);
    expect(loopbackPolicy.allowRequest(new URL('http://insecure.test:4173/'))).toBe(true);
    expect(loopbackPolicy.allowRequest(new URL('https://example.com/'))).toBe(false);
    expect(loopbackPolicy.allowRequest(new URL('http://evil.localhost/'))).toBe(false);
    expect(loopbackPolicy.allowSocket(new URL('wss://vip.ve.atsign.zone:26301/ws'))).toBe(false);
    expect(loopbackPolicy.allowSocket(new URL('ws://127.0.0.1/'))).toBe(false);
  });
});
