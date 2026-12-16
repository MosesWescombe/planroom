import { useState } from 'react';
import { endHow } from '../../shared/derive';
import { useReadOnly } from '../readOnly';
import { useSelector } from '../store';
import { quietly, useActions, useBusy } from '../ui';
import { Modal } from './Modal';

/**
 * Ends the agent session, after asking, since the session is read-only afterwards. The top bar's button reads "End
 * session…" in every phase, as it ends the whole session and not just a step; `finish` makes it read Finish, for the
 * foot of a validated proposal, where ending is how the plan finishes. Hidden once the session is read-only.
 */
export function EndSessionButton({
    className = 'button-secondary button-small',
    finish = false
}: {
    className?: string;
    finish?: boolean;
}) {
    const how = useSelector((view) => endHow(view));
    const review = useSelector((view) => view.kind === 'review');
    const pitch = useSelector((view) => view.kind === 'pitch');
    const annotate = useSelector((view) => view.kind === 'annotate');
    const readOnly = useReadOnly();
    const { send } = useActions();
    const [confirming, setConfirming] = useState(false);
    const [busy, track] = useBusy();
    if (readOnly) return null;
    const verb = finish ? 'Finish' : 'End';
    return (
        <>
            <button type="button" className={className} aria-haspopup="dialog" onClick={() => setConfirming(true)}>
                {finish ? 'Finish' : 'End session…'}
            </button>
            {confirming && (
                <Modal label={`${verb} the session`} onClose={() => setConfirming(false)} className="dialog dialog-narrow">
                    <h2 className="dialog-title">{verb} the session?</h2>
                    <p>
                        {review
                            ? 'The agent stops, the review becomes read-only and its worktree is removed. To pick it up later, ask for the review again.'
                            : pitch
                              ? 'The agent stops and the card becomes read-only. A card you copied or downloaded stays in ~/Planroom.'
                              : annotate
                                ? 'The agent stops, the annotation becomes read-only and its snapshots are deleted. Comments you have not posted are never sent.'
                                : how === 'finished'
                                  ? 'The agent stops and this session becomes read-only. The change folder stays as it is.'
                                  : 'The agent stops planning and this session becomes read-only. Nothing is proposed.'}
                    </p>
                    <div className="dialog-actions">
                        <button type="button" className="button-secondary" onClick={() => setConfirming(false)}>
                            Keep going
                        </button>
                        <button
                            type="button"
                            className={finish ? 'button-primary' : 'button-danger'}
                            data-autofocus
                            disabled={busy}
                            onClick={() => quietly(track(send({ type: 'session.end' })).then(() => setConfirming(false)))}
                        >
                            {verb} session
                        </button>
                    </div>
                </Modal>
            )}
        </>
    );
}
