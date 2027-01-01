// The fetcher behind the scripts that read CVRPLIB, against a server of our own on this machine.
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { USER_AGENT, createFetcher } from './polite.mjs';

let server: Server | null = null;

async function serve(handler: (request: IncomingMessage, response: ServerResponse) => void): Promise<string> {
  const started = createServer(handler);
  server = started;
  await new Promise<void>((resolve) => started.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(started.address() as AddressInfo).port}`;
}

afterEach(async () => {
  const running = server;
  server = null;
  if (running === null) return;
  running.closeAllConnections();
  await new Promise((resolve) => running.close(resolve));
});

describe('the polite fetcher', () => {
  it('sends one request at a time, with a pause between them, however many are asked for at once', async () => {
    let open = 0;
    let most = 0;
    const starts: number[] = [];
    const ends: number[] = [];
    const base = await serve((request, response) => {
      starts.push(performance.now());
      open += 1;
      most = Math.max(most, open);
      setTimeout(() => {
        open -= 1;
        ends.push(performance.now());
        response.end(`answer to ${request.url}`);
      }, 20);
    });
    const fetcher = createFetcher({ pauseMs: 60 });
    const answers = await Promise.all(['/a', '/b', '/c'].map((path) => fetcher.get(base + path)));
    expect(answers.map((answer) => answer.text)).toEqual(['answer to /a', 'answer to /b', 'answer to /c']);
    expect(most).toBe(1);
    expect(fetcher.requests).toBe(3);
    // A timer may fire a hair early; the pause is counted from the end of an answer.
    for (let k = 1; k < 3; k++) expect(starts[k] - ends[k - 1]).toBeGreaterThan(50);
  });

  it('says what it is and nothing about who runs it', async () => {
    let agent: string | undefined;
    const base = await serve((request, response) => {
      agent = request.headers['user-agent'];
      response.end('ok');
    });
    await createFetcher({ pauseMs: 0 }).get(base);
    expect(agent).toBe(USER_AGENT);
    expect(USER_AGENT).toBe('Mozilla/5.0 (compatible; benchmark-fetch/1.0)');
  });

  it('tries an overloaded server again, and gives up after a few tries', async () => {
    let requests = 0;
    const base = await serve((_request, response) => {
      requests += 1;
      response.statusCode = requests <= 2 ? 503 : 200;
      response.end('body');
    });
    await expect(createFetcher({ pauseMs: 1, retries: 2 }).get(base)).resolves.toMatchObject({ text: 'body' });
    expect(requests).toBe(3);
    requests = 0;
    await expect(createFetcher({ pauseMs: 1, retries: 1 }).get(base)).rejects.toThrow(/HTTP 503/);
    expect(requests).toBe(2);
  });

  it('does not ask twice for what is not there, and goes on with the next', async () => {
    let requests = 0;
    const base = await serve((request, response) => {
      requests += 1;
      response.statusCode = request.url === '/missing' ? 404 : 200;
      response.end('body');
    });
    const fetcher = createFetcher({ pauseMs: 1 });
    const missing = fetcher.get(`${base}/missing`);
    const there = fetcher.get(`${base}/there`);
    await expect(missing).rejects.toThrow(`${base}/missing: HTTP 404`);
    await expect(there).resolves.toMatchObject({ status: 200 });
    expect(requests).toBe(2);
  });

  it('gives up on an answer that does not come', async () => {
    const base = await serve(() => undefined);
    await expect(createFetcher({ pauseMs: 1, timeoutMs: 50, retries: 0 }).get(base)).rejects.toThrow();
  });
});
