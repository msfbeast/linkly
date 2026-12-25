import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_FALLBACK_MS, MAX_CLICK_WAIT_MS, keepReferrer, openDestination, sendClick } from '../openLink';

const WEB = 'https://shop.example.com/p?a=1';
const AMAZON = 'https://www.amazon.in/dp/B0TEST?tag=mine-21';
const nav = { replace: vi.fn(), assign: vi.fn() };
const as = (userAgent: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);

beforeEach(() => { vi.useFakeTimers(); nav.replace.mockReset(); nav.assign.mockReset(); as('Mozilla/5.0 (Linux; Android 14) Mobile'); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('openDestination', () => {
    it('leaves for the website once the click is stored, and only once', async () => {
        let stored = () => {};
        expect(openDestination(WEB, new Promise<void>(r => { stored = r; }), nav)).toBe(false);
        await vi.advanceTimersByTimeAsync(100);
        expect(nav.replace).not.toHaveBeenCalled();
        stored();
        await vi.advanceTimersByTimeAsync(MAX_CLICK_WAIT_MS * 2);
        expect(nav.replace.mock.calls).toEqual([[WEB]]);
    });

    it('never waits longer than the limit for the click', async () => {
        openDestination(WEB, new Promise(() => {}), nav);
        await vi.advanceTimersByTimeAsync(MAX_CLICK_WAIT_MS - 1);
        expect(nav.replace).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(nav.replace.mock.calls).toEqual([[WEB]]);
    });

    it('opens the Android app straight away with the affiliate tag, then falls back to the website', async () => {
        expect(openDestination(AMAZON, Promise.resolve(), nav)).toBe(true);
        expect(nav.replace.mock.calls[0][0]).toMatch(/^intent:\/\/www\.amazon\.in\/dp\/B0TEST\?tag=mine-21#Intent;/);
        await vi.advanceTimersByTimeAsync(APP_FALLBACK_MS);
        expect(nav.replace.mock.calls[1]).toEqual([AMAZON]);
    });

    it('does not load the website behind an app that opened', async () => {
        as('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile');
        openDestination(AMAZON, Promise.resolve(), nav);
        expect(nav.assign).toHaveBeenCalledTimes(1);
        window.dispatchEvent(new Event('pagehide'));
        await vi.advanceTimersByTimeAsync(APP_FALLBACK_MS * 2);
        expect(nav.replace).not.toHaveBeenCalled();
    });
});

describe('sendClick', () => {
    it('retries once with the same id, so one visit counts once', async () => {
        const fetchMock = vi.fn().mockRejectedValueOnce(new Error('page is leaving')).mockResolvedValueOnce({ ok: true, status: 200 });
        vi.stubGlobal('fetch', fetchMock);
        await sendClick('link-1', WEB);
        const [first, second] = fetchMock.mock.calls.map(call => JSON.parse(call[1].body));
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(first).toMatchObject({ linkId: 'link-1', destinationUrl: WEB });
        expect(first.eventId).toBeTruthy();
        expect(second.eventId).toBe(first.eventId);
    });

    it('reports where the visitor came from, even after our own /go page passed them on', async () => {
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
        vi.stubGlobal('fetch', fetchMock);
        const referrer = vi.spyOn(document, 'referrer', 'get').mockReturnValue('https://l.instagram.com/');
        keepReferrer();
        referrer.mockReturnValue(`${window.location.origin}/go/abc`);
        await sendClick('link-1');
        expect(JSON.parse(fetchMock.mock.calls[0][1].body).referrer).toBe('https://l.instagram.com/');
    });

    it('does not retry a refused click', async () => {
        const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 404 });
        vi.stubGlobal('fetch', fetchMock);
        await sendClick('link-1');
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});
