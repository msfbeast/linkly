import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isHybridAppRoute, isShortCodePath } from '../hybridRoutes';
import missingAsset from '../../api/missing-asset';

// Every route path declared in App.tsx, e.g. '/analytics/:id', '/@:handle', '/dashboard/*'.
const appRoutes = [...readFileSync(join(__dirname, '..', '..', 'App.tsx'), 'utf8').matchAll(/["'](\/[^"'\s]*)["']/g)]
    .map(m => m[1])
    .filter(p => p !== '/' && !p.startsWith('/#') && /^\/[@a-z]/.test(p) && !/\.(png|svg|ico|js)$/.test(p));

const concrete = (route: string) => route.replace(/:[a-zA-Z]+/g, 'x').replace(/\*$/, 'x');

describe('isHybridAppRoute (links.trak.in)', () => {
    it('covers every route in App.tsx (a missing one gets "Link not found" on refresh)', () => {
        expect(appRoutes.length).toBeGreaterThan(20);
        for (const route of appRoutes) expect(isHybridAppRoute(concrete(route)), route).toBe(true);
    });

    it('keeps app routes in the app', () => {
        for (const p of ['/', '/store', '/store/abc', '/team', '/team/settings', '/login', '/open/https%3A%2F%2Fx',
            '/p/handle', '/@handle', '/api/r/x', '/unlock/abc', '/go/abc', '/links', '/bio', '/analytics/abc', '/share/tok']) {
            expect(isHybridAppRoute(p), p).toBe(true);
        }
    });

    it('sends short codes that merely start like an app route to the redirect', () => {
        for (const p of ['/storefront', '/openai', '/teamx', '/aboutus', '/goals', '/logins', '/apix', '/linksx', '/abc123']) {
            expect(isHybridAppRoute(p), p).toBe(false);
        }
    });
});

describe('isShortCodePath', () => {
    it('is one segment with no file extension', () => {
        expect(isShortCodePath('/abc')).toBe(true);
        expect(isShortCodePath('/abc/')).toBe(true);
        expect(isShortCodePath('/')).toBe(false);
        expect(isShortCodePath('/assets/index.js')).toBe(false);
        expect(isShortCodePath('/favicon.ico')).toBe(false);
        expect(isShortCodePath('/a/b')).toBe(false);
    });
});

describe('vercel.json', () => {
    const { rewrites } = JSON.parse(readFileSync(join(__dirname, '..', '..', 'vercel.json'), 'utf8')) as { rewrites: { source: string; destination: string }[] };
    const appPage = rewrites.find(r => r.destination === '/index.html')!;

    it('serves phones the light link page, not the whole app', () => {
        const light = rewrites.findIndex(r => r.source === '/go/:code');
        expect(rewrites[light]?.destination).toBe('/go.html');
        expect(light).toBeLessThan(rewrites.indexOf(appPage)); // first match wins
    });

    it('never answers a missing app file with a page that browsers would keep for a year', () => {
        expect('/assets/index-old.js').not.toMatch(new RegExp(`^${appPage.source}$`));
        expect('/dashboard').toMatch(new RegExp(`^${appPage.source}$`));
        expect(rewrites.find(r => r.source === '/assets/(.*)')?.destination).toBe('/api/missing-asset');

        const answer = missingAsset();
        expect(answer.status).toBe(404);
        expect(answer.headers.get('Cache-Control')).toBe('no-store');
    });
});
