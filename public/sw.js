/*
 * Retires the copy of the app that Gather used to save on every visitor's
 * device.
 *
 * Until December 2026 a service worker kept the whole app on each phone and
 * answered visits from that copy. Copies saved before 2 November can't open
 * short links any more: /r/code says "Link not found" and /code shows the home
 * page. A browser that still has one asks for this file on its next visit. This
 * version reloads the page from the server, then removes the copy and itself.
 *
 * Keep this file, however unused it looks. Without it the path answers with
 * index.html, the browser ignores that, and the old copy stays for good.
 *
 * It is served as written, with no build step, to browsers as old as the
 * copies: keep the syntax plain.
 */

/** Pages that look a link up and count the click. In copies made before this (#22) the lookup fails. */
const LINK_PAGE = /^\/(r|go|unlock)\//;
const LINK_PAGES_WORK_SINCE = Date.UTC(2026, 10, 1, 9, 39);
/** Copies made before this (#48) answer /code themselves, with the home page. */
const CODES_REACH_SERVER_SINCE = Date.UTC(2026, 10, 1, 21, 0);

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => event.waitUntil(takeOver()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.mode === 'navigate') {
    // Not answered here, so the page comes from the server and the copy can go.
    event.waitUntil(removeCopy());
  } else if (request.url.startsWith(self.location.origin + '/assets/')) {
    // A page opened from the copy still needs the copy's files: the server only has the latest ones.
    event.respondWith(caches.match(request.url).then((saved) => saved || fetch(request)));
  }
});

async function takeOver() {
  const pages = await self.clients.matchAll({ type: 'window' });
  if (pages.length === 0) return removeCopy();

  const madeAt = await copyMadeAt();
  for (const page of pages) {
    // Once link pages work they have counted the click, and a reload would count it again.
    const worksSince = LINK_PAGE.test(new URL(page.url).pathname) ? LINK_PAGES_WORK_SINCE : CODES_REACH_SERVER_SINCE;
    if (madeAt < worksSince && page.visibilityState === 'visible') {
      // page.url is the address that was opened, even after the old app moved on to the home page.
      // Not awaited: the reload waits for this event to finish.
      page.navigate(page.url).catch(() => {});
    }
  }
}

/**
 * When the copy was built, which is part of its file names (index-BXEhFPBM-1798185366446.js).
 * The oldest counts: a newer copy that was still downloading can sit beside the one in use.
 */
async function copyMadeAt() {
  let oldest = Infinity;
  for (const name of await caches.keys()) {
    for (const file of await (await caches.open(name)).keys()) {
      const time = file.url.match(/-(\d{13})\.js$/);
      if (time) oldest = Math.min(oldest, Number(time[1]));
    }
  }
  return oldest;
}

async function removeCopy() {
  for (const name of await caches.keys()) await caches.delete(name);
  // Last, because the browser may stop this worker as soon as it is unregistered.
  await self.registration.unregister();
}
