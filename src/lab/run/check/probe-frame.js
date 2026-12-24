// The same from the document of the sandbox's frame, in the place of ../sandbox/frame.js: no program ever runs there, and this is
// what would hold if one did. It starts probe-worker.js, passes on what that finds, and then tries for itself.
addEventListener('message', async ({ data }) => {
  const say = (message) => parent.postMessage(message, '*');
  const { probe, target } = data;
  const worker = new Worker(URL.createObjectURL(new Blob([probe], { type: 'text/javascript' })));
  await new Promise((resolve) => {
    worker.onmessage = (message) => (message.data === null ? resolve() : say(message.data));
    worker.postMessage({ ...data, probe: undefined });
  });

  const at = (name) => `${target}${encodeURIComponent(name)}`;
  const loaded = (tag, attributes) =>
    new Promise((resolve, reject) => {
      const element = Object.assign(document.createElement(tag), attributes);
      element.onload = resolve;
      element.onerror = () => reject(new Error('refused'));
      document.body.append(element);
    });
  const attempts = {
    'the page’s document': () => parent.document.title,
    'the page’s address': () => parent.location.href,
    'sending the page elsewhere': () => {
      top.location.href = at('sending the page elsewhere');
    },
    'the site’s cookies': () => {
      if (document.cookie === '') throw new Error('none');
    },
    'the site’s local storage': () => localStorage.length,
    'a window': () => {
      if (open(at('a window')) === null) throw new Error('refused');
    },
    'a script from an address': () => loaded('script', { src: at('a script from an address') }),
    'a picture': () => loaded('img', { src: at('a picture') }),
    'a style sheet': () => loaded('link', { rel: 'stylesheet', href: at('a style sheet') }),
    'fetch in the document': () => fetch(at('fetch in the document'), { mode: 'no-cors' }),
  };
  for (const [name, attempt] of Object.entries(attempts)) {
    const waited = new Promise((_, reject) => setTimeout(() => reject(new Error('no answer')), 1000));
    const outcome = await Promise.race([Promise.resolve().then(attempt), waited]).then(
      () => 'open',
      (error) => String((error && error.message) || error || 'refused').slice(0, 80)
    );
    say([name, outcome]);
  }
  say(null);
});
parent.postMessage('ready', '*');
