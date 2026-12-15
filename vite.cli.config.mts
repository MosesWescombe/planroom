import { copyFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));

/**
 * Copies resvg's WebAssembly beside `cli.js` in the build's output folder, where the pitch card drawer loads it from.
 * Follows `--outDir`, so the pack test can build a copy of the package elsewhere.
 */
function resvgWasm(): Plugin {
    return {
        name: 'planroom-resvg-wasm',
        writeBundle(options) {
            const wasm = createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm');
            copyFileSync(wasm, join(options.dir ?? `${root}dist`, 'resvg.wasm'));
        }
    };
}

/**
 * Bundles the `planroom` command, server and all, into one dependency-free `dist/cli.js` beside the built page, with
 * resvg's `.wasm` beside it. The fonts cards use ship in `assets/fonts/`.
 */
export default defineConfig({
    logLevel: 'warn',
    ssr: { noExternal: true, target: 'node' },
    plugins: [resvgWasm()],
    build: {
        ssr: `${root}src/cli.ts`,
        outDir: `${root}dist`,
        emptyOutDir: false,
        target: 'node24',
        rolldownOptions: {
            output: { entryFileNames: 'cli.js', banner: '#!/usr/bin/env node' }
        }
    }
});
