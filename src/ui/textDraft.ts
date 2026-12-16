import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { readJson, storageScope, writeJson } from './local';
import { useSelector } from './store';

/**
 * Text being typed into a box that is not sent until the user presses a button: a comment, a reply, a reworded
 * finding, a message to the agent. It is kept in this browser's localStorage per page, so closing a dialog, switching
 * tab or reloading never loses it. An answer to a question has its own draft, in `interrogate/drafts.ts`.
 */
const stored = z.string();

/** The localStorage key a text draft is kept under, on the page with `storageScope` `scope`. */
export function textDraftKey(scope: string, key: string): string {
    return `planroom:${scope}:text:${key}`;
}

/** A stored text draft, or undefined when none is stored or storage is unavailable. */
export function loadTextDraft(scope: string, key: string): string | undefined {
    return stored.safeParse(readJson(textDraftKey(scope, key))).data;
}

/** Store a text draft, or forget it when it is blank. */
export function saveTextDraft(scope: string, key: string, text: string): void {
    writeJson(textDraftKey(scope, key), text.trim() ? text : undefined);
}

/**
 * A text box's value, written through to localStorage under `key` on this page. `initial` is the value when nothing is
 * stored, such as the agent's draft a rewording starts from. Without a key (a box with no stable identity yet) the
 * value lives only in component state. `clear` forgets it once it is sent or deliberately discarded.
 */
export function useTextDraft(key: string | undefined, initial = ''): [string, (next: string) => void, () => void] {
    const scope = useSelector(storageScope);
    const [text, setText] = useState(() => (key === undefined ? undefined : loadTextDraft(scope, key)) ?? initial);
    // A box reused for another key (a dialog that switches thread) shows that key's draft. `initial` is only the
    // fallback when the key changes, not a value to follow.
    // biome-ignore lint/correctness/useExhaustiveDependencies: `initial` is deliberately left out, as above
    useEffect(() => {
        setText((key === undefined ? undefined : loadTextDraft(scope, key)) ?? initial);
    }, [scope, key]);
    const update = useCallback(
        (next: string) => {
            setText(next);
            if (key !== undefined) saveTextDraft(scope, key, next === initial ? '' : next);
        },
        [scope, key, initial]
    );
    const clear = useCallback(() => {
        setText(initial);
        if (key !== undefined) saveTextDraft(scope, key, '');
    }, [scope, key, initial]);
    return [text, update, clear];
}

/**
 * Whether typed text may be thrown away: true when there is nothing typed, otherwise the user's answer to a
 * confirm. Call it before Escape, Cancel or a backdrop click closes a box that holds unsent text.
 */
export function confirmDiscard(text: string | undefined, confirm: (message: string) => boolean = window.confirm): boolean {
    if (!text?.trim()) return true;
    return confirm('Discard what you typed? It has not been sent.');
}
