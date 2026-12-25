import { detectDeviceModel } from '../services/userAgentParser';
import { getAppDeepLink } from './appDeepLinking';
import { safeNavigationUrl } from './safeUrl';

/**
 * Counting a click and handing the visitor to the destination. Shared by the
 * light /go page (go/) and the app's link page (pages/Redirect.tsx), so the
 * two can't drift apart. Keep it free of React and Supabase: the light page
 * inlines everything it imports.
 */

const REFERRER_KEY = 'gather_link_referrer';

/** Before the light page hands a link to the app: keep where the visitor came from. */
export function keepReferrer(): void {
    try { sessionStorage.setItem(REFERRER_KEY, document.referrer); } catch { /* storage blocked */ }
}

/** Where the visitor came from, not our own /go page that passed them on. */
function originalReferrer(): string {
    const referrer = document.referrer || '';
    if (!referrer.startsWith(`${window.location.origin}/go/`)) return referrer;
    try { return sessionStorage.getItem(REFERRER_KEY) || ''; } catch { return ''; }
}

/**
 * Browser details for analytics. The IP, location and visitor IDs are
 * worked out server-side by /api/track from the request itself.
 */
function browserDetails() {
    const ua = navigator.userAgent || '';
    return {
        userAgent: ua,
        referrer: originalReferrer(),
        screenWidth: window.screen?.width,
        screenHeight: window.screen?.height,
        colorDepth: window.screen?.colorDepth,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        language: navigator.language,
        platform: navigator.platform,
        cookiesEnabled: navigator.cookieEnabled,
        doNotTrack: navigator.doNotTrack === '1',
        deviceModel: detectDeviceModel(ua), // Detailed device model (e.g. iPhone 15)
    };
}

/**
 * Records a click through /api/track (same origin), retrying once.
 * Clicks are only ever written server-side: the database no longer
 * accepts click rows from browsers, which let anyone inflate counts.
 * If both attempts fail the click goes uncounted. Never rejects.
 */
export async function sendClick(linkId: string, destinationUrl?: string): Promise<void> {
    // Same id on both attempts. On phones the redirect right after this
    // often makes the first (keepalive) request look failed although it
    // reached the server; the retry then counted the click a second time
    // (~1 in 5 mobile clicks). The server stores an id only once.
    const eventId = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : undefined;
    const body = JSON.stringify({ linkId, eventId, destinationUrl, ...browserDetails() });
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const response = await fetch('/api/track', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                keepalive: true,
                body,
            });
            // 4xx (bad link id, unknown link) won't succeed on retry.
            if (response.ok || (response.status >= 400 && response.status < 500)) return;
        } catch {
            // network error: retry once
        }
    }
    console.warn('[Click Tracking] /api/track unavailable; click not recorded');
}

/** How long an ordinary link waits for its click to be stored. */
export const MAX_CLICK_WAIT_MS = 800;
/** How long to wait for an app to open before using the website. */
export const APP_FALLBACK_MS = 2500;

/** The two ways to leave the page. Tests replace them. */
export const browserNav = {
    replace: (url: string) => window.location.replace(url),
    assign: (url: string) => { window.location.href = url; },
};

/**
 * Sends the visitor to a destination already checked with safeNavigationUrl:
 * into its app when there is one, otherwise to the website as soon as the
 * click is stored (or after MAX_CLICK_WAIT_MS). Returns whether it's trying
 * an app.
 */
export function openDestination(url: string, clickSent: Promise<unknown>, nav = browserNav): boolean {
    const appUrl = safeNavigationUrl(getAppDeepLink(url, navigator.userAgent));

    if (!appUrl) {
        let left = false;
        const leave = () => {
            if (left) return;
            left = true;
            clearTimeout(timer);
            nav.replace(url);
        };
        const timer = setTimeout(leave, MAX_CLICK_WAIT_MS);
        clickSent.then(leave, leave);
        return false;
    }

    // For Intent URIs (Android), replace() keeps this page out of the history.
    if (appUrl.startsWith('intent://')) nav.replace(appUrl);
    else nav.assign(appUrl);

    // Fallback to web URL ONLY if the app didn't open.
    // If the app opens, the page is backgrounded: cancel the fallback so
    // returning users aren't redirected a second time (double-fires clicks
    // and can clobber affiliate attribution).
    const fallbackTimer = setTimeout(() => nav.replace(url), APP_FALLBACK_MS);
    const cleanup = () => {
        clearTimeout(fallbackTimer);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        window.removeEventListener('pagehide', cleanup);
        window.removeEventListener('blur', cleanup);
    };
    const onVisibilityChange = () => { if (document.hidden) cleanup(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', cleanup);
    window.addEventListener('blur', cleanup);
    return true;
}
