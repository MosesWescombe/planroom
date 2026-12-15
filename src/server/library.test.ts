import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mockupCard } from '../test/pitchCards.js';
import { tempRepo } from '../test/serverHelpers.js';
import { tempPathFor } from './fsutil.js';
import { type CardSourceInput, itemName, Library, localDate } from './library.js';

const DAY = new Date(2026, 11, 14, 9, 30);
const png = (tag: string) => new Uint8Array(Buffer.from(`PNG ${tag}`));

/** A card's source for a pitch in `repo`. */
function source(repo: string, pitchId = 'split-app-css'): CardSourceInput {
    return { planroom: 'pitch-card', version: 1, repo, pitchId, filedOn: '2026-12-14', card: mockupCard('brief') };
}

/** The names visible in the library folder, hidden temp files left out. */
async function visible(library: Library): Promise<string[]> {
    return (await readdir(library.dir)).filter((name) => !name.startsWith('.')).sort();
}

describe('the ~/Planroom library', () => {
    it('names an item from the day, the repo folder and a short title', () => {
        expect(localDate(DAY)).toBe('2026-12-14');
        expect(itemName(null, DAY, '/work/planroom', 'split-app-css')).toBe('2026-12-14 planroom split-app-css');
    });

    it('keeps the first day in the name, so a later export replaces the same item', () => {
        const later = new Date(2026, 11, 20);
        expect(itemName('2026-12-14', later, '/work/planroom', 'split-app-css')).toBe('2026-12-14 planroom split-app-css');
    });

    it('creates the folder on the first export and files the PNG with its source beside it', async () => {
        const library = new Library(await tempRepo());
        const name = itemName(null, DAY, '/work/planroom', 'split-app-css');
        const paths = await library.fileCard(name, png('one'), source('/work/planroom'));
        expect(await visible(library)).toEqual([
            '2026-12-14 planroom split-app-css.pitch.json',
            '2026-12-14 planroom split-app-css.png'
        ]);
        expect(await readFile(paths.png, 'utf8')).toBe('PNG one');
        expect(await library.readCard(`${name}.png`)).toMatchObject({ repo: '/work/planroom', pitchId: 'split-app-css' });
    });

    it('replaces a card exported again rather than keeping versions', async () => {
        const library = new Library(await tempRepo());
        const name = itemName(null, DAY, '/work/planroom', 'split-app-css');
        await library.fileCard(name, png('one'), source('/work/planroom'));
        const changed = { ...source('/work/planroom'), card: { ...mockupCard('brief'), title: 'Split app.css by folder' } };
        await library.fileCard(name, png('two'), changed);
        expect(await visible(library)).toHaveLength(2);
        expect(await readFile(library.cardPng(name), 'utf8')).toBe('PNG two');
        expect((await library.readCard(name)).card.title).toBe('Split app.css by folder');
    });

    it('keeps two repos with one change name apart', async () => {
        const library = new Library(await tempRepo());
        for (const repo of ['/work/planroom', '/work/scopious-platform'])
            await library.fileCard(itemName(null, DAY, repo, 'add-audit-log'), png(repo), source(repo, 'add-audit-log'));
        expect(await visible(library)).toEqual([
            '2026-12-14 planroom add-audit-log.pitch.json',
            '2026-12-14 planroom add-audit-log.png',
            '2026-12-14 scopious-platform add-audit-log.pitch.json',
            '2026-12-14 scopious-platform add-audit-log.png'
        ]);
    });

    it('leaves the earlier card whole when a crash stops an export partway', async () => {
        const home = await tempRepo();
        const name = itemName(null, DAY, '/work/planroom', 'split-app-css');
        await new Library(home).fileCard(name, png('one'), source('/work/planroom'));
        // The crash: half the new bytes reach the temp file, then the process dies before the rename.
        const crashing = new Library(home, async (file, contents) => {
            await writeFile(tempPathFor(file), typeof contents === 'string' ? contents.slice(0, 3) : contents.slice(0, 3));
            throw new Error('killed');
        });
        await expect(crashing.fileCard(name, png('two'), source('/work/planroom'))).rejects.toThrow('killed');
        expect(await readFile(crashing.cardPng(name), 'utf8')).toBe('PNG one');
        expect(await visible(crashing)).toHaveLength(2);
    });

    it('refuses to read a card it does not hold, or a name outside the folder', async () => {
        const library = new Library(await tempRepo());
        await expect(library.readCard('2026-12-14 planroom nothing')).rejects.toThrow('~/Planroom has no card named');
        await expect(library.readCard('../secrets')).rejects.toThrow('not a card');
    });
});

describe('copying an accepted plan', () => {
    /** A plan folder with Planroom's records inside, as `openspec/changes/<id>/` or a Markdown plan's folder. */
    async function planFolder(files: Record<string, string>): Promise<string> {
        const dir = join(await tempRepo(), 'plan');
        for (const [path, text] of Object.entries({ ...files, '.planroom/state.json': '{}' })) {
            await mkdir(join(dir, path, '..'), { recursive: true });
            await writeFile(join(dir, path), text);
        }
        return dir;
    }

    /** Every file in a folder, as paths relative to it. */
    async function filesIn(dir: string): Promise<string[]> {
        return (await readdir(dir, { recursive: true, withFileTypes: true }))
            .filter((entry) => entry.isFile())
            .map((entry) => join(entry.parentPath.slice(dir.length + 1), entry.name))
            .sort();
    }

    it('copies an OpenSpec change and its write-up, without Planroom records', async () => {
        const library = new Library(await tempRepo());
        const plan = await planFolder({
            'proposal.md': '# Why',
            'design.md': '# Design',
            'tasks.md': '- [ ] 1.1',
            'specs/api/spec.md': '## ADDED'
        });
        const copy = await library.copyPlan('2026-12-14 planroom add-api-rate-limiting', plan, '<html>write-up</html>');
        expect(await filesIn(copy)).toEqual(['design.md', 'proposal.md', 'specs/api/spec.md', 'tasks.md', 'write-up.html']);
        expect(await readFile(join(copy, 'write-up.html'), 'utf8')).toBe('<html>write-up</html>');
    });

    it('copies a Markdown plan, and makes no write-up when none was saved', async () => {
        const library = new Library(await tempRepo());
        const plan = await planFolder({ 'fix-alarm-dedup.md': '# Plan' });
        const copy = await library.copyPlan('2026-12-14 planroom fix-alarm-dedup', plan, undefined);
        expect(await filesIn(copy)).toEqual(['fix-alarm-dedup.md']);
    });

    it('replaces the copy when a plan is accepted again', async () => {
        const library = new Library(await tempRepo());
        const name = '2026-12-14 planroom add-api-rate-limiting';
        await library.copyPlan(name, await planFolder({ 'proposal.md': 'one', 'old.md': 'gone later' }), '<html>1</html>');
        const copy = await library.copyPlan(name, await planFolder({ 'proposal.md': 'two' }), '<html>2</html>');
        expect(await filesIn(copy)).toEqual(['proposal.md', 'write-up.html']);
        expect(await readFile(join(copy, 'proposal.md'), 'utf8')).toBe('two');
        expect(await visible(library)).toEqual([name]);
    });
});
