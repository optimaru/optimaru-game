// The script of the sandboxed frame: the only one that runs in the frame's own document (../frame.ts writes the
// document around it). It starts the supervisor in a worker and from then on only relays messages, both ways.
//
// The frame has an opaque origin and shares the page's thread in some browsers, so nothing else belongs here: no
// visitor's program ever runs in this file's realm, and the supervisor bounds how often it posts.
(() => {
  'use strict';
  const page = window.parent;
  let supervisor = null;

  addEventListener('message', (event) => {
    if (event.source !== page) return;
    if (supervisor === null) {
      const url = URL.createObjectURL(new Blob([event.data.supervisor], { type: 'text/javascript' }));
      supervisor = new Worker(url, { name: 'supervisor' });
      supervisor.onmessage = (message) => {
        page.postMessage(message.data, '*');
      };
      supervisor.onerror = (error) => {
        error.preventDefault();
        page.postMessage({ type: 'broken', message: String(error.message || 'the sandbox could not start') }, '*');
      };
    }
    // `transfer` lists the large buffers inside the message: this copy of them moves on.
    supervisor.postMessage(event.data, event.data.transfer || []);
  });

  page.postMessage({ type: 'frame' }, '*');
})();
