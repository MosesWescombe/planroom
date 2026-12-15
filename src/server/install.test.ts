import { mkdir, readFile, readlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempRepo } from '../test/serverHelpers.js';
import { type ClaudeCli, type InstallTarget, install, uninstall } from './install.js';

/** A package with the five skills and two agents, and a Claude config holding copies from an older install. */
async function setup(): Promise<{ target: InstallTarget; calls: string[][]; claude: ClaudeCli }> {
    const dir = await tempRepo();
    const pkgRoot = join(dir, 'pkg');
    const configDir = join(dir, 'claude');
    await mkdir(join(pkgRoot, 'skills', 'planroom'), { recursive: true });
    await mkdir(join(pkgRoot, 'skills', 'planroom-ask'), { recursive: true });
    await mkdir(join(pkgRoot, 'skills', 'planroom-review'), { recursive: true });
    await mkdir(join(pkgRoot, 'skills', 'planroom-pitch'), { recursive: true });
    await mkdir(join(pkgRoot, 'skills', 'planroom-annotate'), { recursive: true });
    await mkdir(join(pkgRoot, 'agents'), { recursive: true });
    await writeFile(join(pkgRoot, 'skills', 'planroom', 'SKILL.md'), 'new skill');
    await writeFile(join(pkgRoot, 'skills', 'planroom-ask', 'SKILL.md'), 'ask skill');
    await writeFile(join(pkgRoot, 'skills', 'planroom-review', 'SKILL.md'), 'review skill');
    await writeFile(join(pkgRoot, 'skills', 'planroom-pitch', 'SKILL.md'), 'pitch skill');
    await writeFile(join(pkgRoot, 'skills', 'planroom-annotate', 'SKILL.md'), 'annotate skill');
    await writeFile(join(pkgRoot, 'agents', 'planroom-a.md'), 'agent a');
    await writeFile(join(pkgRoot, 'agents', 'planroom-b.md'), 'agent b');
    await mkdir(join(configDir, 'skills', 'planroom'), { recursive: true });
    await writeFile(join(configDir, 'skills', 'planroom', 'SKILL.md'), 'old copy');
    await mkdir(join(configDir, 'agents'), { recursive: true });
    await writeFile(join(configDir, 'agents', 'planroom-a.md'), 'old copy');
    await mkdir(join(configDir, 'skills', 'unrelated'), { recursive: true });
    await writeFile(join(configDir, 'skills', 'unrelated', 'SKILL.md'), 'not ours');
    const calls: string[][] = [];
    const claude: ClaudeCli = (args) => {
        calls.push(args);
        return { status: 0, output: '' };
    };
    return { target: { pkgRoot, configDir, node: '/usr/bin/node' }, calls, claude };
}

describe('planroom install', () => {
    it('links the five skills and the agents over old copies and registers the five user-scope servers', async () => {
        const { target, calls, claude } = await setup();
        install(target, claude);

        expect(await readlink(join(target.configDir, 'skills', 'planroom'))).toBe(join(target.pkgRoot, 'skills', 'planroom'));
        expect(await readFile(join(target.configDir, 'skills', 'planroom', 'SKILL.md'), 'utf8')).toBe('new skill');
        for (const skill of ['planroom-ask', 'planroom-review', 'planroom-pitch', 'planroom-annotate'])
            expect(await readlink(join(target.configDir, 'skills', skill))).toBe(join(target.pkgRoot, 'skills', skill));
        for (const agent of ['planroom-a.md', 'planroom-b.md'])
            expect(await readlink(join(target.configDir, 'agents', agent))).toBe(join(target.pkgRoot, 'agents', agent));
        const cli = join(target.pkgRoot, 'dist', 'cli.js');
        expect(calls).toEqual([
            ['mcp', 'remove', 'planroom', '--scope', 'user'],
            ['mcp', 'add', '--scope', 'user', 'planroom', '--', '/usr/bin/node', cli, 'mcp'],
            ['mcp', 'remove', 'planroom-ask', '--scope', 'user'],
            ['mcp', 'add', '--scope', 'user', 'planroom-ask', '--', '/usr/bin/node', cli, 'mcp', '--ask'],
            ['mcp', 'remove', 'planroom-review', '--scope', 'user'],
            ['mcp', 'add', '--scope', 'user', 'planroom-review', '--', '/usr/bin/node', cli, 'mcp', '--review'],
            ['mcp', 'remove', 'planroom-pitch', '--scope', 'user'],
            ['mcp', 'add', '--scope', 'user', 'planroom-pitch', '--', '/usr/bin/node', cli, 'mcp', '--pitch'],
            ['mcp', 'remove', 'planroom-annotate', '--scope', 'user'],
            ['mcp', 'add', '--scope', 'user', 'planroom-annotate', '--', '/usr/bin/node', cli, 'mcp', '--annotate']
        ]);
    });

    it('reports a failed registration', async () => {
        const { target } = await setup();
        const claude: ClaudeCli = (args) =>
            args[1] === 'add' ? { status: 1, output: 'spawnSync claude ENOENT\n' } : { status: 0, output: '' };
        expect(() => install(target, claude)).toThrow('claude mcp add planroom failed: spawnSync claude ENOENT');
    });

    it('uninstall removes the links and the five servers, and leaves the package, unrelated skills and ~/Planroom alone', async () => {
        const { target, calls, claude } = await setup();
        const library = join(target.configDir, '..', 'home', 'Planroom');
        await mkdir(library, { recursive: true });
        await writeFile(join(library, '2026-12-14 planroom split-app-css.png'), 'PNG');
        install(target, claude);
        uninstall(target, claude);

        await expect(readlink(join(target.configDir, 'skills', 'planroom'))).rejects.toThrow();
        await expect(readlink(join(target.configDir, 'skills', 'planroom-ask'))).rejects.toThrow();
        await expect(readlink(join(target.configDir, 'skills', 'planroom-review'))).rejects.toThrow();
        await expect(readlink(join(target.configDir, 'skills', 'planroom-pitch'))).rejects.toThrow();
        await expect(readlink(join(target.configDir, 'skills', 'planroom-annotate'))).rejects.toThrow();
        expect(await readFile(join(library, '2026-12-14 planroom split-app-css.png'), 'utf8')).toBe('PNG');
        expect(await readFile(join(target.configDir, 'skills', 'unrelated', 'SKILL.md'), 'utf8')).toBe('not ours');
        await expect(readlink(join(target.configDir, 'agents', 'planroom-a.md'))).rejects.toThrow();
        expect(await readFile(join(target.pkgRoot, 'skills', 'planroom', 'SKILL.md'), 'utf8')).toBe('new skill');
        expect(calls.slice(-5)).toEqual([
            ['mcp', 'remove', 'planroom', '--scope', 'user'],
            ['mcp', 'remove', 'planroom-ask', '--scope', 'user'],
            ['mcp', 'remove', 'planroom-review', '--scope', 'user'],
            ['mcp', 'remove', 'planroom-pitch', '--scope', 'user'],
            ['mcp', 'remove', 'planroom-annotate', '--scope', 'user']
        ]);
    });

    it('links every agent the package ships, the page writer among them, and uninstall removes it', async () => {
        const dir = await tempRepo();
        const target = { pkgRoot: join(import.meta.dirname, '..', '..'), configDir: join(dir, 'claude'), node: '/usr/bin/node' };
        const claude: ClaudeCli = () => ({ status: 0, output: '' });
        install(target, claude);
        const writer = join(target.configDir, 'agents', 'planroom-page-writer.md');
        expect(await readlink(writer)).toBe(join(target.pkgRoot, 'agents', 'planroom-page-writer.md'));
        for (const agent of ['planroom-reviewer.md', 'planroom-illustrator.md'])
            expect(await readlink(join(target.configDir, 'agents', agent))).toBe(join(target.pkgRoot, 'agents', agent));
        uninstall(target, claude);
        await expect(readlink(writer)).rejects.toThrow();
    });
});

describe('the shipped skills', () => {
    const skill = (name: string) => readFile(join(import.meta.dirname, '..', '..', 'skills', name, 'SKILL.md'), 'utf8');

    it('the planroom-pitch skill links its card blocks reference, which the package ships', async () => {
        expect(await skill('planroom-pitch')).toContain('(references/card-blocks.md)');
        const reference = join(import.meta.dirname, '..', '..', 'skills', 'planroom-pitch', 'references', 'card-blocks.md');
        expect(await readFile(reference, 'utf8')).toMatch(/^<!-- Generated by `pnpm generate:blocks-doc`/);
    });

    it('the planroom and planroom-ask skills start a pitch when pitchCard is set, and say so when it is off', async () => {
        for (const name of ['planroom', 'planroom-ask']) {
            const text = await skill(name);
            expect(text).toContain('`pitchCard: true`');
            expect(text).toContain('planroom-pitch');
            expect(text).toMatch(/tools are missing, tell the user the pitch card\s+server is off/);
        }
    });
});
