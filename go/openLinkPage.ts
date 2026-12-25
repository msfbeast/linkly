import { safeNavigationUrl } from '../utils/safeUrl';
import { browserNav, keepReferrer, openDestination, sendClick } from '../utils/openLink';

/**
 * The light page phones get at /go/:code. It opens ordinary links itself and
 * sends every other link (password, dates, click limit, A/B, device or
 * country rules, galleries, widgets, not found, errors) to the app's
 * /unlock/:code page, before counting anything, so a click counts once.
 */

/** The fields of get_public_link this page reads. */
export interface PublicLinkRow {
    id?: string;
    original_url?: string | null;
    type?: string | null;
    requires_password?: boolean | null;
    disabled_at?: unknown;
    expiration_date?: unknown;
    start_date?: unknown;
    max_clicks?: number | null;
    ab_test_config?: { enabled?: boolean } | null;
    smart_redirects?: Record<string, unknown> | null;
    geo_redirects?: Record<string, unknown> | null;
}

const hasRules = (rules?: Record<string, unknown> | null) => !!rules && Object.values(rules).some(Boolean);

/** Where an ordinary link goes, or null when the app must handle it. */
export function plainDestination(link: PublicLinkRow | null | undefined): string | null {
    if (!link?.id || (link.type && link.type !== 'link')) return null;
    if (link.requires_password || link.disabled_at || link.expiration_date || link.start_date || link.max_clicks) return null;
    if (link.ab_test_config?.enabled || hasRules(link.smart_redirects) || hasRules(link.geo_redirects)) return null;
    const url = safeNavigationUrl(link.original_url);
    return url && !url.startsWith('widget:') ? url : null;
}

/** The code in /go/:code, decoded; null when there isn't one. */
export function codeFromPath(pathname: string): string | null {
    const raw = /^\/go\/([^/]+)\/?$/.exec(pathname)?.[1];
    if (!raw) return null;
    try { return decodeURIComponent(raw); } catch { return raw; }
}

const LOOKUP_TIMEOUT_MS = 6000;

/**
 * Looks the link up, trying twice. On another domain the first try carries no
 * custom headers, so the browser skips its permission request (one round trip
 * less). The second is the request the app makes.
 */
export async function lookUp(code: string, baseUrl: string, key: string): Promise<PublicLinkRow | null> {
    const rpc = `${baseUrl}/rest/v1/rpc/get_public_link`;
    const simple = () => fetch(`${rpc}?p_short_code=${encodeURIComponent(code)}&apikey=${encodeURIComponent(key)}`, { signal: timeout() });
    const standard = () => fetch(rpc, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_short_code: code }),
        signal: timeout(),
    });
    const sameOrigin = new URL(baseUrl, window.location.href).origin === window.location.origin;
    for (const request of [sameOrigin ? standard : simple, standard]) {
        try {
            const response = await request();
            if (response.ok) return await response.json();
        } catch { /* offline, blocked or too slow: try again, then let the app explain */ }
    }
    return null;
}

function timeout(): AbortSignal {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);
    return controller.signal;
}

export async function openLinkPage(baseUrl: string | undefined, key: string | undefined, nav = browserNav): Promise<void> {
    const code = codeFromPath(window.location.pathname);
    if (!code) return nav.replace('/');

    const link = baseUrl && key ? await lookUp(code, baseUrl, key) : null;
    const url = plainDestination(link);
    if (!link?.id || !url) {
        keepReferrer();
        return nav.replace(`/unlock/${encodeURIComponent(code)}`);
    }

    const openingApp = openDestination(url, sendClick(link.id, url), nav);

    if (openingApp) document.getElementById('message')!.textContent = 'Opening the app…';
    document.getElementById('address')!.textContent = url;
    (document.getElementById('open') as HTMLAnchorElement).href = url;
    document.getElementById('destination')!.hidden = false;
}
