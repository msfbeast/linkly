export const config = { runtime: 'edge' };

/**
 * Answers for files under /assets/ that no longer exist (vercel.json sends
 * them here). vercel.json lets browsers keep everything under /assets/ for a
 * year, and that would include a plain 404: after a rollback brings the file
 * back, those phones would still treat it as missing.
 */
export default function handler(): Response {
    return new Response('Not found', {
        status: 404,
        headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' },
    });
}
