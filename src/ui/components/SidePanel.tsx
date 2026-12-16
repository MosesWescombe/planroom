import upperFirst from 'lodash/upperFirst';
import { memo, useMemo, useRef, useState } from 'react';
import { describeAnchor } from '../../shared/anchors';
import { openComments, RESOLVED, type ThreadScope, threadScope } from '../../shared/derive';
import type { QuestionStatus } from '../../shared/questions';
import type { ActivityEntry } from '../../shared/view';
import { useStatus } from '../agentStatus';
import { useCanSend } from '../connection';
import { plural, relativeTime } from '../format';
import { useNarrow, useNow } from '../hooks';
import { ReviewPanel } from '../proposal/ReviewPanel';
import { useReadOnly } from '../readOnly';
import { isSeen, useSeen, useUnseen } from '../seen';
import { sendHint, useSendKey } from '../sendKey';
import { useUnreadReplies } from '../signals';
import { deepEqual, useSelector } from '../store';
import { useTextDraft } from '../textDraft';
import { type PanelTab, quietly, useActions, useBusy, useUiState } from '../ui';
import { Attachments, usePastes } from './Attachments';
import { type ActivityRun, foldRuns, runTitle } from './activityRuns';
import { ActivityIcon, CommentIcon, PanelIcon, ReviewIcon, SendIcon } from './icons';
import { MarkdownEditor } from './MarkdownEditor';
import { type PaneSize, ResizeHandle, useStoredWidth } from './Resizer';
import { AgentDots, ThreadDialog, ThreadRow } from './Thread';

/**
 * The feed's live first row: where things stand, in the same words as the top bar's pill, animated while the agent
 * works, and what its subagents are doing.
 */
export function AgentNow() {
    const { state, busy, label, detail, subagents } = useStatus();
    return (
        <div className={`agent-now${busy ? ' is-busy' : ''} is-${state}`} title={detail}>
            <span className="agent-now-dot" aria-hidden="true" />
            <span className="agent-now-label">{label}</span>
            {busy && <AgentDots />}
            {subagents.length > 0 && (
                <ul className="agent-now-subagents" aria-label="Subagents">
                    {subagents.map((task, index) => (
                        <li key={index}>{upperFirst(task)}</li>
                    ))}
                </ul>
            )}
        </div>
    );
}

interface EntryProps {
    entry: ActivityEntry;
    now: number;
}

/** Links an entry to its record; an entry without one renders as plain text. */
function RefLink({ refId, children }: { refId: string | undefined; children: React.ReactNode }) {
    const { goTo } = useActions();
    if (!refId) return <span>{children}</span>;
    return (
        <a
            href={`#${refId}`}
            onClick={(event) => {
                event.preventDefault();
                goTo(refId);
            }}
        >
            {children}
        </a>
    );
}

/** An entry's time, relative to `now`. */
function When({ entry, now }: EntryProps) {
    return (
        <time className="activity-time" dateTime={entry.at}>
            {relativeTime(entry.at, now)}
        </time>
    );
}

/** How a resolved question's status reads in the feed, in the words its card's badge uses. */
const RESOLVED_WORDS: Partial<Record<QuestionStatus, string>> = { answered: 'answered', closed: 'closed', merged: 'merged' };

/**
 * A question the agent added: a card while it waits for an answer, a quiet line once resolved. A review's deck or
 * read-through opening for reading stands out the same way, under its own title.
 */
function QuestionEntry({ entry, now }: EntryProps) {
    const status = useSelector((view) => (entry.ref ? view.questions[entry.ref]?.status : undefined));
    const resolved = status !== undefined && RESOLVED.has(status);
    const deck = entry.kind === 'deck';
    return (
        <li className={`activity-question${resolved ? ' is-resolved' : ''}`}>
            <RefLink refId={entry.ref}>
                <span className="activity-head">
                    <span className="activity-eyebrow">
                        {deck
                            ? entry.title
                            : resolved
                              ? `${entry.title} · ${RESOLVED_WORDS[status] ?? status}`
                              : `New question · ${entry.ref ?? entry.title}`}
                    </span>
                    <When entry={entry} now={now} />
                </span>
                <span className="activity-question-title">{entry.detail}</span>
            </RefLink>
        </li>
    );
}

/** Something you did: one muted line, its detail (your answer, your message) folded away. */
function YoursEntry({ entry, now }: EntryProps) {
    const head = (
        <span className="activity-head">
            <span className="activity-title">{entry.title}</span>
            <When entry={entry} now={now} />
        </span>
    );
    if (!entry.detail)
        return (
            <li className="activity-yours">
                <RefLink refId={entry.ref}>{head}</RefLink>
            </li>
        );
    return (
        <li className="activity-yours is-expandable">
            <details>
                <summary>{head}</summary>
                <p className="activity-detail">
                    {entry.detail}
                    {entry.ref && (
                        <>
                            {' '}
                            <RefLink refId={entry.ref}>Show</RefLink>
                        </>
                    )}
                </p>
            </details>
        </li>
    );
}

/** A run of your own alike actions: one muted line that opens to each of them. */
function RunEntry({ run, now }: { run: ActivityRun; now: number }) {
    const [newest] = run.entries;
    return (
        <li className="activity-yours activity-run is-expandable">
            <details>
                <summary>
                    <span className="activity-head">
                        <span className="activity-title">{runTitle(run)}</span>
                        {newest && <When entry={newest} now={now} />}
                    </span>
                </summary>
                <ol className="activity activity-run-entries">
                    {run.entries.map((entry) => (
                        <YoursEntry key={entry.id} entry={entry} now={now} />
                    ))}
                </ol>
            </details>
        </li>
    );
}

const DOTS: Record<string, string> = { attention: 'dot-agent', closed: 'dot-closed' };

/** Any other change: bold with a filled dot until what it links to has been on screen, then quiet. */
function ChangeEntry({ entry, now, seen }: EntryProps & { seen: boolean }) {
    return (
        <li className={`activity-change${seen ? ' is-seen' : ''}`}>
            <span className={`dot ${DOTS[entry.kind ?? ''] ?? 'dot-accent'}`} aria-hidden="true" />
            <div>
                <span className="activity-head">
                    <RefLink refId={entry.ref}>
                        {!seen && <span className="visually-hidden">Unread: </span>}
                        <strong className="activity-title">{entry.title}</strong>
                    </RefLink>
                    <When entry={entry} now={now} />
                </span>
                {entry.detail && <span className="activity-detail">{entry.detail}</span>}
            </div>
        </li>
    );
}

/** The Activity tab: what the agent is on now, then the feed, newest first. */
const Activity = memo(function Activity() {
    const activity = useSelector((view) => view.activity);
    const feed = useMemo(() => foldRuns(activity), [activity]);
    const seen = useSeen();
    const now = useNow();
    return (
        <>
            <AgentNow />
            {activity.length === 0 ? (
                <p className="empty">Nothing yet. The agent&apos;s changes and yours appear here as they happen.</p>
            ) : (
                <ol className="activity">
                    {feed.map((entry) =>
                        'stem' in entry ? (
                            <RunEntry key={`run-${entry.entries[0]?.id}`} run={entry} now={now} />
                        ) : entry.kind === 'question' || entry.kind === 'deck' ? (
                            <QuestionEntry key={entry.id} entry={entry} now={now} />
                        ) : entry.kind === 'yours' ? (
                            <YoursEntry key={entry.id} entry={entry} now={now} />
                        ) : (
                            <ChangeEntry key={entry.id} entry={entry} now={now} seen={isSeen(seen, entry)} />
                        )
                    )}
                </ol>
            )}
        </>
    );
});

const SCOPE_TITLES: Record<ThreadScope, string> = {
    interrogate: 'On questions',
    writeup: 'On the write-up',
    proposal: 'On the proposal',
    review: 'On the review',
    card: 'Pins on the card',
    message: 'Messages to the agent'
};

/** What a comment thread's dialog is titled, by where the comment sits. */
const DIALOG_TITLES: Record<ThreadScope, string> = {
    interrogate: 'Comment on a question',
    writeup: 'Comment on the write-up',
    proposal: 'Comment on the proposal',
    review: 'Comment on the review',
    card: 'Comment on the card',
    message: 'Message to the agent'
};

/** A thread in the Comments tab: a row naming what it is on, opening the whole thread in a dialog. */
const PanelThread = memo(function PanelThread({ id, dialogTitle }: { id: string; dialogTitle: string }) {
    const { goTo } = useActions();
    const [open, setOpen] = useState(false);
    const on = useSelector((view) => {
        const anchor = view.threads[id]?.anchor;
        const question = anchor?.target.startsWith('question:') ? view.questions[anchor.target.slice(9)] : undefined;
        return {
            target: anchor?.target.replace(/^question:/, ''),
            quote: anchor?.quote?.exact,
            question: question && `${question.id} · ${question.title}`,
            lines: anchor?.lines && describeAnchor(anchor)
        };
    }, deepEqual);
    const { target } = on;
    return (
        <>
            <ThreadRow
                id={id}
                heading={on.quote ?? on.question ?? on.lines}
                elementId={`thread-${id}`}
                onOpen={() => setOpen(true)}
            />
            {open && (
                <ThreadDialog
                    id={id}
                    title={on.question ?? dialogTitle}
                    onClose={() => setOpen(false)}
                    onShow={target ? () => goTo(target) : undefined}
                />
            )}
        </>
    );
});

/** The Comments tab: threads grouped by where they sit, oldest first, with each group's resolved threads folded away. */
const Comments = memo(function Comments() {
    const groups = useSelector((view) => {
        const threads = Object.values(view.threads).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        const order: ThreadScope[] = ['card', 'interrogate', 'writeup', 'proposal', 'review', 'message'];
        return order
            .map((scope) => ({
                scope,
                open: threads
                    .filter((thread) => threadScope(thread, view.kind) === scope && thread.status === 'open')
                    .map((thread) => thread.id),
                resolved: threads
                    .filter((thread) => threadScope(thread, view.kind) === scope && thread.status === 'resolved')
                    .map((thread) => thread.id)
            }))
            .filter((group) => group.open.length + group.resolved.length > 0);
    }, deepEqual);
    // An annotation's comments are on its comments and code, filed as the review's.
    const annotate = useSelector((view) => view.kind === 'annotate');
    const onCode = (scope: ThreadScope) => annotate && scope === 'review';
    const titleOf = (scope: ThreadScope) => (onCode(scope) ? 'On the code' : SCOPE_TITLES[scope]);
    const dialogTitleOf = (scope: ThreadScope) => (onCode(scope) ? 'Comment on the code' : DIALOG_TITLES[scope]);
    if (groups.length === 0) {
        return (
            <p className="empty">No comments yet. Select any text on the page to comment on it, or press C with text selected.</p>
        );
    }
    return (
        <div className="comments">
            {groups.map((group) => (
                <section key={group.scope} className="comment-group" aria-label={titleOf(group.scope)}>
                    <h3 className="eyebrow">{titleOf(group.scope)}</h3>
                    {group.open.map((id) => (
                        <PanelThread key={id} id={id} dialogTitle={dialogTitleOf(group.scope)} />
                    ))}
                    {group.resolved.length > 0 && (
                        <details className="resolved-threads">
                            <summary>{group.resolved.length} resolved</summary>
                            {group.resolved.map((id) => (
                                <PanelThread key={id} id={id} dialogTitle={dialogTitleOf(group.scope)} />
                            ))}
                        </details>
                    )}
                </section>
            ))}
        </div>
    );
});

/** The box for messaging the agent directly, pastes included. Hidden while the session is read-only. */
function MessageBox({ formRef }: { formRef: React.RefObject<HTMLFormElement | null> }) {
    const { send } = useActions();
    const readOnly = useReadOnly();
    // Kept in this browser until sent, so collapsing the panel or reloading never loses it.
    const [text, setText, clearText] = useTextDraft('message');
    const [busy, track] = useBusy();
    const canSend = useCanSend();
    const sendKey = useSendKey();
    const pastes = usePastes();
    if (readOnly) return null;
    const submit = () => {
        const message = text.trim();
        const attachments = pastes.items.length ? pastes.items : undefined;
        if ((!message && !attachments) || busy || pastes.uploading || !canSend) return;
        quietly(
            track(send({ type: 'message.send', text: message, attachments })).then(() => {
                clearText();
                pastes.clear();
            })
        );
    };
    return (
        <form
            ref={formRef}
            className="message-box"
            onSubmit={(event) => {
                event.preventDefault();
                submit();
            }}
        >
            <label id="agent-message-label" htmlFor="agent-message">
                Message the agent
            </label>
            <MarkdownEditor
                id="agent-message"
                labelId="agent-message-label"
                rows={2}
                placeholder="It sees this whole page. Ask it to add, merge or reword anything…"
                value={text}
                onChange={setText}
                onPaste={pastes.onPaste}
            />
            <Attachments items={pastes.items} onRemove={pastes.remove} />
            <div className="row-end">
                <span className="small muted send-hint">{sendHint(sendKey)}</span>
                <button
                    type="submit"
                    className="button-primary button-small"
                    disabled={busy || !canSend || pastes.uploading || (!text.trim() && !pastes.items.length)}
                >
                    Send
                </button>
            </div>
        </form>
    );
}

const PANEL_SIZE: PaneSize = { key: 'planroom:panel-width', initial: 380, min: 280, maxShare: 0.6, wideMax: 320 };

/** The side panel: review (Phase 3), activity and comments, with the message box. Collapses to an icon strip. */
export function SidePanel() {
    const { tab, panelCollapsed, panelTab } = useUiState();
    const { setPanelCollapsed, setPanelTab } = useActions();
    const openCount = useSelector((view) => openComments(view).length);
    // What the user has not seen yet: agent replies not opened, and changes not on screen yet.
    const unread = useUnreadReplies().length;
    const unseen = useUnseen().size;
    const messageRef = useRef<HTMLFormElement>(null);
    // A drawer on a narrow screen always opens expanded.
    const narrow = useNarrow();
    const [width, setWidth] = useStoredWidth(PANEL_SIZE);
    const tabsShown: PanelTab[] = tab === 'proposal' ? ['review', 'activity', 'comments'] : ['activity', 'comments'];
    const current = tabsShown.includes(panelTab) ? panelTab : 'activity';

    const expandTo = (next: PanelTab | 'message') => {
        setPanelCollapsed(false);
        if (next === 'message')
            window.requestAnimationFrame(() => messageRef.current?.querySelector<HTMLElement>('[role="textbox"]')?.focus());
        else setPanelTab(next);
    };

    if (panelCollapsed && !narrow) {
        return (
            <aside data-no-comment className="panel is-collapsed" aria-label="Side panel, collapsed">
                <button
                    type="button"
                    className="icon-button"
                    aria-label="Expand side panel"
                    title="Expand side panel"
                    onClick={() => setPanelCollapsed(false)}
                >
                    <PanelIcon open={false} />
                </button>
                <span className="strip-rule" aria-hidden="true" />
                {tab === 'proposal' && (
                    <button type="button" className="icon-button" aria-label="Review" onClick={() => expandTo('review')}>
                        <ReviewIcon />
                    </button>
                )}
                <button
                    type="button"
                    className="icon-button has-badge"
                    aria-label={unseen ? `Activity, ${unseen} new` : 'Activity'}
                    onClick={() => expandTo('activity')}
                >
                    <ActivityIcon />
                    {unseen > 0 && <span className="live-dot" aria-hidden="true" />}
                </button>
                <button
                    type="button"
                    className="icon-button has-badge"
                    aria-label={`Comments, ${openCount} open${unread ? `, ${plural(unread, 'unread reply', 'unread replies')}` : ''}`}
                    onClick={() => expandTo('comments')}
                >
                    <CommentIcon />
                    {unread > 0 && <span className="count-badge">{unread}</span>}
                </button>
                <button type="button" className="icon-button" aria-label="Message the agent" onClick={() => expandTo('message')}>
                    <SendIcon />
                </button>
            </aside>
        );
    }

    const labels: Record<PanelTab, string> = { review: 'Review', activity: 'Activity', comments: 'Comments' };
    // The tabs are one Tab stop; the arrow keys, Home and End move between them, as the ARIA tabs pattern has it.
    const onTabKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
        const at = tabsShown.indexOf(current);
        const to =
            event.key === 'ArrowRight'
                ? (at + 1) % tabsShown.length
                : event.key === 'ArrowLeft'
                  ? (at - 1 + tabsShown.length) % tabsShown.length
                  : event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? tabsShown.length - 1
                      : -1;
        const next = tabsShown[to];
        if (!next) return;
        event.preventDefault();
        setPanelTab(next);
        event.currentTarget.querySelector<HTMLElement>(`#panel-tab-${next}`)?.focus();
    };
    // Its threads and messages are no text to comment on: they have replies of their own.
    return (
        <aside data-no-comment className="panel" aria-label="Side panel" style={narrow ? undefined : { width }}>
            {!narrow && (
                <ResizeHandle label="Resize side panel" edge="left" size={PANEL_SIZE} width={width} setWidth={setWidth} />
            )}
            <div className="panel-head">
                <div role="tablist" aria-label="Side panel" className="panel-tabs" onKeyDown={onTabKey}>
                    {tabsShown.map((id) => (
                        <button
                            key={id}
                            type="button"
                            role="tab"
                            id={`panel-tab-${id}`}
                            aria-selected={current === id}
                            aria-controls="panel-body"
                            tabIndex={current === id ? 0 : -1}
                            className="panel-tab"
                            onClick={() => setPanelTab(id)}
                        >
                            {labels[id]}
                            {id === 'comments' && unread > 0 && (
                                <span className="count">
                                    {unread}
                                    <span className="visually-hidden"> unread</span>
                                </span>
                            )}
                        </button>
                    ))}
                </div>
                <button
                    type="button"
                    className="icon-button wide-only"
                    aria-label="Collapse side panel"
                    title="Collapse side panel"
                    onClick={() => setPanelCollapsed(true)}
                >
                    <PanelIcon open />
                </button>
            </div>
            <div className="panel-body" id="panel-body" role="tabpanel" aria-labelledby={`panel-tab-${current}`}>
                {current === 'review' && <ReviewPanel />}
                {current === 'activity' && <Activity />}
                {current === 'comments' && <Comments />}
            </div>
            <MessageBox formRef={messageRef} />
        </aside>
    );
}
