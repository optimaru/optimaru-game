// A polite way to read a few pages of someone else's site from a Node script: one request at a time, a pause
// between requests, a plain generic user agent, and a second try for an answer that looks temporary.
// Used by scripts/fetch-xtw.mjs, scripts/update-bks.mjs and scripts/corpus.mjs; nothing here runs on the site.

/** Says what the client is and nothing about who runs it. */
export const USER_AGENT = 'Mozilla/5.0 (compatible; benchmark-fetch/1.0)';

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * A `get(url)` that never runs two requests at once and leaves `pauseMs` between the end of one and the start
 * of the next. Resolves with the body as text; rejects with an Error that names the URL and the status.
 */
export function createFetcher({ pauseMs = 1500, timeoutMs = 30_000, retries = 2 } = {}) {
  if (!Number.isFinite(pauseMs) || pauseMs < 0)
    throw new RangeError('the pause is a number of milliseconds, 0 or more');
  let queue = Promise.resolve();
  let last = 0;
  let requests = 0;

  async function once(url) {
    const wait = last + pauseMs - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      requests += 1;
      const response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,text/plain,*/*' },
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await response.text();
      return { status: response.status, text, url: response.url };
    } finally {
      last = Date.now();
    }
  }

  async function get(url) {
    for (let attempt = 0; ; attempt++) {
      let answer;
      let failure;
      try {
        answer = await once(url);
      } catch (error) {
        failure = error;
      }
      if (answer) {
        if (answer.status === 200) return answer;
        failure = new Error(`${url}: HTTP ${answer.status}`);
        // Only an overloaded or rate-limiting server is worth a second try.
        if (answer.status !== 429 && answer.status < 500) throw failure;
      }
      if (attempt >= retries) throw failure;
      await sleep(pauseMs * 2 ** (attempt + 1));
    }
  }

  return {
    /** Queued behind every earlier call. */
    get(url) {
      const result = queue.then(() => get(url));
      queue = result.catch(() => undefined);
      return result;
    },
    get requests() {
      return requests;
    },
  };
}
