import { useSyncExternalStoreWithSelector } from 'use-sync-external-store/with-selector';
import type { Anchor, CommentIntent } from '../../shared/records';
import { type SelectionBox, targetSelector } from './selection';

/** The comment being composed: what it is anchored to, its intent, and where to show the composer. */
export interface Composition {
    anchor: Anchor;
    intent: CommentIntent;
    /** Viewport position of the selection, for placing the composer next to it. */
    at?: SelectionBox;
    /** What the composer says the comment is on, in place of the anchor's own description, e.g. "Pin 2 on the ask". */
    label?: string;
}

/**
 * What each comment type is called, the same on the selection toolbar, in the comment box, on a thread and on every
 * button that opens a comment of that type, such as an annotation's Change this.
 */
export const INTENT_TITLES: Record<CommentIntent, string> = {
    question: 'Question',
    change: 'Change this',
    wrong: "It's wrong"
};

let current: Composition | undefined;
/** Where focus was when the composer opened, to give it back when the composer closes. */
let returnTo: HTMLElement | undefined;
const listeners = new Set<() => void>();

/** Tell every listener the composition changed. */
function emit(): void {
    for (const listener of listeners) listener();
}

/** Open the composer for a new comment, replacing any comment being composed. */
export function openComposer(composition: Composition): void {
    if (!current && document.activeElement instanceof HTMLElement && document.activeElement !== document.body)
        returnTo = document.activeElement;
    current = composition;
    emit();
}

/**
 * Close the composer. Its text stays in the anchor's draft unless the caller clears it. Focus goes back to where it
 * was when the composer opened, when that is still on the page.
 */
export function closeComposer(): void {
    current = undefined;
    emit();
    const back = returnTo;
    returnTo = undefined;
    if (back?.isConnected) back.focus({ preventScroll: true });
}

/** The key a comment's unsent text is kept under: one draft per anchor, so each spot keeps its own. */
export function composerDraftKey(anchor: Anchor): string {
    const parts = [
        anchor.target,
        anchor.pin && `pin ${anchor.pin.x.toFixed(3)},${anchor.pin.y.toFixed(3)}`,
        anchor.lines && `${anchor.lines.file}:${anchor.lines.side}${anchor.lines.start}-${anchor.lines.end}`,
        anchor.quote?.exact.slice(0, 200)
    ];
    return `comment:${parts.filter(Boolean).join('|')}`;
}

/** The comment being composed, if any. */
export function useComposition(): Composition | undefined {
    return useSyncExternalStoreWithSelector(
        (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        () => current,
        undefined,
        (value) => value
    );
}

/**
 * Comment on a whole target, anchored to its id rather than a quote of its text: what every comment button opens
 * ("Ask to clarify", a block's comment, "Correct it"). Nothing is highlighted; only a comment on selected text is. The
 * composer opens by `from`, the button pressed, else by the target, which can be scrolled out of sight.
 */
export function commentOnWhole(target: string, intent: CommentIntent, from?: Element): void {
    const rect = (from ?? document.querySelector(targetSelector(target)))?.getBoundingClientRect();
    openComposer({ anchor: { target }, intent, at: rect && { top: rect.top, left: rect.left, bottom: rect.bottom } });
}
