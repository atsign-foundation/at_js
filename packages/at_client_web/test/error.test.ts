import { describe, expect, it } from 'vitest';
import {
  AtError,
  toAtError,
} from '../src/error.js';

describe('AtError', () => {
  it('an AtError is an Error carrying its code and the details it is given', () => {
    const failures = [{ op: 'put', recipient: '@bob', kind: 'AtTimeoutException' }];
    const error = new AtError('m', 'COLLECTION_PARTIAL_FAILURE', { id: 'i', owner: '@alice', kind: 'k', failures });
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: 'AtError', message: 'm', code: 'COLLECTION_PARTIAL_FAILURE' });
    expect(error).toMatchObject({ id: 'i', owner: '@alice', kind: 'k', failures });
  });

  it('an AtError without details leaves its detail fields undefined', () => {
    const error = new AtError('m', 'internal');
    for (const value of [error.id, error.owner, error.kind, error.failures]) expect(value).toBeUndefined();
  });
});

describe('toAtError', () => {
  it('toAtError returns an AtError unchanged', () => {
    const error = new AtError('m', 'closed');
    expect(toAtError(error)).toBe(error);
  });

  it('toAtError keeps the details of a known code and copies its failures', () => {
    const failures = [{ op: 'put', recipient: '@bob', kind: 'k' }];
    const reason = { code: 'COLLECTION_PARTIAL_FAILURE', message: 'm', id: 'i', owner: '@alice', kind: 'k', failures };
    const error = toAtError({ ...reason, extra: 1 });
    expect(error).toMatchObject(reason);
    expect(error.failures![0]).not.toBe(failures[0]);
    expect('extra' in error).toBe(false);
    const loose = toAtError({ code: 'COLLECTION_FAILED', message: 'm', id: 1, owner: null, kind: {}, failures: 'x' });
    for (const value of [loose.id, loose.owner, loose.kind, loose.failures]) expect(value).toBeUndefined();
  });

  it('toAtError maps a reason that cannot be turned into a string to internal', () => {
    const bare = Object.create(null) as Record<string, unknown>;
    const throwing = { toString: () => { throw new Error('no text'); } };
    for (const reason of [bare, throwing]) {
      const error = toAtError(reason);
      expect(error).toBeInstanceOf(AtError);
      expect(error).toMatchObject({ code: 'internal', message: 'the failure carries no readable message' });
    }
  });

  it('toAtError names a reason that is not a message object', () => {
    expect(toAtError({ code: 'closed', message: 42 })).toMatchObject({ code: 'closed', message: '[object Object]' });
    for (const reason of ['boom', 7, undefined, null]) {
      expect(toAtError(reason)).toMatchObject({ code: 'internal', message: String(reason) });
    }
  });
});
