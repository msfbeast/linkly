import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

/*
 * public/sw.js is what frees a phone from the copy of the app that Gather used
 * to save on it. The file has to stay: see the note at its top.
 */
const SOURCE = readFileSync(resolve(__dirname, '../../public/sw.js'), 'utf8');
const ORIGIN = 'https://links.trak.in';

// When the releases of 1 November 2026 were built.
const LOOKUP_FAILS = Date.UTC(2026, 10, 1, 9, 20); // #21
const LINK_PAGES_WORK = Date.UTC(2026, 10, 1, 9, 40); // #22
const CODES_OPEN_HOME_PAGE = Date.UTC(2026, 10, 1, 20, 48); // #47
const ALL_LINKS_WORK = Date.UTC(2026, 10, 1, 21, 1); // #48

type FakeEvent = { waitUntil: (p: Promise<unknown>) => void; respondWith: (p: Promise<unknown>) => void; request?: { url: string; mode: string } };

const page = (path: string, visibilityState = 'visible') => ({ url: ORIGIN + path, visibilityState, navigate: vi.fn(async (_url: string) => null) });

/** Runs the real file on a phone holding copies made at these times, with these pages open. */
function phone(copies: number[], pages: ReturnType<typeof page>[]) {
    const files = copies.flatMap(time => [`${ORIGIN}/index.html?__WB_REVISION__=${time}`, `${ORIGIN}/assets/index-AbC123-${time}.js`]);
    const saved = new Map([['workbox-precache-v2', files]]);
    const handlers: Record<string, (event: FakeEvent) => void> = {};
    // The browser may stop the worker once it is unregistered, so nothing may be left to delete by then.
    const unregister = vi.fn(async () => { expect(saved.size, 'files left behind').toBe(0); return true; });
    const network = vi.fn(async (request: { url: string }) => `server: ${request.url}`);
    vm.runInNewContext(SOURCE, {
        URL,
        fetch: network,
        self: {
            addEventListener: (type: string, handler: (event: FakeEvent) => void) => { handlers[type] = handler; },
            skipWaiting: async () => undefined,
            location: { origin: ORIGIN },
            registration: { unregister },
            clients: { matchAll: async () => pages },
        },
        caches: {
            keys: async () => [...saved.keys()],
            open: async (name: string) => ({ keys: async () => (saved.get(name) ?? []).map(url => ({ url })) }),
            match: async (url: string) => ([...saved.values()].flat().includes(url) ? `saved: ${url}` : undefined),
            delete: async (name: string) => saved.delete(name),
        },
    });
    const fire = async (type: string, request?: FakeEvent['request']) => {
        const pending: Promise<unknown>[] = [];
        let answer: Promise<unknown> | undefined;
        handlers[type]({ request, waitUntil: p => { pending.push(p); }, respondWith: p => { answer = p; } });
        await Promise.all(pending);
        return answer;
    };
    return {
        activate: () => fire('activate'),
        request: (url: string, mode = 'cors') => fire('fetch', { url, mode }),
        network,
        copyRemoved: () => saved.size === 0 && unregister.mock.calls.length > 0,
        copyKept: () => saved.size > 0 && unregister.mock.calls.length === 0,
    };
}

describe('public/sw.js, which retires the saved copy of the app', () => {
    it('reloads a link page whose copy can no longer look links up', async () => {
        const link = page('/r/abc');
        await phone([LOOKUP_FAILS], [link]).activate();
        expect(link.navigate).toHaveBeenCalledExactlyOnceWith(`${ORIGIN}/r/abc`);
    });

    it('reloads a plain /code that the copy answered with the home page', async () => {
        for (const madeAt of [LOOKUP_FAILS, CODES_OPEN_HOME_PAGE]) {
            const link = page('/abc');
            await phone([madeAt], [link]).activate();
            expect(link.navigate).toHaveBeenCalledExactlyOnceWith(`${ORIGIN}/abc`);
        }
    });

    it('never reloads a link page that works, because it has already counted the click', async () => {
        for (const madeAt of [LINK_PAGES_WORK, CODES_OPEN_HOME_PAGE, ALL_LINKS_WORK]) {
            const pages = ['/r/abc', '/go/abc', '/unlock/abc'].map(path => page(path));
            await phone([madeAt], pages).activate();
            for (const open of pages) expect(open.navigate, `${open.url} from ${new Date(madeAt).toISOString()}`).not.toHaveBeenCalled();
        }
    });

    it('leaves every page of a later copy alone', async () => {
        const pages = ['/', '/dashboard', '/about', '/go/abc'].map(path => page(path));
        await phone([ALL_LINKS_WORK], pages).activate();
        for (const open of pages) expect(open.navigate, open.url).not.toHaveBeenCalled();
    });

    it('goes by the old copy in use when a newer one was still downloading', async () => {
        const link = page('/r/abc');
        await phone([ALL_LINKS_WORK, LOOKUP_FAILS], [link]).activate();
        expect(link.navigate).toHaveBeenCalledOnce();
    });

    it('does not reload a page in the background', async () => {
        const link = page('/r/abc', 'hidden');
        await phone([LOOKUP_FAILS], [link]).activate();
        expect(link.navigate).not.toHaveBeenCalled();
    });

    it('removes the copy at once when no page is using it', async () => {
        const visitor = phone([ALL_LINKS_WORK], []);
        await visitor.activate();
        expect(visitor.copyRemoved()).toBe(true);
    });

    it('keeps the files for a page that is still open, until the next page load', async () => {
        const visitor = phone([ALL_LINKS_WORK], [page('/dashboard')]);
        await visitor.activate();
        expect(visitor.copyKept()).toBe(true);

        const own = `${ORIGIN}/assets/index-AbC123-${ALL_LINKS_WORK}.js`;
        expect(await visitor.request(own)).toBe(`saved: ${own}`);
        expect(await visitor.request(`${ORIGIN}/assets/new.js`)).toBe(`server: ${ORIGIN}/assets/new.js`);

        // Not answered by the worker, so the browser asks the server.
        expect(await visitor.request(`${ORIGIN}/go/abc`, 'navigate')).toBeUndefined();
        expect(visitor.copyRemoved()).toBe(true);
    });

    it('stays out of every other request', async () => {
        const visitor = phone([ALL_LINKS_WORK], [page('/go/abc')]);
        await visitor.activate();
        for (const url of [`${ORIGIN}/api/track`, 'https://example.supabase.co/rest/v1/links', 'https://example.com/assets/photo.png']) {
            expect(await visitor.request(url), url).toBeUndefined();
        }
        expect(visitor.network).not.toHaveBeenCalled();
    });
});
