// The sandboxed frame, as text and as an element. What its policy does in a browser is tried out in /code-check/.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFrame, frameDocument, openSandbox, POLICY } from './frame.ts';
import { LIMITS } from './limits.ts';
import frameScript from './sandbox/frame.js?raw';

/** As much of an iframe and its window as the page touches. */
function madeUpPage() {
  const listeners = new Set<(event: unknown) => void>();
  const posted: { message: Record<string, unknown>; target: string }[] = [];
  const contentWindow = {
    postMessage: (message: Record<string, unknown>, target: string) => posted.push({ message, target }),
  };
  const attributes = new Map<string, string>();
  const frame = {
    contentWindow,
    style: {} as Record<string, string>,
    srcdoc: '',
    hidden: false,
    removed: false,
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    remove() {
      this.removed = true;
    },
  };
  const document = { createElement: () => frame, body: { append: vi.fn() } };
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', {
    addEventListener: (_: string, listener: (event: unknown) => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: (event: unknown) => void) => listeners.delete(listener),
  });
  const say = (data: unknown, source: unknown = contentWindow): void =>
    listeners.forEach((listener) => listener({ data, source }));
  return { attributes, document: document as unknown as Document, frame, listeners, posted, say };
}

afterEach(() => void vi.unstubAllGlobals());

describe('the policy', () => {
  const directives = new Map(
    POLICY.split('; ').map((directive) => {
      const [name, ...sources] = directive.split(' ');
      return [name, sources];
    })
  );

  it('refuses whatever it does not name', () => expect(directives.get('default-src')).toEqual(["'none'"]));

  it('allows no request, and only scripts that are already here', () => {
    expect(directives.get('connect-src')).toEqual(["'none'"]);
    expect(directives.get('worker-src')).toEqual(['blob:']);
    expect(directives.get('base-uri')).toEqual(["'none'"]);
    expect(directives.get('form-action')).toEqual(["'none'"]);
    // No address, no scheme but blob:, no 'self' and no '*': nothing that leads to a server.
    const harmless = ["'none'", "'unsafe-inline'", "'unsafe-eval'", "'wasm-unsafe-eval'", 'blob:'];
    for (const sources of directives.values()) for (const source of sources) expect(harmless).toContain(source);
  });
});

describe('the document', () => {
  it('states the policy before any script', () => {
    const text = frameDocument('script();');
    expect(text.indexOf('Content-Security-Policy')).toBeGreaterThan(0);
    expect(text.indexOf(POLICY)).toBeLessThan(text.indexOf('<script>'));
    expect(text.match(/<script/g)).toHaveLength(1);
  });

  it('is not broken open by a script that would close its element', () => {
    expect(() => frameDocument('const a = "</script><script src=//a>";')).toThrow(/close its own element/);
    expect(() => frameDocument('const a = "</SCRIPT >";')).toThrow();
    expect(frameDocument(frameScript)).toContain('supervisor');
  });
});

describe('the frame', () => {
  it('may run scripts and nothing else, and is out of the way', () => {
    const { attributes, document, frame } = madeUpPage();
    createFrame(document, 'script();');
    expect(attributes.get('sandbox')).toBe('allow-scripts');
    expect(attributes.get('aria-hidden')).toBe('true');
    expect([...attributes.keys()].sort()).toEqual(['aria-hidden', 'sandbox']);
    expect(frame.hidden).toBe(true);
    expect(frame.srcdoc).toBe(frameDocument('script();'));
  });

  it('is set up when its script runs, and ready when the supervisor is', async () => {
    const { say, posted } = madeUpPage();
    const onMessage = vi.fn();
    const sandbox = openSandbox(onMessage, vi.fn());
    say({ type: 'frame' });
    expect(posted).toHaveLength(1);
    expect(posted[0].message).toMatchObject({ type: 'setup', limits: LIMITS });
    expect(Object.keys(posted[0].message.scripts as object)).toEqual(['program', 'python', 'bridge']);
    say({ type: 'supervisor' });
    await sandbox.ready;
    expect(onMessage).not.toHaveBeenCalled();
    say({ type: 'alive', run: 'a' });
    expect(onMessage.mock.calls).toEqual([[{ type: 'alive', run: 'a' }]]);
    sandbox.remove();
  });

  it('is the only one that is listened to', () => {
    const { say } = madeUpPage();
    const [onMessage, onGarbage] = [vi.fn(), vi.fn()];
    const sandbox = openSandbox(onMessage, onGarbage);
    for (const source of [null, {}, globalThis]) {
      say({ type: 'alive', run: 'a' }, source);
      say('garbage', source);
    }
    expect(onMessage).not.toHaveBeenCalled();
    expect(onGarbage).not.toHaveBeenCalled();
    say('garbage');
    expect(onGarbage).toHaveBeenCalledTimes(1);
    sandbox.remove();
  });

  it('says why it cannot start', async () => {
    const { say } = madeUpPage();
    const sandbox = openSandbox(vi.fn(), vi.fn());
    say({ type: 'broken', message: 'no workers here' });
    await expect(sandbox.ready).rejects.toThrow('no workers here');
    sandbox.remove();
  });

  it('does not keep the page waiting when it never answers', async () => {
    vi.useFakeTimers();
    try {
      madeUpPage();
      const sandbox = openSandbox(vi.fn(), vi.fn());
      const failed = expect(sandbox.ready).rejects.toThrow(/did not start/);
      await vi.advanceTimersByTimeAsync(LIMITS.startMs);
      await failed;
      sandbox.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves nothing behind when it is removed', async () => {
    const { frame, listeners, posted, say } = madeUpPage();
    const onMessage = vi.fn();
    const sandbox = openSandbox(onMessage, vi.fn());
    sandbox.remove();
    sandbox.remove();
    expect(frame.removed).toBe(true);
    expect(listeners.size).toBe(0);
    sandbox.send({ type: 'run' });
    say({ type: 'alive', run: 'a' });
    expect(posted).toEqual([]);
    expect(onMessage).not.toHaveBeenCalled();
    await expect(sandbox.ready).rejects.toThrow(/was removed/);
  });
});
