import type { SessionKind } from '../shared/state';
import { type SendKey, sendHint } from './sendKey';

/**
 * Whether a key press is someone typing, where a letter is just a letter: in a field, a select or editable text. A
 * press inside a dialog counts too, unless `inDialogs` is false, so page-level keys (the deck's, the read-through's)
 * leave an open dialog alone. One guard for every page-level shortcut.
 */
export function typing(target: EventTarget | null, inDialogs = true): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return (
        target.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
        Boolean(target.closest('[contenteditable="true"]')) ||
        (inDialogs && Boolean(target.closest('dialog, .modal')))
    );
}

/** One shortcut: its keys as shown, and what it does. */
export interface Shortcut {
    keys: string[];
    does: string;
}

/** A group of shortcuts that work in one place. */
export interface ShortcutGroup {
    title: string;
    shortcuts: Shortcut[];
    /** The kinds of page the group applies to; every kind when unset. */
    kinds?: readonly SessionKind[];
}

/** The key that opens the shortcuts list. */
export const SHORTCUTS_KEY = '?';

/** Every keyboard shortcut on the page, by where it works, with the chosen send key in words. */
export function shortcutGroups(sendKey: SendKey): ShortcutGroup[] {
    return [
        {
            title: 'Anywhere',
            shortcuts: [
                { keys: ['?'], does: 'Show these shortcuts' },
                { keys: ['C'], does: 'Comment on the selected text' },
                { keys: ['Esc'], does: 'Close the open dialog, comment box or drawer' },
                { keys: [sendHint(sendKey)], does: 'Send a comment, reply or message' },
                { keys: ['⌘/Ctrl + Enter'], does: 'Always sends' }
            ]
        },
        {
            title: 'Walkthrough',
            kinds: ['review'],
            shortcuts: [
                { keys: ['←', 'PgUp'], does: 'Previous slide or step' },
                { keys: ['→', 'PgDn'], does: 'Next slide or step' }
            ]
        },
        {
            title: 'Read-through',
            kinds: ['review'],
            shortcuts: [
                { keys: ['↓', 'PgDn'], does: 'Next piece' },
                { keys: ['↑', 'PgUp'], does: 'Previous piece' },
                { keys: ['←', '→'], does: 'Previous or next page' },
                { keys: ['Space'], does: 'Fold or tick the piece in view' }
            ]
        },
        {
            title: 'Findings',
            kinds: ['review'],
            shortcuts: [
                { keys: ['J', 'K'], does: 'Next or previous finding' },
                { keys: ['A', 'W', 'R'], does: 'Agree, reword or reject the finding' }
            ]
        },
        {
            title: 'Annotate',
            kinds: ['annotate'],
            shortcuts: [{ keys: ['D'], does: 'Drop or bring back the focused comment' }]
        },
        {
            title: 'Full screen diagrams',
            shortcuts: [
                { keys: ['+', '−'], does: 'Zoom in or out' },
                { keys: ['0'], does: 'Fit to the screen' }
            ]
        }
    ];
}
