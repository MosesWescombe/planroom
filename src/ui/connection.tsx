import { useEffect, useState } from 'react';
import { useConnection } from './store';
import { PAGE_VERSION, useServerVersion, versionsDiffer } from './version';

/** How long the page may be without its server before it says so, rather than "Reconnecting…" for ever. */
export const STALL_MS = 15_000;

/**
 * Whether the server has not answered for `STALL_MS`: the stream is still connecting or reconnecting that long after
 * it dropped. A closed stream is not stalled: Planroom ended the session on purpose.
 */
export function useStalled(): boolean {
    const connection = useConnection();
    const [stalled, setStalled] = useState(false);
    useEffect(() => {
        setStalled(false);
        if (connection === 'live' || connection === 'closed') return undefined;
        const timer = window.setTimeout(() => setStalled(true), STALL_MS);
        return () => window.clearTimeout(timer);
    }, [connection]);
    return stalled;
}

/** Whether the page can send right now: only while its stream is live, so a send never fails for want of a server. */
export function useCanSend(): boolean {
    return useConnection() === 'live';
}

/**
 * The banner once the server has not answered for a while: typed text is safe, and how to get the page back. The
 * Claude session that served it may have ended, which only the user's Claude can undo. `changeId` names the change
 * once the page knows it.
 */
export function NotAnswering({ changeId }: { changeId?: string | undefined }) {
    const stalled = useStalled();
    if (!stalled) return null;
    return (
        <div className="banner banner-warning" role="alert">
            Planroom isn't answering. Your text is kept. If the Claude session ended, ask Claude to reopen{' '}
            {changeId ? <code>{changeId}</code> : 'this page'}.
        </div>
    );
}

/**
 * The banner when the page and its server come from different Planroom versions: after an upgrade, a server that was
 * already running keeps its old code but serves the new page, so some of the page's requests can fail. Reconnecting
 * starts a server on the new code.
 */
export function VersionMismatch() {
    const server = useServerVersion();
    if (!versionsDiffer(server)) return null;
    return (
        <div className="banner banner-warning" role="alert">
            This page is Planroom {PAGE_VERSION}, but its server still runs {server}, so some actions may fail. Reconnect Planroom
            with <code>/mcp</code> in Claude Code, then ask Claude to reopen this page.
        </div>
    );
}
