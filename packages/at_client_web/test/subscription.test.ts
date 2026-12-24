import { describe, expect, it, vi } from 'vitest';
import { AtError } from '../src/error.js';
import { EventQueue, MAX_BUFFERED_EVENTS } from '../src/subscription.js';

describe('EventQueue', () => {
  it('buffers events and maps them to AtEvents', async () => {
    const queue = new EventQueue<number>(() => {});
    queue.push(1);
    queue.push(2);
    expect(await queue.next()).toEqual({ value: 1, done: false });
    expect(await queue.next()).toEqual({ value: 2, done: false });
  });

  it('hands a push to a waiting next()', async () => {
    const queue = new EventQueue<string>(() => {});
    const pending = queue.next();
    queue.push('a');
    expect(await pending).toEqual({ value: 'a', done: false });
  });

  it('buffers up to the cap', async () => {
    expect(MAX_BUFFERED_EVENTS).toBe(4096);
    const onDone = vi.fn();
    const queue = new EventQueue<number>(onDone);
    for (let i = 0; i < MAX_BUFFERED_EVENTS; i++) queue.push(i);
    expect(onDone).not.toHaveBeenCalled();
    for (let i = 0; i < MAX_BUFFERED_EVENTS; i++) expect((await queue.next()).value).toBe(i);
  });

  it('a subscription that buffers past the cap unsubscribes and rejects with overflow', async () => {
    const onDone = vi.fn();
    const queue = new EventQueue<number>(onDone);
    for (let i = 0; i <= MAX_BUFFERED_EVENTS; i++) queue.push(i);
    expect(onDone).toHaveBeenCalledTimes(1);
    queue.push(1);
    const error = await queue.next().then(() => undefined, (e: unknown) => e);
    expect(error).toBeInstanceOf(AtError);
    expect((error as AtError).code).toBe('overflow');
    expect((error as AtError).message).toBe(
      'the subscription buffered more than 4096 events',
    );
    expect(await queue.next()).toEqual({ value: undefined, done: true });
    await queue.return();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('return() ends the queue once, runs onDone once and settles waiters', async () => {
    const onDone = vi.fn();
    const queue = new EventQueue<number>(onDone);
    const waiting = queue.next();
    expect(await queue.return()).toEqual({ value: undefined, done: true });
    expect(await waiting).toEqual({ value: undefined, done: true });
    await queue.return();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(await queue.next()).toEqual({ value: undefined, done: true });
  });

  it('drops pushes after it has ended and discards what was buffered', async () => {
    const queue = new EventQueue<number>(() => {});
    queue.push(1);
    queue.end();
    queue.push(2);
    expect(await queue.next()).toEqual({ value: undefined, done: true });
  });

  it('break unsubscribes once', async () => {
    const onDone = vi.fn();
    const queue = new EventQueue<number>(onDone);
    queue.push(1);
    queue.push(2);
    for await (const value of queue) {
      expect(value).toBe(1);
      break;
    }
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('counts unread failures against the cap: ends once and next() rejects overflow', async () => {
    const onDone = vi.fn();
    const queue = new EventQueue<number>(onDone);
    for (let i = 0; i <= MAX_BUFFERED_EVENTS; i++) queue.fail(new Error(`f${i}`));
    expect(onDone).toHaveBeenCalledTimes(1);
    queue.fail(new Error('late'));
    const error = await queue.next().then(() => undefined, (e: unknown) => e);
    expect((error as AtError).code).toBe('overflow');
    expect(await queue.next()).toEqual({ value: undefined, done: true });
  });

  it('counts events and failures together against the cap', async () => {
    const onDone = vi.fn();
    const queue = new EventQueue<number>(onDone);
    for (let i = 0; i < MAX_BUFFERED_EVENTS / 2; i++) queue.push(i);
    for (let i = 0; i < MAX_BUFFERED_EVENTS / 2; i++) queue.fail(new Error('f'));
    expect(onDone).not.toHaveBeenCalled();
    queue.push(0);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('delivers buffered events and failures in FIFO arrival order', async () => {
    const queue = new EventQueue<string>(() => {});
    queue.push('first');
    queue.fail(new AtError('boom', 'internal'));
    queue.push('second');
    expect(await queue.next()).toEqual({ value: 'first', done: false });
    await expect(queue.next()).rejects.toMatchObject({ code: 'internal', message: 'boom' });
    expect(await queue.next()).toEqual({ value: 'second', done: false });
    const readers = new EventQueue<string>(() => {});
    const first = readers.next();
    const second = readers.next();
    readers.push('a');
    readers.push('b');
    expect(await first).toEqual({ value: 'a', done: false });
    expect(await second).toEqual({ value: 'b', done: false });
    const failed = new EventQueue<string>(() => {});
    const one = failed.next();
    const two = failed.next();
    failed.fail(new AtError('one', 'internal'));
    failed.fail(new AtError('two', 'internal'));
    await expect(one).rejects.toMatchObject({ message: 'one' });
    await expect(two).rejects.toMatchObject({ message: 'two' });
  });
});
