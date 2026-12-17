import { useSyncExternalStore } from 'react';

/** Set by Vite from package.json at build time: the Planroom version this page was built from. */
declare const __PLANROOM_VERSION__: string;

/** The Planroom version this page was built from. */
export const PAGE_VERSION: string = __PLANROOM_VERSION__;

/**
 * The version of the Planroom server serving this page, from its last snapshot. A server process keeps the code it
 * started with but serves the page from disk, so after an upgrade an old server can serve a newer page, whose
 * requests it may refuse.
 */
let serverVersion: string | undefined;
const listeners = new Set<() => void>();

/** Record the version the server sent with a snapshot. A server that sends none leaves it unknown. */
export function setServerVersion(version: string | undefined): void {
    if (version === serverVersion) return;
    serverVersion = version;
    for (const listener of listeners) listener();
}

/** The serving server's version, live, or undefined until a snapshot says it. */
export function useServerVersion(): string | undefined {
    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        () => serverVersion
    );
}

/** Whether the page and its server come from different Planroom versions. An unknown server version is no mismatch. */
export function versionsDiffer(server: string | undefined, page: string = PAGE_VERSION): boolean {
    return server !== undefined && server !== page;
}
