import { expect } from 'vitest';
import { AtError } from '../src/index.js';

/** Awaits [promise] and returns the `AtError` it rejects with. */
export async function rejection(promise: Promise<unknown>): Promise<AtError> {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AtError);
    return e as AtError;
  }
  throw new Error('expected a rejection');
}
