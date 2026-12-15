import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { isErrno } from '../fsutil.js';

/** Runs a command to its exit, feeding `input` on stdin; rejects when it cannot start, times out or exits non-zero. */
export type CommandRunner = (
    command: string,
    args: readonly string[],
    options?: { input?: Uint8Array; env?: Record<string, string> }
) => Promise<void>;

/** One way to put a PNG on the clipboard: an adapter over one operating system's clipboard tool. */
export interface ClipboardAdapter {
    /** The tool it runs, named when it fails. */
    readonly tool: string;
    copy(file: string, run: CommandRunner): Promise<void>;
}

/** macOS: AppleScript reads the file as PNG data. The path goes in as an argument, so it needs no quoting. */
const MAC: ClipboardAdapter = {
    tool: 'osascript',
    copy: (file, run) =>
        run('osascript', [
            '-e',
            'on run argv',
            '-e',
            'set the clipboard to (read (POSIX file (item 1 of argv)) as «class PNGf»)',
            '-e',
            'end run',
            file
        ])
};

/** Linux on X11. xclip forks to serve the clipboard, so the command itself returns at once. */
const XCLIP: ClipboardAdapter = {
    tool: 'xclip',
    copy: (file, run) => run('xclip', ['-selection', 'clipboard', '-t', 'image/png', '-i', file])
};

/** Linux on Wayland. wl-copy reads the image on stdin, then forks to serve it. */
const WL_COPY: ClipboardAdapter = {
    tool: 'wl-copy',
    copy: async (file, run) => run('wl-copy', ['--type', 'image/png'], { input: await readFile(file) })
};

/** Windows: PowerShell's Windows Forms clipboard. The path goes in through the environment, so it needs no quoting. */
const WINDOWS: ClipboardAdapter = {
    tool: 'PowerShell',
    copy: (file, run) =>
        run(
            'powershell',
            [
                '-NoProfile',
                '-NonInteractive',
                '-STA',
                '-Command',
                'Add-Type -AssemblyName System.Windows.Forms, System.Drawing; ' +
                    '[System.Windows.Forms.Clipboard]::SetImage([System.Drawing.Image]::FromFile($env:PLANROOM_PNG))'
            ],
            { env: { PLANROOM_PNG: file } }
        )
};

/** The adapters to try on `platform`, in order. On Linux, the one for the running display server goes first. */
export function adaptersFor(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): ClipboardAdapter[] {
    if (platform === 'darwin') return [MAC];
    if (platform === 'win32') return [WINDOWS];
    return env.WAYLAND_DISPLAY ? [WL_COPY, XCLIP] : [XCLIP, WL_COPY];
}

/** How long a clipboard tool gets before it counts as failed. */
const COPY_TIMEOUT_MS = 10_000;

/** Runs a command with no output reaching stdout, which is the MCP stream. */
export const runCommand: CommandRunner = (command, args, options = {}) =>
    new Promise((resolve, reject) => {
        const child = spawn(command, args, {
            stdio: [options.input ? 'pipe' : 'ignore', 'ignore', 'pipe'],
            env: { ...process.env, ...options.env },
            timeout: COPY_TIMEOUT_MS,
            windowsHide: true
        });
        let stderr = '';
        child.stderr?.on('data', (chunk: Buffer) => {
            stderr = (stderr + chunk.toString()).slice(-2000);
        });
        child.stdin?.on('error', () => undefined);
        child.once('error', (error) => reject(isErrno(error, 'ENOENT') ? new Error('not installed') : error));
        // `exit`, not `close`: a tool that forks to serve the clipboard keeps the stderr pipe open after it exits.
        child.once('exit', (code, signal) => {
            child.stderr?.destroy();
            if (code === 0) resolve();
            else reject(new Error(stderr.trim() || (signal ? `stopped by ${signal}` : `exited with ${code}`)));
        });
        if (options.input) child.stdin?.end(options.input);
    });

/** Whether the PNG reached the clipboard, and through which tool, or why not. */
export type CopyResult = { copied: true; tool: string } | { copied: false; problem: string };

/** Puts a PNG file on the clipboard. */
export type CopyImage = (file: string) => Promise<CopyResult>;

/**
 * Put the PNG at `file` on the clipboard with the first adapter for the platform that works. Never throws: when none
 * works, the result says what each one tried, so the caller can open the PNG in a browser instead.
 */
export async function copyImage(
    file: string,
    {
        platform = process.platform,
        env = process.env,
        run = runCommand
    }: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv; run?: CommandRunner } = {}
): Promise<CopyResult> {
    const failures: string[] = [];
    for (const adapter of adaptersFor(platform, env)) {
        try {
            await adapter.copy(file, run);
            return { copied: true, tool: adapter.tool };
        } catch (error) {
            failures.push(`${adapter.tool} (${error instanceof Error ? error.message : String(error)})`);
        }
    }
    return { copied: false, problem: `No clipboard tool worked: tried ${failures.join(', ')}` };
}
