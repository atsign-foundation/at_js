import { describe, expect, it } from 'vitest';
import {
  AtError,
} from '../src/error.js';

describe('AtError', () => {
  it('an AtError is an Error carrying its code and the details it is given', () => {
    const failures = [{ op: 'put', recipient: '@bob', kind: 'TimeoutException' }];
    const error = new AtError('m', 'COLLECTION_PARTIAL_FAILURE', { id: 'i', owner: '@alice', kind: 'CollectionOpException', failures });
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: 'AtError', message: 'm', code: 'COLLECTION_PARTIAL_FAILURE' });
    expect(error).toMatchObject({ id: 'i', owner: '@alice', kind: 'CollectionOpException', failures });
  });

  it('an AtError without details leaves its detail fields undefined', () => {
    const error = new AtError('m', 'internal');
    for (const value of [error.id, error.owner, error.kind, error.failures]) expect(value).toBeUndefined();
  });
});
