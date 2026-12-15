import { execFile } from 'node:child_process';
import { cp, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { exampleCard } from '../../shared/pitchCatalog.js';
import { pngWidth } from '../../test/pitchCards.js';
import { onCleanup, tempRepo } from '../../test/serverHelpers.js';

const run = promisify(execFile);
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

/**
 * The package as npm publishes it, unpacked: a copy of `package.json` and every non-`dist` entry of its `files`, the
 * CLI built into that copy's `dist`, then `npm pack` and `tar`. Only what `files` names survives the pack, so a `.wasm`
 * or font the CLI needs but `files` leaves out is missing here too.
 */
async function packedPackage(): Promise<string> {
    const dir = await tempRepo();
    const copy = join(dir, 'copy');
    await mkdir(copy);
    const manifest = z
        .object({ files: z.array(z.string()) })
        .parse(JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf8')));
    await cp(join(repoRoot, 'package.json'), join(copy, 'package.json'));
    for (const entry of manifest.files.filter((entry) => !entry.startsWith('!') && !entry.startsWith('dist')))
        await cp(join(repoRoot, entry), join(copy, entry), { recursive: true });
    const vite = join(repoRoot, 'node_modules', '.bin', 'vite');
    await run(vite, ['build', '--config', join(repoRoot, 'vite.cli.config.mts'), '--outDir', join(copy, 'dist')], {
        cwd: repoRoot
    });
    const { stdout } = await run('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', dir], { cwd: copy });
    const [packed] = z.array(z.object({ filename: z.string() })).parse(JSON.parse(stdout));
    await run('tar', ['-xzf', join(dir, packed?.filename ?? ''), '-C', dir]);
    return join(dir, 'package');
}

describe('the packed package', () => {
    it('draws and files a card from the packed files alone, with no node_modules', { timeout: 120_000 }, async () => {
        const pkg = await packedPackage();
        const work = await tempRepo();
        // No PATH: no clipboard tool or browser can run, so the quick path files the card and reports it was not copied.
        const transport = new StdioClientTransport({
            command: process.execPath,
            args: [join(pkg, 'dist', 'cli.js'), 'mcp', '--pitch', '--dir', work],
            env: { HOME: work, PATH: '/nonexistent' },
            cwd: work
        });
        const client = new Client({ name: 'pack-test', version: '0' });
        await client.connect(transport);
        onCleanup(() => client.close());

        const result = await client.callTool({
            name: 'planroom_pitch',
            arguments: { pitchId: 'split-app-css', card: exampleCard, quick: true }
        });
        const [content] = z.array(z.object({ type: z.literal('text'), text: z.string() })).parse(result.content);
        expect(result.isError, content?.text).toBeFalsy();
        const body = z.object({ file: z.string(), copied: z.boolean() }).parse(JSON.parse(content?.text ?? ''));
        expect(body.copied).toBe(false);
        expect(body.file.startsWith(join(work, 'Planroom'))).toBe(true);
        expect(pngWidth(new Uint8Array(await readFile(body.file)))).toBe(1920);
    });
});
