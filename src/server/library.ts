import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { basename, join } from 'node:path';
import { z } from 'zod';
import { pitchCard, pitchSource } from '../shared/pitch.js';
import { isErrno, readIfExists, writeAtomic } from './fsutil.js';

/** The folder in the home folder where finished cards and copies of accepted plans are kept. */
export const LIBRARY_FOLDER = 'Planroom';

/** The extension of a card's saved source, beside its PNG. */
const SOURCE_EXTENSION = '.pitch.json';

/** The folder inside a plan's own folder that holds Planroom's records, left out of a plan's copy. */
const RECORDS_FOLDER = '.planroom';

/**
 * A card's saved source, beside its PNG: the card and where it came from, so an agent can reopen and change it. The
 * repo is the repo's folder; reopening in that repo brings back the card's comments.
 */
export const cardSource = z.object({
    planroom: z.literal('pitch-card'),
    version: z.literal(1),
    repo: z.string().min(1),
    pitchId: z.string().min(1),
    filedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    card: pitchCard,
    from: pitchSource.optional()
});
export type CardSource = z.infer<typeof cardSource>;
export type CardSourceInput = z.input<typeof cardSource>;

/** A day as `YYYY-MM-DD` in local time, the way the library dates its items. */
export function localDate(date: Date): string {
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The name of an item in the library: the day it was first filed, the repo folder's name and a short title, such as
 * `2026-12-14 planroom split-app-css`, so two repos with one change name never clash. `filedOn` is the first day,
 * kept by the session, so a later export or accept replaces the same name; with none yet, it is `now`.
 */
export function itemName(filedOn: string | null, now: Date, repoRoot: string, slug: string): string {
    return `${filedOn ?? localDate(now)} ${basename(repoRoot)} ${slug}`;
}

/** How the library writes a file so a crash never leaves half of it; tests inject a crash. */
export type AtomicWrite = (file: string, contents: string | Uint8Array) => Promise<void>;

/**
 * `~/Planroom/` (Repository): the one visible folder where finished cards and copies of accepted plans are kept, all
 * at its top level. It owns every path under the folder, creates the folder when first needed, and replaces an item
 * of the same name rather than keeping versions. Every write goes to a hidden temp file or folder first and is
 * renamed into place, so a crash leaves the earlier item or none, never half of one.
 */
export class Library {
    /** The library folder. */
    readonly dir: string;

    /** `home` is the home folder, injected so tests never touch the real one. */
    constructor(
        home: string,
        private readonly write: AtomicWrite = writeAtomic
    ) {
        this.dir = join(home, LIBRARY_FOLDER);
    }

    /** File a card: its PNG and, beside it, its source, both under `name`. Returns both paths. */
    async fileCard(name: string, png: Uint8Array, source: CardSourceInput): Promise<{ png: string; source: string }> {
        const parsed = cardSource.parse(source);
        await fs.mkdir(this.dir, { recursive: true });
        const paths = { png: this.cardPng(name), source: join(this.dir, `${name}${SOURCE_EXTENSION}`) };
        await this.write(paths.png, png);
        await this.write(paths.source, `${JSON.stringify(parsed, null, 2)}\n`);
        return paths;
    }

    /** The path a card's PNG is filed at. */
    cardPng(name: string): string {
        return join(this.dir, `${name}.png`);
    }

    /**
     * Read a filed card's source by its name in the library, given with or without `.png` or the source's extension.
     * Throws when there is no such card or its source cannot be read as one.
     */
    async readCard(name: string): Promise<CardSource> {
        const bare = [SOURCE_EXTENSION, '.png'].reduce(
            (trimmed, extension) => (trimmed.endsWith(extension) ? trimmed.slice(0, -extension.length) : trimmed),
            name.trim()
        );
        if (bare !== basename(bare) || bare.startsWith('.')) throw new Error(`${name} is not a card's name in ~/Planroom`);
        const raw = await readIfExists(join(this.dir, `${bare}${SOURCE_EXTENSION}`));
        if (raw === undefined) throw new Error(`~/Planroom has no card named ${bare}`);
        const parsed = cardSource.safeParse(JSON.parse(raw));
        if (!parsed.success) throw new Error(`The source of ${bare} in ~/Planroom is not a pitch card: ${parsed.error.message}`);
        return parsed.data;
    }

    /**
     * The day the card `slug` from the repo at `repoRoot` was first filed, if the library holds it. The quick path has no
     * session to keep that day, so it looks here, and filing the card again replaces it rather than adding a second.
     */
    async filedOn(repoRoot: string, slug: string): Promise<string | undefined> {
        const suffix = ` ${basename(repoRoot)} ${slug}${SOURCE_EXTENSION}`;
        let names: string[];
        try {
            names = await fs.readdir(this.dir);
        } catch (error) {
            if (isErrno(error, 'ENOENT')) return undefined;
            throw error;
        }
        const filed = names.sort().find((name) => /^\d{4}-\d{2}-\d{2} /.test(name) && name.slice(10) === suffix);
        return filed?.slice(0, 10);
    }

    /**
     * Copy an accepted plan into a folder named `name`: every file in the plan's folder but Planroom's own records, and
     * the write-up as `write-up.html` when one was saved. Replaces an earlier copy. Returns the folder's path.
     */
    async copyPlan(name: string, planDir: string, writeUpHtml: string | undefined): Promise<string> {
        await fs.mkdir(this.dir, { recursive: true });
        const target = join(this.dir, name);
        const staging = join(this.dir, `.${name}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
        try {
            await fs.cp(planDir, staging, {
                recursive: true,
                filter: (source) => basename(source) !== RECORDS_FOLDER
            });
            if (writeUpHtml !== undefined) await this.write(join(staging, 'write-up.html'), writeUpHtml);
            await replaceFolder(staging, target);
        } finally {
            await fs.rm(staging, { recursive: true, force: true });
        }
        return target;
    }
}

/**
 * Swap a finished folder into place. A folder cannot be renamed over a full one, so the old copy moves aside first: a
 * crash between the two renames leaves no copy, never half of one.
 */
async function replaceFolder(finished: string, target: string): Promise<void> {
    const aside = `${finished}.old`;
    let moved = false;
    try {
        await fs.rename(target, aside);
        moved = true;
    } catch (error) {
        if (!isErrno(error, 'ENOENT')) throw error;
    }
    await fs.rename(finished, target);
    if (moved) await fs.rm(aside, { recursive: true, force: true });
}
