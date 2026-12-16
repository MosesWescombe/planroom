import { useState } from 'react';
import { acceptGate, canRequestChanges, isRevising, tracedAnswers } from '../../shared/derive';
import { countDelta } from '../../shared/specDelta';
import { MarkdownEditor } from '../components/MarkdownEditor';
import { useReadOnly } from '../readOnly';
import { deepEqual, useSelector } from '../store';
import { confirmDiscard, useTextDraft } from '../textDraft';
import { quietly, useActions, useBusy } from '../ui';

/**
 * Accept the proposal or request changes, the review's main actions, at the foot of the proposal. Accepting needs the
 * change validated with no open comment on it; after a change request it waits, saying the agent is revising, until
 * the revised change validates. The request's text is kept in this browser until it is sent. Hidden while read-only.
 */
export function ReviewActions() {
    const review = useSelector(
        (view) => ({
            gate: acceptGate(view),
            revising: isRevising(view),
            hasProposalComment: canRequestChanges(view, undefined)
        }),
        deepEqual
    );
    const readOnly = useReadOnly();
    const { send } = useActions();
    const [message, setMessage, clearMessage] = useTextDraft('request-changes');
    const [requesting, setRequesting] = useState(() => Boolean(message.trim()));
    const [pitchCard, setPitchCard] = useState(false);
    const [busy, track] = useBusy();
    if (readOnly) return null;
    const canRequest = review.hasProposalComment || Boolean(message.trim());
    const cancelRequest = () => {
        if (!confirmDiscard(message)) return;
        clearMessage();
        setRequesting(false);
    };
    return (
        <div className="review-actions">
            {requesting && (
                <form
                    className="request-form"
                    onKeyDown={(event) => {
                        if (event.key !== 'Escape') return;
                        event.stopPropagation();
                        cancelRequest();
                    }}
                    onSubmit={(event) => {
                        event.preventDefault();
                        const text = message.trim();
                        quietly(
                            track(send({ type: 'proposal.requestChanges', ...(text ? { text } : {}) })).then(() => {
                                clearMessage();
                                setRequesting(false);
                            })
                        );
                    }}
                >
                    <label id="request-changes-label" htmlFor="request-changes">
                        What should change?
                    </label>
                    <MarkdownEditor
                        id="request-changes"
                        labelId="request-changes-label"
                        rows={3}
                        value={message}
                        onChange={setMessage}
                        autoFocus
                    />
                    {!canRequest && (
                        <span className="small muted">Leave a comment on the proposal or write what should change.</span>
                    )}
                    <div className="row-end">
                        <button type="button" className="button-text" onClick={cancelRequest}>
                            Cancel
                        </button>
                        <button type="submit" className="button-primary" disabled={!canRequest || busy}>
                            Send
                        </button>
                    </div>
                </form>
            )}
            {review.gate.reason && (
                <span
                    id="accept-reason"
                    className={review.revising ? 'small accept-reason is-revising' : 'small muted accept-reason'}
                    role={review.revising ? 'status' : undefined}
                >
                    {review.revising && <span className="dot dot-accent" aria-hidden="true" />}
                    {review.gate.reason}
                </span>
            )}
            <div className="review-actions-row">
                <label className="check-row small">
                    <input type="checkbox" checked={pitchCard} onChange={(event) => setPitchCard(event.target.checked)} />
                    Also make a pitch card
                </label>
                {!requesting && (
                    <button type="button" className="button-secondary" onClick={() => setRequesting(true)}>
                        Request changes
                    </button>
                )}
                <button
                    type="button"
                    className="button-primary"
                    disabled={!review.gate.canAccept || busy}
                    aria-describedby={review.gate.reason ? 'accept-reason' : undefined}
                    onClick={() => quietly(track(send({ type: 'proposal.accept', pitchCard })))}
                >
                    Accept proposal
                </button>
            </div>
        </div>
    );
}

/**
 * Phase 4's review panel: the change at a glance and its task groups. Accepting and requesting changes sit at the foot
 * of the proposal, which the panel points to.
 */
export function ReviewPanel() {
    const review = useSelector((view) => {
        const counts = view.proposal.files.reduce(
            (sum, file) => {
                if (!file.spec) return sum;
                const delta = countDelta(file.spec);
                return {
                    added: sum.added + delta.ADDED,
                    modified: sum.modified + delta.MODIFIED + delta.REMOVED + delta.RENAMED
                };
            },
            { added: 0, modified: 0 }
        );
        const tasks = view.proposal.files.find((file) => file.kind === 'tasks')?.tasks ?? [];
        return {
            markdown: view.format === 'markdown',
            counts,
            tasks,
            traced: tracedAnswers(view),
            unlocked: view.phases.proposalUnlocked
        };
    }, deepEqual);
    const readOnly = useReadOnly();
    const { setTab } = useActions();
    const taskTotal = review.tasks.reduce((sum, group) => sum + group.total, 0);

    return (
        <div className="review">
            {/* A Markdown plan has no requirements, tasks or traces to count. */}
            {!review.markdown && (
                <section className="review-block">
                    <h3 className="eyebrow">CHANGE AT A GLANCE</h3>
                    <div className="glance">
                        <div className="glance-tile">
                            <span className="glance-value">{review.counts.added}</span>
                            <span className="small">requirement{review.counts.added === 1 ? '' : 's'} added</span>
                        </div>
                        <div className="glance-tile">
                            <span className="glance-value">{review.counts.modified}</span>
                            <span className="small">requirement{review.counts.modified === 1 ? '' : 's'} modified</span>
                        </div>
                        <div className="glance-tile">
                            <span className="glance-value">{taskTotal}</span>
                            <span className="small">
                                tasks in {review.tasks.length} group{review.tasks.length === 1 ? '' : 's'}
                            </span>
                        </div>
                        <div className="glance-tile">
                            <span className="glance-value">
                                {review.traced.traced}/{review.traced.answered}
                            </span>
                            <span className="small">answers traced</span>
                        </div>
                    </div>
                </section>
            )}
            {review.tasks.length > 0 && (
                <section className="review-block">
                    <h3 className="eyebrow">TASKS.MD</h3>
                    <ol className="task-groups">
                        {review.tasks.map((group, index) => (
                            <li key={group.title}>
                                <span>
                                    <span className="mono muted">{index + 1}</span> {group.title}
                                </span>
                                <span className="mono muted">{group.total}</span>
                            </li>
                        ))}
                    </ol>
                </section>
            )}
            {!readOnly && (
                <p className="small muted">
                    {review.unlocked
                        ? 'Accept the proposal or request changes at the foot of the proposal.'
                        : 'You can accept or request changes once the change validates.'}
                </p>
            )}
            {!readOnly && review.unlocked && (
                <button type="button" className="button-text" onClick={() => setTab('writeup')}>
                    Back to write-up
                </button>
            )}
        </div>
    );
}
