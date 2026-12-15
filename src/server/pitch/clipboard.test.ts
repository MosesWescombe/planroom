import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempRepo } from '../../test/serverHelpers.js';
import { type CommandRunner, copyImage } from './clipboard.js';

/** One command a fake runner was asked to run. */
interface Ran {
    command: string;
    args: readonly string[];
    input?: string;
    env?: Record<string, string>;
}

/** A runner that records each command and fails the ones `missing` names, as a machine without those tools would. */
function fakeRunner(missing: readonly string[] = []): { run: CommandRunner; ran: Ran[] } {
    const ran: Ran[] = [];
    const run: CommandRunner = async (command, args, options = {}) => {
        ran.push({
            command,
            args,
            ...(options.input ? { input: Buffer.from(options.input).toString() } : {}),
            ...(options.env ? { env: options.env } : {})
        });
        if (missing.includes(command)) throw new Error('not installed');
    };
    return { run, ran };
}

/** A PNG file to copy. Its bytes only matter to wl-copy, which reads them on stdin. */
async function pngFile(): Promise<string> {
    const file = join(await tempRepo(), 'card.png');
    await writeFile(file, 'PNG bytes');
    return file;
}

describe('copying a card to the clipboard', () => {
    it('uses osascript on macOS, passing the path as an argument', async () => {
        const file = await pngFile();
        const { run, ran } = fakeRunner();
        expect(await copyImage(file, { platform: 'darwin', env: {}, run })).toEqual({ copied: true, tool: 'osascript' });
        expect(ran).toHaveLength(1);
        expect(ran[0]).toMatchObject({ command: 'osascript' });
        expect(ran[0]?.args.at(-1)).toBe(file);
        expect(ran[0]?.args.join(' ')).toContain('«class PNGf»');
    });

    it('uses xclip on Linux under X11', async () => {
        const file = await pngFile();
        const { run, ran } = fakeRunner();
        expect(await copyImage(file, { platform: 'linux', env: { DISPLAY: ':0' }, run })).toEqual({
            copied: true,
            tool: 'xclip'
        });
        expect(ran).toEqual([{ command: 'xclip', args: ['-selection', 'clipboard', '-t', 'image/png', '-i', file] }]);
    });

    it('uses wl-copy first on Linux under Wayland, with the PNG on stdin', async () => {
        const file = await pngFile();
        const { run, ran } = fakeRunner();
        const result = await copyImage(file, { platform: 'linux', env: { WAYLAND_DISPLAY: 'wayland-0' }, run });
        expect(result).toEqual({ copied: true, tool: 'wl-copy' });
        expect(ran).toEqual([{ command: 'wl-copy', args: ['--type', 'image/png'], input: 'PNG bytes' }]);
    });

    it('falls back to wl-copy on Linux when xclip is not installed', async () => {
        const file = await pngFile();
        const { run, ran } = fakeRunner(['xclip']);
        expect(await copyImage(file, { platform: 'linux', env: {}, run })).toEqual({ copied: true, tool: 'wl-copy' });
        expect(ran.map((item) => item.command)).toEqual(['xclip', 'wl-copy']);
    });

    it('uses PowerShell on Windows, passing the path through the environment', async () => {
        const file = await pngFile();
        const { run, ran } = fakeRunner();
        expect(await copyImage(file, { platform: 'win32', env: {}, run })).toEqual({ copied: true, tool: 'PowerShell' });
        expect(ran[0]).toMatchObject({ command: 'powershell', env: { PLANROOM_PNG: file } });
        expect(ran[0]?.args).toContain('-STA');
        expect(ran[0]?.args.join(' ')).not.toContain(file);
    });

    it('says what it tried when no clipboard tool works, without throwing', async () => {
        const file = await pngFile();
        const { run } = fakeRunner(['xclip', 'wl-copy']);
        expect(await copyImage(file, { platform: 'linux', env: {}, run })).toEqual({
            copied: false,
            problem: 'No clipboard tool worked: tried xclip (not installed), wl-copy (not installed)'
        });
    });
});
