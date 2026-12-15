import { useCallback, useEffect, useState } from 'react';
import { targetKey } from '../../shared/review';
import type { SessionKind } from '../../shared/state';
import type { OpenSession } from '../../shared/view';
import { fetchOpenSessions } from '../api';
import { relativeTime } from '../format';
import { useSelector } from '../store';
import { ChevronIcon } from './icons';
import { Modal } from './Modal';

/** What each kind of page is called in the list. */
export const KIND_TITLES: Record<SessionKind, string> = {
    plan: 'Plan',
    ask: 'Questions',
    review: 'Review',
    annotate: 'Annotations',
    pitch: 'Pitch card'
};

/**
 * The pages of this repo other Claude sessions have open, loaded when first used and again each time this tab gets
 * focus, so a session started meanwhile shows up. Undefined until the first load; a failed load lists none.
 */
export function useOpenSessions(): OpenSession[] | undefined {
    const [sessions, setSessions] = useState<OpenSession[]>();
    useEffect(() => {
        let live = true;
        const load = () =>
            fetchOpenSessions().then(
                (list) => live && setSessions(list),
                () => live && setSessions([])
            );
        void load();
        window.addEventListener('focus', load);
        return () => {
            live = false;
            window.removeEventListener('focus', load);
        };
    }, []);
    return sessions;
}

/** Each open page as a card that opens it in a new tab: its title, what kind it is and when it was opened. */
export function OpenSessionList({ sessions }: { sessions: readonly OpenSession[] }) {
    return (
        <ul className="plan-list">
            {sessions.map((session) => (
                <li key={`${session.kind}:${session.id}`}>
                    <a className="nav-item plan-item" href={session.url} target="_blank" rel="noreferrer">
                        <span className="nav-name plan-name">
                            <span>{session.title}</span>
                            <span className="small muted">
                                <span className="mono">{session.id}</span> · opened {relativeTime(session.startedAt)}
                            </span>
                        </span>
                        <span className="badge badge-neutral">{KIND_TITLES[session.kind]}</span>
                    </a>
                </li>
            ))}
        </ul>
    );
}

/** The dialog of every other open page in this repo, for a page that is not a plan, whose id opens no plan list. */
function OpenSessionsDialog({ onClose }: { onClose: () => void }) {
    const sessions = useOpenSessions();
    return (
        <Modal label="Open in this repo" onClose={onClose} className="dialog dialog-narrow">
            <h2 className="dialog-title">Open in this repo</h2>
            <p className="small muted">The Planroom pages other Claude sessions have open here. Each opens in a new tab.</p>
            {!sessions ? (
                <p className="muted" role="status">
                    Loading…
                </p>
            ) : sessions.length === 0 ? (
                <p className="muted">No other Planroom page is open in this repo.</p>
            ) : (
                <OpenSessionList sessions={sessions} />
            )}
        </Modal>
    );
}

/** The id under the brand on a page that is not a plan, as a button that lists the other open pages. */
export function OpenSessionsSwitch({ label, title }: { label: string; title: string }) {
    const [open, setOpen] = useState(false);
    const close = useCallback(() => setOpen(false), []);
    return (
        <>
            <button type="button" className="plan-switch" aria-haspopup="dialog" onClick={() => setOpen(true)}>
                <span className="visually-hidden">Other open pages:</span>{' '}
                <span className="change-id" title={title}>
                    {label}
                </span>
                <ChevronIcon />
            </button>
            {open && <OpenSessionsDialog onClose={close} />}
        </>
    );
}

/** The kind a review's open partner is, and the other way round. */
const PARTNER: Partial<Record<SessionKind, SessionKind>> = { review: 'annotate', annotate: 'review' };

/** The link to `partner`'s open page of the same pull request or branch as this page, while there is one. */
function PartnerLink({ partner }: { partner: SessionKind }) {
    const key = useSelector((view) => {
        const target = view.review?.target ?? view.annotate?.target;
        return target ? targetKey(target) : undefined;
    });
    const sessions = useOpenSessions();
    const match = key === undefined ? undefined : sessions?.find((session) => session.kind === partner && session.on === key);
    if (!match) return null;
    const label = partner === 'annotate' ? 'Your annotations of this change are open' : 'A review of this change is open';
    return (
        <a
            className="button-secondary button-small same-change"
            href={match.url}
            target="_blank"
            rel="noreferrer"
            aria-label={label}
            title={`${label}, in another tab`}
        >
            {partner === 'annotate' ? 'Annotations' : 'Review'}
        </a>
    );
}

/**
 * On a review or an annotation, a button in the top bar to the other one of the same pull request or branch while
 * another session has it open, so the author's annotations and a review of the same change are one click apart. Other
 * pages show none.
 */
export function SameChangeLink() {
    const partner = useSelector((view) => PARTNER[view.kind]);
    return partner ? <PartnerLink partner={partner} /> : null;
}
