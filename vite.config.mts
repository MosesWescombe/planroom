import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));
const { version }: { version: string } = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));

export default defineConfig({
    root: `${root}src/ui`,
    base: './',
    plugins: [react({ jsxRuntime: 'automatic' })],
    // The page's own version, compared with its server's so a page and server from different builds say so.
    define: { __PLANROOM_VERSION__: JSON.stringify(version) },
    build: {
        outDir: `${root}dist/ui`,
        emptyOutDir: true,
        sourcemap: true,
        // Mermaid's lazy chunks are large by nature; only a `mermaid` block ever loads them.
        chunkSizeWarningLimit: 1600
    },
    test: {
        root,
        setupFiles: ['src/test/setup.ts'],
        testTimeout: 20000,
        projects: [
            { extends: true, test: { name: 'node', include: ['src/{server,shared}/**/*.test.ts'], environment: 'node' } },
            { extends: true, test: { name: 'ui', include: ['src/ui/**/*.test.{ts,tsx}'], environment: 'jsdom' } }
        ]
    }
});
