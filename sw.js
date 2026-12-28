// Opens the page without signal for people keeping score. Only this page's own files are kept, never anything from the server.
const SHELF = 'golf-page';
/** The page asks for its script in a slightly different way from how it was saved. It's the same file. */
const SAVED = { cacheName: SHELF, ignoreVary: true };
const PATIENCE = 4000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const address = (path) => new URL(path, self.registration.scope).href;
const HOMES = [new URL(address('./')).pathname, new URL(address('./index.html')).pathname];
/** Every file a version of the page may need. The build lists them in the page. */
const filesIn = (html) => (/<meta name="files" content="([^"]*)"/.exec(html)?.[1] ?? '').split(' ').filter(Boolean).map(address);

/** Swaps in a new version of the page, only once every file it needs is here. Until then the last one stays. */
async function save(response) {
  if (!response.ok) return;
  const html = await response.clone().text();
  const files = filesIn(html);
  if (files.length === 0) return;
  const shelf = await caches.open(SHELF);
  await Promise.all(files.map(async (url) => {
    if (await shelf.match(url, SAVED)) return;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url} said ${r.status}`);
    await shelf.put(url, r);
  }));
  const last = await (await shelf.match('./', SAVED))?.text();
  await shelf.put('./', response);
  if (last === undefined || last === html) return;
  // The last version may still be open in another tab. Anything older goes.
  const wanted = new Set([address('./'), ...files, ...filesIn(last)]);
  await Promise.all((await shelf.keys()).filter((r) => !wanted.has(r.url)).map((r) => shelf.delete(r)));
}

// The newest page when there's signal, and the saved one when there isn't or it's slow.
function page(e) {
  const got = fetch(e.request).then((r) => ({ r, copy: r.clone() }));
  e.waitUntil(got.then(({ copy }) => save(copy)).catch(() => {}));
  const fresh = got.then(({ r }) => r);
  return caches.match('./', SAVED).then((saved) =>
    saved ? Promise.race([fresh, new Promise((done) => setTimeout(() => done(saved), PATIENCE))]).catch(() => saved) : fresh);
}

// Built files have a new name whenever they change, so a saved one is never out of date.
const file = async (e) => (await caches.match(e.request, SAVED)) ?? fetch(e.request);

self.addEventListener('fetch', (e) => {
  const { origin, pathname } = new URL(e.request.url);
  if (e.request.method !== 'GET' || origin !== location.origin) return;
  // Privacy, help and course names are pages of their own.
  if (e.request.mode === 'navigate') { if (HOMES.includes(pathname)) e.respondWith(page(e)); }
  else if (e.request.url.includes('/assets/')) e.respondWith(file(e));
});

// Somebody is keeping score, so save the page they're on.
self.addEventListener('message', (e) => {
  if (e.data === 'keep') e.waitUntil(fetch('./').then(save).catch(() => {}));
});
