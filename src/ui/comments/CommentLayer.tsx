import { useEffect, useRef, useState } from 'react';
import { describeAnchor } from '../../shared/anchors';
import type { CommentIntent, ThreadRecord } from '../../shared/records';
import type { View } from '../../shared/view';
import { Attachments, usePastes } from '../components/Attachments';
import { CommentIcon } from '../components/icons';
import { MarkdownEditor } from '../components/MarkdownEditor';
import { useCanSend } from '../connection';
import { typing } from '../keys';
import { useReadOnly } from '../readOnly';
import { sendHint, useSendKey } from '../sendKey';
import { useStore } from '../store';
import { confirmDiscard, useTextDraft } from '../textDraft';
import { quietly, useActions, useBusy } from '../ui';
import { type AnchorState, setAnchorStates } from './anchorStatus';
import { closeComposer, composerDraftKey, INTENT_TITLES, openComposer, useComposition } from './composer';
import { openThreadId, subscribeOpenThread } from './openThread';
import { captureSelection, locateAnchor, place, rangeFromOffsets, type SelectionAnchor } from './selection';

/** The comment types in the order the toolbar and the comment box offer them. */
const INTENTS: readonly CommentIntent[] = ['question', 'change', 'wrong'];

/** Whether the browser has the CSS Custom Highlight API. */
function supportsHighlights(): boolean {
    return typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';
}

/** Whether a comment's target is gone for good: a slide or read-through page the agent removed. */
function removedTarget(view: View, target: string): boolean {
    const [kind, id = ''] = target.split(/:(.*)/s);
    if (kind === 'slide') return !Object.hasOwn(view.slides, id);
    if (kind === 'page') return !Object.values(view.pages).some((page) => page.id === id);
    return false;
}

/** The highlight that marks the passage of the thread whose dialog is open, painted over the other comments. */
const FOCUS_HIGHLIGHT = 'planroom-comment-focus';

/**
 * Paint every open comment's anchor with the CSS Custom Highlight API, so React's DOM
 * is never touched, and record which anchors are attached, detached or not on screen.
 * One on a slide or page the agent removed is detached. The thread whose dialog is open
 * gets a stronger mark of its own, open or resolved. Re-resolves whenever the threads,
 * the open thread or the rendered text change.
 */
function useHighlights(): void {
    const store = useStore();
    useEffect(() => {
        let frame = 0;
        const paint = () => {
            frame = 0;
            const view = store.getView();
            if (!view) return;
            const states = new Map<string, AnchorState>();
            const ranges: Range[] = [];
            const focusRanges: Range[] = [];
            const focusId = openThreadId();
            const open = Object.values(view.threads).filter(
                (thread): thread is ThreadRecord & { anchor: NonNullable<ThreadRecord['anchor']> } =>
                    Boolean(thread.kind === 'comment' && thread.anchor)
            );
            for (const thread of open) {
                if (removedTarget(view, thread.anchor.target)) {
                    states.set(thread.id, 'detached');
                    continue;
                }
                const located = locateAnchor(thread.anchor);
                if (!located) {
                    states.set(thread.id, 'hidden');
                    continue;
                }
                const { element, found } = located;
                states.set(thread.id, found ? 'attached' : 'detached');
                // A comment on a whole question has no quote: painting all of its text would bury the card.
                if (!found || found.method === 'target') continue;
                const focused = thread.id === focusId;
                if (thread.status !== 'open' && !focused) continue;
                const range = rangeFromOffsets(element, found.start, found.end);
                if (range) (focused ? focusRanges : ranges).push(range);
            }
            setAnchorStates(states);
            if (!supportsHighlights()) return;
            CSS.highlights.set('planroom-comment', new Highlight(...ranges));
            const focus = new Highlight(...focusRanges);
            // Above the comment and selection highlights wherever they overlap.
            focus.priority = 1;
            CSS.highlights.set(FOCUS_HIGHLIGHT, focus);
        };
        const schedule = () => {
            if (!frame) frame = window.requestAnimationFrame(paint);
        };
        const unsubscribe = store.subscribe(schedule);
        const unsubscribeOpen = subscribeOpenThread(schedule);
        const observer = new MutationObserver(schedule);
        observer.observe(document.body, { subtree: true, childList: true, characterData: true });
        schedule();
        return () => {
            unsubscribe();
            unsubscribeOpen();
            observer.disconnect();
            if (frame) window.cancelAnimationFrame(frame);
            if (!supportsHighlights()) return;
            CSS.highlights.delete('planroom-comment');
            CSS.highlights.delete(FOCUS_HIGHLIGHT);
        };
    }, [store]);
}

/** Paint the live selection in the selection colour while the composer is open, since focus moves to it. */
function usePendingHighlight(composition: ReturnType<typeof useComposition>): void {
    useEffect(() => {
        if (!supportsHighlights()) return undefined;
        if (!composition) {
            CSS.highlights.delete('planroom-pending');
            return undefined;
        }
        const located = locateAnchor(composition.anchor);
        const found = located?.found;
        const range = found && found.method !== 'target' && rangeFromOffsets(located.element, found.start, found.end);
        if (range) CSS.highlights.set('planroom-pending', new Highlight(range));
        return () => void CSS.highlights.delete('planroom-pending');
    }, [composition]);
}

/**
 * The comment box for the open composition: its quote, intent, text and pastes, and sending it to the agent. The text
 * is kept per anchor in this browser until it is sent, so a reload or a closed box never loses it; Escape and Cancel
 * ask before throwing typed text away.
 */
function Composer() {
    const composition = useComposition();
    const { send } = useActions();
    const [text, setText, clearText] = useTextDraft(composition && composerDraftKey(composition.anchor));
    const [intent, setIntent] = useState<CommentIntent>('question');
    const [busy, track] = useBusy();
    const canSend = useCanSend();
    const sendKey = useSendKey();
    const pastes = usePastes();
    const clearPastes = pastes.clear;
    usePendingHighlight(composition);

    // Opening the box takes the intent it was opened with; closing it drops its pastes, which are not kept.
    useEffect(() => {
        if (composition) setIntent(composition.intent);
        else clearPastes();
    }, [composition, clearPastes]);

    if (!composition) return null;
    const submit = () => {
        const comment = text.trim();
        const attachments = pastes.items.length ? pastes.items : undefined;
        if ((!comment && !attachments) || busy || pastes.uploading || !canSend) return;
        quietly(
            track(send({ type: 'comment.create', anchor: composition.anchor, intent, text: comment, attachments })).then(() => {
                clearText();
                closeComposer();
                window.getSelection()?.removeAllRanges();
            })
        );
    };
    // Cancel and Escape: throw the comment away, once the user agrees to lose what they typed or pasted.
    const cancel = () => {
        if (!confirmDiscard(text.trim() || (pastes.items.length ? 'pasted' : ''))) return;
        clearText();
        closeComposer();
    };
    return (
        <div
            className="composer"
            role="dialog"
            aria-label="Comment"
            style={place(composition.at, 360, true)}
            onKeyDown={(event) => {
                if (event.key !== 'Escape') return;
                // The box can sit over a dialog: Escape closes only the box.
                event.stopPropagation();
                cancel();
            }}
        >
            <blockquote className={`composer-quote${composition.anchor.lines?.text ? ' is-code' : ''}`}>
                {composition.anchor.quote?.exact ??
                    composition.anchor.lines?.text ??
                    composition.label ??
                    `Comment on ${describeAnchor(composition.anchor)}`}
            </blockquote>
            <div role="radiogroup" aria-label="Comment type" className="chip-row">
                {INTENTS.map((option) => (
                    <button
                        key={option}
                        type="button"
                        role="radio"
                        aria-checked={intent === option}
                        className={`choice-chip small${intent === option ? ' is-pressed' : ''}`}
                        onClick={() => setIntent(option)}
                    >
                        {INTENT_TITLES[option]}
                    </button>
                ))}
            </div>
            <label className="visually-hidden" id="composer-text-label" htmlFor="composer-text">
                Comment
            </label>
            <MarkdownEditor
                id="composer-text"
                labelId="composer-text-label"
                rows={4}
                value={text}
                autoFocus
                onChange={setText}
                onSend={submit}
                onPaste={pastes.onPaste}
            />
            <Attachments items={pastes.items} onRemove={pastes.remove} />
            <div className="row spread">
                <span className="small muted">{sendHint(sendKey)}</span>
                <div className="row">
                    <button type="button" className="button-text" onClick={cancel}>
                        Cancel
                    </button>
                    <button
                        type="button"
                        className="button-primary button-small"
                        disabled={busy || !canSend || pastes.uploading || (!text.trim() && !pastes.items.length)}
                        onClick={submit}
                    >
                        Send
                    </button>
                </div>
            </div>
        </div>
    );
}

/**
 * Commenting on any text: a toolbar over any selection inside a commentable element
 * (Question, Change this, It's wrong, or the `C` key for a question), the composer, and the highlights.
 */
export function CommentLayer() {
    const readOnly = useReadOnly();
    const composition = useComposition();
    const [selection, setSelection] = useState<SelectionAnchor>();
    const latest = useRef<SelectionAnchor>(undefined);
    latest.current = selection;
    useHighlights();

    useEffect(() => {
        if (readOnly) return undefined;
        let frame = 0;
        const update = () => {
            frame = 0;
            setSelection(captureSelection());
        };
        const onChange = () => {
            if (!frame) frame = window.requestAnimationFrame(update);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key.toLowerCase() !== 'c' || event.metaKey || event.ctrlKey || event.altKey || typing(event.target, false))
                return;
            const current = latest.current ?? captureSelection();
            if (!current) return;
            event.preventDefault();
            openComposer({ anchor: current.anchor, intent: 'question', at: current.rect });
        };
        document.addEventListener('selectionchange', onChange);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('selectionchange', onChange);
            document.removeEventListener('keydown', onKey);
            if (frame) window.cancelAnimationFrame(frame);
        };
    }, [readOnly]);

    if (readOnly) return null;
    return (
        <>
            {selection && !composition && (
                <div
                    role="toolbar"
                    aria-label="Selection actions"
                    className="selection-toolbar"
                    style={place(selection.rect, 280, false)}
                >
                    {INTENTS.map((option, index) => (
                        <button
                            key={option}
                            type="button"
                            className={index === 0 ? 'is-first' : undefined}
                            // Keep the selection: a mousedown on a button would otherwise clear it.
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => openComposer({ anchor: selection.anchor, intent: option, at: selection.rect })}
                        >
                            {index === 0 && <CommentIcon size={13} />}
                            {INTENT_TITLES[option]}
                        </button>
                    ))}
                </div>
            )}
            <Composer />
        </>
    );
}
