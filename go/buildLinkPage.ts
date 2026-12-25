import { readFileSync } from 'node:fs';
import path from 'node:path';
import { build, type Plugin, type Rollup } from 'vite';

/**
 * Builds go/ into one file, dist/go.html, with its script inlined: phones
 * open a link after a single download. vercel.json serves it at /go/:code.
 * A server without that rule serves the app there, which also works.
 */
export function linkPage(define: Record<string, string>): Plugin {
    let root = '';
    let mode = '';
    return {
        name: 'gather-link-page',
        apply: 'build',
        configResolved(config) { root = config.root; mode = config.mode; },
        async generateBundle() {
            const result = await build({
                root, mode, define,
                configFile: false,
                logLevel: 'warn',
                publicDir: false,
                build: {
                    write: false,
                    target: 'es2017',
                    lib: { entry: path.join(root, 'go/main.ts'), formats: ['iife'], name: 'gatherLink' },
                },
            });
            const { output } = (Array.isArray(result) ? result[0] : result) as Rollup.RollupOutput;
            if (output.length !== 1) this.error(`The link page must be one script, got ${output.length} files`);
            const script = output[0].code.trim().replace(/<\/(script)/gi, '<\\/$1');
            const page = readFileSync(path.join(root, 'go/page.html'), 'utf8');
            this.emitFile({ type: 'asset', fileName: 'go.html', source: page.replace('<!--script-->', () => `<script>${script}</script>`) });
        },
    };
}
