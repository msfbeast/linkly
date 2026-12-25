import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { codeFromPath, openLinkPage, plainDestination, type PublicLinkRow } from '../openLinkPage';

const DB = 'https://db.example.com';
const plain: PublicLinkRow = { id: 'link-1', type: 'link', original_url: 'https://shop.example.com/p', smart_redirects: {}, max_clicks: null };
const nav = { replace: vi.fn(), assign: vi.fn() };
const fetchMock = vi.fn();
const found = (link: PublicLinkRow | null) => ({ ok: true, status: 200, json: async () => link });
const clicks = () => fetchMock.mock.calls.filter(([url]) => url === '/api/track').length;

beforeEach(() => {
    nav.replace.mockReset(); fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    window.history.replaceState(null, '', '/go/oppo%20find%20x8');
    document.body.innerHTML = '<h1 id="message"></h1><div id="destination" hidden><p id="address"></p><a id="open"></a></div>';
});
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

describe('plainDestination', () => {
    it('opens ordinary links', () => {
        expect(plainDestination(plain)).toBe('https://shop.example.com/p');
        expect(plainDestination({ ...plain, type: null })).toBe('https://shop.example.com/p');
    });

    it.each<[string, PublicLinkRow | null]>([
        ['not found', null],
        ['password', { ...plain, requires_password: true }],
        ['taken down', { ...plain, disabled_at: '2026-01-01' }],
        ['end date', { ...plain, expiration_date: 1 }],
        ['start date', { ...plain, start_date: 1 }],
        ['click limit', { ...plain, max_clicks: 5 }],
        ['A/B test', { ...plain, ab_test_config: { enabled: true } }],
        ['device rule', { ...plain, smart_redirects: { ios: 'https://x.example.com' } }],
        ['country rule', { ...plain, geo_redirects: { IN: 'https://x.example.com' } }],
        ['gallery', { ...plain, type: 'gallery' }],
        ['widget', { ...plain, original_url: 'Widget://music' }],
        ['script address', { ...plain, original_url: 'javascript:alert(1)' }],
        ['no address', { ...plain, original_url: '' }],
    ])('leaves the rest to the app: %s', (_name, link) => {
        expect(plainDestination(link)).toBeNull();
    });
});

it('reads the code from the path', () => {
    expect(codeFromPath('/go/oppo%20find%20x8')).toBe('oppo find x8');
    expect(codeFromPath('/go/bad%')).toBe('bad%');
    expect(codeFromPath('/go/')).toBeNull();
});

describe('openLinkPage', () => {
    it('counts the click and opens the link', async () => {
        fetchMock.mockResolvedValue(found(plain));
        await openLinkPage(DB, 'key', nav);
        await vi.waitFor(() => expect(nav.replace.mock.calls).toEqual([['https://shop.example.com/p']]));
        expect(clicks()).toBe(1);
        expect(fetchMock.mock.calls[0]).toEqual([`${DB}/rest/v1/rpc/get_public_link?p_short_code=oppo%20find%20x8&apikey=key`, expect.not.objectContaining({ headers: expect.anything() })]);
    });

    it("falls back to the app's own request when the simple one is refused", async () => {
        fetchMock.mockResolvedValueOnce({ ok: false, status: 404 }).mockResolvedValue(found(plain));
        await openLinkPage(DB, 'key', nav);
        expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'POST', headers: { apikey: 'key' } });
        await vi.waitFor(() => expect(nav.replace).toHaveBeenCalledWith('https://shop.example.com/p'));
    });

    it('uses that request first when the database is on the same domain', async () => {
        fetchMock.mockResolvedValue(found(plain));
        await openLinkPage(window.location.origin, 'key', nav);
        expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST' });
    });

    it.each<[string, () => void, string | undefined]>([
        ['a protected link', () => fetchMock.mockResolvedValue(found({ ...plain, requires_password: true })), DB],
        ['a missing link', () => fetchMock.mockResolvedValue(found(null)), DB],
        ['a failed lookup', () => fetchMock.mockRejectedValue(new Error('offline')), DB],
        ['missing settings', () => {}, undefined],
    ])('hands %s to the app without counting it', async (_name, arrange, db) => {
        arrange();
        await openLinkPage(db, 'key', nav);
        expect(nav.replace.mock.calls).toEqual([['/unlock/oppo%20find%20x8']]);
        expect(clicks()).toBe(0);
    });
});
