import { useEffect } from 'react';
import { CloseIcon } from '../components/icons';
import { quietly, useActions, useBusy } from '../ui';

/** How long the undo for a deleted comment stays on screen. */
export const UNDO_MS = 8000;

/**
 * The notice for a comment of the reviewer's own just deleted, for a few seconds, with Undo. Undo brings the comment
 * back as it was: its id, text, place, task and order. The Comments tab and the read-through both offer it.
 * `onDone` runs once the comment is back, on Dismiss, or when the time runs out.
 */
export function UndoDelete({ id, onDone }: { id: string; onDone: () => void }) {
    const { send } = useActions();
    const [busy, track] = useBusy();
    useEffect(() => {
        const timer = window.setTimeout(onDone, UNDO_MS);
        return () => window.clearTimeout(timer);
    }, [onDone]);
    const undo = () => quietly(track(send({ type: 'note.restore', id })).then(onDone));
    return (
        <div className="notices undo-notices">
            <div className="notice" role="status">
                <span className="grow">Comment deleted.</span>
                <button type="button" className="button-link undo-button" disabled={busy} onClick={undo}>
                    Undo
                </button>
                <button type="button" className="icon-button" aria-label="Dismiss" onClick={onDone}>
                    <CloseIcon size={14} />
                </button>
            </div>
        </div>
    );
}
