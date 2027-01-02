import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadBridge, setBridgeLoader, type Bridge } from '../src/loader.js';

const fakeBridge = { create: () => Promise.reject(new Error('unused')) } as Bridge;

afterEach(() => {
  setBridgeLoader();
  vi.unstubAllGlobals();
});

describe('loadBridge with an injected loader', () => {
  it('does not load until asked', () => {
    const loader = vi.fn(async () => fakeBridge);
    setBridgeLoader(loader);
    expect(loader).not.toHaveBeenCalled();
  });

  it('loads once however many calls and callers', async () => {
    const loader = vi.fn(async () => fakeBridge);
    setBridgeLoader(loader);
    const [a, b] = await Promise.all([loadBridge(), loadBridge()]);
    const c = await loadBridge();
    expect(loader).toHaveBeenCalledTimes(1);
    for (const bridge of [a, b, c]) expect(bridge).toBe(fakeBridge);
  });

  it('retries after a failed load', async () => {
    const loader = vi
      .fn<() => Promise<Bridge>>()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue(fakeBridge);
    setBridgeLoader(loader);
    await expect(loadBridge()).rejects.toThrow('network');
    expect(await loadBridge()).toBe(fakeBridge);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('rejects and forgets a loader that throws synchronously', async () => {
    const loader = vi.fn<() => Promise<Bridge>>()
      .mockImplementationOnce(() => { throw new Error('sync'); })
      .mockResolvedValue(fakeBridge);
    setBridgeLoader(loader);
    await expect(loadBridge()).rejects.toThrow('sync');
    expect(await loadBridge()).toBe(fakeBridge);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('keeps a loader installed while an earlier load was failing', async () => {
    let failEarlier!: (error: Error) => void;
    setBridgeLoader(() => new Promise<Bridge>((_, reject) => (failEarlier = reject)));
    const earlier = loadBridge();
    const settled = expect(earlier).rejects.toThrow('late');

    const replacement = vi.fn(async () => fakeBridge);
    setBridgeLoader(replacement);
    expect(await loadBridge()).toBe(fakeBridge);

    failEarlier(new Error('late'));
    await settled;
    expect(await loadBridge()).toBe(fakeBridge);
    expect(replacement).toHaveBeenCalledTimes(1);
  });
});

describe('the default loader', () => {
  type StubScript = {
    src: string;
    async: boolean;
    onload?: (() => void) | null;
    onerror?: (() => void) | null;
    removed: boolean;
    remove: () => void;
  };
  let appended: StubScript[] = [];
  async function withFakeTimers(run: () => Promise<void>): Promise<void> {
    vi.useFakeTimers();
    try { await run(); } finally { vi.useRealTimers(); }
  }

  function expectScripts(...expected: StubScript[]) {
    expect(appended).toHaveLength(expected.length);
    for (const [index, script] of expected.entries()) expect(appended[index]).toBe(script);
  }

  function stubDocument(appendChild: (script: StubScript) => void = (script) => { appended.push(script); }) {
    const scripts: StubScript[] = [];
    appended = [];
    vi.stubGlobal('document', {
      createElement: () => {
        const script: StubScript = {
          src: '',
          async: false,
          removed: false,
          remove() {
            script.removed = true;
          },
        };
        scripts.push(script);
        return script;
      },
      head: { appendChild },
    });
    return scripts;
  }

  it('rejects with an unsupported AtError when there is no document', () => withFakeTimers(async () => {
    await expect(loadBridge()).rejects.toMatchObject({
      name: 'AtError', code: 'unsupported', message: 'the bridge needs a page with a document',
    });
    expect(vi.getTimerCount()).toBe(0);
  }));

  it('rejects with an internal AtError when the script cannot be added to the page', () => withFakeTimers(async () => {
    const scripts = stubDocument(() => { throw new Error('page policy denied the script'); });
    await expect(loadBridge()).rejects.toMatchObject({
      name: 'AtError', code: 'internal',
      message: 'could not add the bridge script to the page: page policy denied the script',
    });
    expect(scripts[0]).toMatchObject({ removed: true, onload: null, onerror: null });
    expect(appended).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
    const stringScripts = stubDocument(() => { throw 'page policy blocked the script'; });
    await expect(loadBridge()).rejects.toMatchObject({
      name: 'AtError', code: 'internal',
      message: 'could not add the bridge script to the page: page policy blocked the script',
    });
    expect(stringScripts[0]).toMatchObject({ removed: true, onload: null, onerror: null });
    expect(appended).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  }));

  it('the next call tries again after the document check or the script add fails', async () => {
    await expect(loadBridge()).rejects.toMatchObject({ code: 'unsupported' });
    stubDocument(() => { throw new Error('denied'); });
    await expect(loadBridge()).rejects.toMatchObject({ code: 'internal' });
    vi.stubGlobal('document', {
      createElement: () => { throw new Error('creation denied'); },
      head: { appendChild: () => {} },
    });
    await expect(loadBridge()).rejects.toMatchObject({
      name: 'AtError', code: 'internal',
      message: 'could not add the bridge script to the page: creation denied',
    });
    const scripts = stubDocument();
    const loading = loadBridge();
    vi.stubGlobal('__atsignAtClientWeb', fakeBridge);
    scripts[0]!.onload!();
    expect(await loading).toBe(fakeBridge);
  });

  it('injects dart/at_client.js once and resolves with the global it installs', async () => {
    const scripts = stubDocument();
    const [a, b] = [loadBridge(), loadBridge()];
    expect(scripts).toHaveLength(1);
    expect(scripts[0]!.src).toBe(new URL('../src/dart/at_client.js', import.meta.url).href);
    expect(scripts[0]!.async).toBe(true);
    expectScripts(scripts[0]!);
    vi.stubGlobal('__atsignAtClientWeb', fakeBridge);
    scripts[0]!.onload!();
    expect(await a).toBe(fakeBridge);
    expect(await b).toBe(fakeBridge);
    expect(await loadBridge()).toBe(fakeBridge);
    expect(scripts).toHaveLength(1);
  });

  it('reuses a bridge that is already installed without injecting', async () => {
    const scripts = stubDocument();
    vi.stubGlobal('__atsignAtClientWeb', fakeBridge);
    expect(await loadBridge()).toBe(fakeBridge);
    expect(scripts).toHaveLength(0);
    expect(appended).toHaveLength(0);
  });

  it('does not take a global without a create function for the bridge', () => withFakeTimers(async () => {
    for (const value of [null, 'bridge', 1, {}, { create: 'no' }]) {
      setBridgeLoader();
      const scripts = stubDocument();
      vi.stubGlobal('__atsignAtClientWeb', value);
      const loading = loadBridge();
      const settled = expect(loading).rejects.toMatchObject({ name: 'AtError', code: 'internal' });
      expect(scripts, String(value)).toHaveLength(1);
      scripts[0]!.onload!();
      await vi.advanceTimersByTimeAsync(5_000);
      await settled;
    }
  }));

  it('a script error after the bridge installed is ignored', async () => {
    const scripts = stubDocument();
    const loading = loadBridge();
    const onerror = scripts[0]!.onerror!;
    vi.stubGlobal('__atsignAtClientWeb', fakeBridge);
    scripts[0]!.onload!();
    onerror();
    expect(await loading).toBe(fakeBridge);
    expect(scripts[0]!.removed).toBe(false);
  });

  it('rejects with an internal AtError when the script fails to load', async () => {
    const scripts = stubDocument();
    const loading = loadBridge();
    scripts[0]!.onerror!();
    await expect(loading).rejects.toMatchObject({ name: 'AtError', code: 'internal' });
    expect(scripts[0]!.removed).toBe(true);
    expectScripts(scripts[0]!);
  });

  it('injects a fresh script on the retry after a failed load', async () => {
    const scripts = stubDocument();
    const first = loadBridge();
    scripts[0]!.onerror!();
    await expect(first).rejects.toMatchObject({ code: 'internal' });
    const second = loadBridge();
    expect(scripts).toHaveLength(2);
    expectScripts(scripts[0]!, scripts[1]!);
    vi.stubGlobal('__atsignAtClientWeb', fakeBridge);
    scripts[1]!.onload!();
    expect(await second).toBe(fakeBridge);
    expect(scripts[1]!.removed).toBe(false);
  });

  it('rejects with an internal AtError when the script installs nothing', () => withFakeTimers(async () => {
    const scripts = stubDocument();
    const loading = loadBridge();
    let done = false;
    void loading.then(() => { done = true; }, () => { done = true; });
    const settled = expect(loading).rejects.toMatchObject({ name: 'AtError', code: 'internal' });
    scripts[0]!.onload!();
    expectScripts(scripts[0]!);
    await vi.advanceTimersByTimeAsync(4_990);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(10);
    expect(done).toBe(true);
    await settled;
    expect(scripts[0]!.removed).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  }));

  it('a wall clock jump during the install wait does not end it', () => withFakeTimers(async () => {
    const scripts = stubDocument();
    const loading = loadBridge();
    const settled = expect(loading).resolves.toBe(fakeBridge);
    scripts[0]!.onload!();
    vi.setSystemTime(Date.now() + 60_000);
    await vi.advanceTimersByTimeAsync(10);
    vi.stubGlobal('__atsignAtClientWeb', fakeBridge);
    await vi.advanceTimersByTimeAsync(10);
    await settled;
    expect(scripts[0]!.removed).toBe(false);
  }));

  it('a bundle request that never loads rejects timeout after 60 s', () => withFakeTimers(async () => {
    const scripts = stubDocument();
    const loading = loadBridge();
    const settled = expect(loading).rejects.toMatchObject({
      name: 'AtError',
      code: 'timeout',
      message: 'the bridge bundle did not load within 60 s',
    });
    await vi.advanceTimersByTimeAsync(60_000);
    await settled;
    expect(scripts[0]!.removed).toBe(true);
    expect(scripts[0]!.onload).toBeNull();
    expect(scripts[0]!.onerror).toBeNull();
    expectScripts(scripts[0]!);
  }));

  it('a retry after a timed-out bundle load injects the bundle again', () => withFakeTimers(async () => {
    const scripts = stubDocument();
    const first = loadBridge();
    const settled = expect(first).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(60_000);
    await settled;

    const second = loadBridge();
    expect(scripts).toHaveLength(2);
    expectScripts(scripts[0]!, scripts[1]!);
    vi.stubGlobal('__atsignAtClientWeb', fakeBridge);
    scripts[1]!.onload!();
    expect(await second).toBe(fakeBridge);
    expect(vi.getTimerCount()).toBe(0);
  }));

  it('a removed script that installs the bridge after the deadline is reused', () => withFakeTimers(async () => {
    const scripts = stubDocument();
    const settled = expect(loadBridge()).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(60_000);
    await settled;
    expect(scripts[0]!.removed).toBe(true);
    vi.stubGlobal('__atsignAtClientWeb', fakeBridge);
    const second = loadBridge();
    expect(scripts).toHaveLength(1);
    expect(await second).toBe(fakeBridge);
    expectScripts(scripts[0]!);
  }));

  it('the bundle deadline covers a slow download and the install', () => withFakeTimers(async () => {
    const slow = stubDocument();
    const loading = loadBridge();
    await vi.advanceTimersByTimeAsync(59_000);
    slow[0]!.onload!();
    await vi.advanceTimersByTimeAsync(500);
    vi.stubGlobal('__atsignAtClientWeb', fakeBridge);
    await vi.advanceTimersByTimeAsync(10);
    await expect(loading).resolves.toBe(fakeBridge);
    expect(slow[0]!.removed).toBe(false);
    expectScripts(slow[0]!);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(loading).resolves.toBe(fakeBridge);
    expect(slow[0]!.removed).toBe(false);
    expectScripts(slow[0]!);
    expect(vi.getTimerCount()).toBe(0);

    setBridgeLoader();
    vi.unstubAllGlobals();
    const late = stubDocument();
    const expired = loadBridge();
    let lateDone = false;
    void expired.then(() => { lateDone = true; }, () => { lateDone = true; });
    const settled = expect(expired).rejects.toMatchObject({
      code: 'timeout',
      message: 'the bridge bundle did not load within 60 s',
    });
    await vi.advanceTimersByTimeAsync(59_900);
    late[0]!.onload!();
    await vi.advanceTimersByTimeAsync(99);
    expect(lateDone).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(lateDone).toBe(true);
    await settled;
    expect(late[0]!.removed).toBe(true);
    expectScripts(late[0]!);
    expect(vi.getTimerCount()).toBe(0);
  }));
});
