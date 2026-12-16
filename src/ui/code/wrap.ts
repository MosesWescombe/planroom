import { useSyncExternalStore } from 'react';
import { readSetting, writeSetting } from '../local';

/**
 * Whether code viewers wrap long lines rather than scroll sideways: one setting for every viewer, remembered in this
 * browser as the other settings are. Off by default, as code reads in an editor.
 */
const KEY = 'planroom:code-wrap';

// One value for the whole page, so every open viewer follows a change at once.
let current: boolean | undefined;
const listeners = new Set<() => void>();

/** Whether code wraps, as stored. */
export function readCodeWrap(): boolean {
    return readSetting(KEY) === 'on';
}

/** Turn wrapping long lines of code on or off, remembered in this browser. */
export function setCodeWrap(next: boolean): void {
    current = next;
    writeSetting(KEY, next ? 'on' : undefined);
    for (const listener of listeners) listener();
}

/** Whether code wraps, one value for every viewer on the page, read from storage on first use. */
export function useCodeWrap(): boolean {
    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        () => (current ??= readCodeWrap())
    );
}
