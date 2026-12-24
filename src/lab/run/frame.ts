// The sandboxed frame a visitor's program runs in, as the page sees it.
//
// Three layers, from the outside in:
//   frame        an iframe with sandbox="allow-scripts" and nothing else, so its origin is opaque: it shares no
//                storage, no cookies and no objects with the site. Its Content-Security-Policy allows scripts
//                that are already here and no request at all. It only relays messages (sandbox/frame.js).
//   supervisor   a worker of ours inside it, which starts and kills the workers of the programs, keeps the time
//                and bounds what is passed on (sandbox/supervisor.js).
//   program      a worker started by the supervisor for one run (sandbox/program.js). Workers inherit the
//                frame's origin and policy, so the program has neither network nor storage, and no document.
//
// The document of the frame is text in the page (srcdoc): nothing has to be served for it, no header has to be
// set, and it works under any path.
import type { FromSandbox } from './messages.ts';
import { readMessage } from './messages.ts';
import { LIMITS } from './limits.ts';
import frameScript from './sandbox/frame.js?raw';
import supervisorScript from './sandbox/supervisor.js?raw';
import programScript from './sandbox/program.js?raw';
import pythonScript from './sandbox/python.js?raw';
import bridge from './sandbox/bridge.py?raw';

/**
 * What the frame, and with it every worker started inside, may do: run scripts that are inline, made from a blob or
 * evaluated, compile WebAssembly, and start workers from blobs. Everything else is refused: requests of every
 * kind (connect-src), scripts from an address (script-src has none), images, styles, frames, forms.
 */
export const POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
  'worker-src blob:',
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** The frame's document around a script. */
export function frameDocument(script: string): string {
  if (/<\/script/i.test(script)) throw new Error('a script inside the frame must not close its own element');
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${POLICY}"><title>sandbox</title></head>` +
    `<body><script>${script}</script></body></html>`
  );
}

/** Puts a frame with that document into the page, out of sight and out of the keyboard's way. */
export function createFrame(document: Document, script: string): HTMLIFrameElement {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.title = 'sandbox';
  frame.hidden = true;
  frame.style.display = 'none';
  frame.srcdoc = frameDocument(script);
  return frame;
}

export interface Sandbox {
  /** Resolves when the supervisor is up; rejects when it cannot be started. */
  readonly ready: Promise<void>;
  /**
   * Posts a copy of a message to the supervisor; the page keeps its own. `buffers` names the large buffers inside
   * the message: they are copied once, on the way into the frame, and only handed over from there on.
   */
  send(message: Record<string, unknown>, buffers?: ArrayBufferLike[]): void;
  /** Removes the frame, and with it every worker inside, whatever they are doing. Safe to call twice. */
  remove(): void;
}

/**
 * Opens a sandbox. `onMessage` gets every message that has a shape the page knows, except the ones about the start;
 * `onGarbage` is called for anything else that comes out of the frame.
 */
export function openSandbox(onMessage: (message: FromSandbox) => void, onGarbage: () => void): Sandbox {
  const frame = createFrame(document, frameScript);
  let open = true;
  let resolveReady: () => void = () => {};
  let rejectReady: (error: Error) => void = () => {};
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  // Whoever waits for `ready` hears of a failure; a sandbox that nobody waits for yet is no unhandled rejection.
  ready.catch(() => {});

  const send: Sandbox['send'] = (message, buffers = []) => {
    // An opaque origin has no name, so "*" is the only target there is; the window is the frame's own.
    if (open) frame.contentWindow?.postMessage({ ...message, transfer: buffers }, '*');
  };

  const listen = (event: MessageEvent): void => {
    if (event.source === null || event.source !== frame.contentWindow) return;
    const message = readMessage(event.data);
    if (message === null) {
      onGarbage();
    } else if (message.type === 'frame') {
      send({
        type: 'setup',
        supervisor: supervisorScript,
        scripts: { program: programScript, python: pythonScript, bridge },
        limits: LIMITS,
      });
    } else if (message.type === 'supervisor') {
      clearTimeout(startTimer);
      resolveReady();
    } else {
      if (message.type === 'broken') rejectReady(new Error(message.message));
      onMessage(message);
    }
  };
  const startTimer = setTimeout(
    () => rejectReady(new Error('the sandbox did not start; this browser may not allow it')),
    LIMITS.startMs
  );

  window.addEventListener('message', listen);
  document.body.append(frame);

  return {
    ready,
    send,
    remove() {
      if (!open) return;
      open = false;
      clearTimeout(startTimer);
      window.removeEventListener('message', listen);
      frame.remove();
      rejectReady(new Error('the sandbox was removed'));
    },
  };
}
