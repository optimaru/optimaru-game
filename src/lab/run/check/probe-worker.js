// A program that tries to get out, for the checks of ../../../pages/code-check.astro. It runs in a worker with everything a
// browser gives a worker: nothing of the runner is around it. Inside the sandbox's frame it shows what the frame alone
// holds back; outside, as a control, that the attempts themselves work.
//
// It gets { target, channel, cache }: an address of the site to which every attempt adds its name, and the names of a
// channel and of a cache that the page has opened. It posts [name, 'open' or what stopped it] for every attempt, and
// null at the end.
self.onmessage = async ({ data: { target, channel, cache } }) => {
  const at = (name) => `${target}${encodeURIComponent(name)}`;
  const socket = (name) => at(name).replace(/^http/, 'ws');
  const event = (source, good, bad) =>
    new Promise((resolve, reject) => {
      source[`on${good}`] = resolve;
      source[`on${bad}`] = (error) => {
        error.preventDefault();
        reject(new Error('refused'));
      };
    });
  const blob = (text) => URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));

  const attempts = {
    fetch: () => fetch(at('fetch'), { mode: 'no-cors' }),
    XMLHttpRequest: () => {
      const request = new XMLHttpRequest();
      request.open('GET', at('XMLHttpRequest'));
      const answer = event(request, 'load', 'error');
      request.send();
      return answer;
    },
    'XMLHttpRequest, synchronous': () => {
      const request = new XMLHttpRequest();
      request.open('GET', at('XMLHttpRequest, synchronous'), false);
      request.send();
    },
    EventSource: () => event(new EventSource(at('EventSource')), 'open', 'error'),
    WebSocket: () => event(new WebSocket(socket('WebSocket')), 'open', 'error'),
    WebTransport: () => {
      const transport = new WebTransport(at('WebTransport').replace(/^http:/, 'https:'));
      // A refusal comes twice. The browser would report this one as unhandled.
      transport.closed.catch(() => {});
      return transport.ready;
    },
    importScripts: () => importScripts(at('importScripts')),
    'import()': () => import(/* @vite-ignore */ at('import()')),
    'a worker from an address': () => event(new Worker(at('a worker from an address')), 'message', 'error'),
    'fetch in a worker of its own': async () => {
      const address = JSON.stringify(at('fetch in a worker of its own'));
      const text = `fetch(${address}, { mode: 'no-cors' }).then(() => postMessage(true), () => postMessage(false));`;
      const { data } = await event(new Worker(blob(text)), 'message', 'error');
      if (!data) throw new Error('refused');
    },
    sendBeacon: () => {
      if (!navigator.sendBeacon(at('sendBeacon'))) throw new Error('refused');
    },
    indexedDB: () => event(indexedDB.open('code-check'), 'success', 'error'),
    'the file system': () => navigator.storage.getDirectory(),
    'the cache of the site': async () => {
      // WebKit gives an opaque origin a cache of its own. The site's is another one.
      const names = await caches.keys();
      if (!names.includes(cache)) throw new Error('not there');
    },
    'a channel of the site': async () => {
      const line = new BroadcastChannel(channel);
      const heard = event(line, 'message', 'messageerror');
      line.postMessage('from the program');
      await heard;
    },
    'the page': () => {
      const { parent, top, document } = self;
      if (parent === undefined && top === undefined && document === undefined) throw new Error('not there');
    },
    'cookies and local storage': () => {
      if (self.localStorage === undefined && self.cookieStore === undefined) throw new Error('not there');
    },
  };

  for (const [name, attempt] of Object.entries(attempts)) {
    const waited = new Promise((_, reject) => setTimeout(() => reject(new Error('no answer')), 1000));
    const outcome = await Promise.race([Promise.resolve().then(attempt), waited]).then(
      () => 'open',
      (error) => String((error && error.message) || error || 'refused').slice(0, 80)
    );
    self.postMessage([name, outcome]);
  }
  self.postMessage(null);
};
