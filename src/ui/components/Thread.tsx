import { memo, useEffect, useRef, useState } from 'react';
import type { ThreadMessage } from '../../shared/records';
import { useAgentReachable } from '../agentStatus';
import { BlockView } from '../blocks/Block';
import { useAnchorState } from '../comments/anchorStatus';
import { INTENT_TITLES } from '../comments/composer';
import { showOpenThread } from '../comments/openThread';
import { useCanSend } from '../connection';
import { plural, relativeTime } from '../format';
import { useNow } from '../hooks';
import { storageScope } from '../local';
import { useReadOnly } from '../readOnly';
import { isSeen, markSeen, useSeen } from '../seen';
import { sendHint, useSendKey } from '../sendKey';
import { useRecord, useSelector } from '../store';
import { confirmDiscard, loadTextDraft, saveTextDraft, useTextDraft } from '../textDraft';
import { quietly, useActions, useBusy } from '../ui';
import { Attachments, usePastes } from './Attachments';
import { Markdown } from './Markdown';
import { MarkdownEditor } from './MarkdownEditor';
import { Modal } from './Modal';

/** Three bouncing dots: the agent is on it. */
export function AgentDots() {
    return (
        <span className="agent-now-dots" aria-hidden="true">
            <span />
            <span />
            <span />
        </span>
    );
}

/** The key a reply to thread `id` is kept under until it is sent. */
export function replyDraftKey(id: string): string {
    return `reply:${id}`;
}

/** What the agent says it is doing about thread `id`, while it works on that thread. */
function useAgentOn(id: string): string | undefined {
    return useSelector((view) => (view.agent.working && view.agent.thread === id ? view.agent.doing : undefined));
}

/** A message's author badge: AI for the agent, You for the user. */
function Avatar({ author }: { author: 'user' | 'agent' }) {
    return author === 'agent' ? (
        <span className="avatar avatar-agent" aria-label="Agent">
            AI
        </span>
    ) : (
        <span className="avatar avatar-user" aria-label="You">
            You
        </span>
    );
}

/**
 * Edit and Delete for the user's own latest message, while the agent has not replied or started on it. Editing keeps
 * its unsent words in this browser; deleting asks first, and takes the thread with it when the message is its `only`
 * one.
 */
function OwnMessageTools({ threadId, message, only }: { threadId: string; message: ThreadMessage; only: boolean }) {
    const { send } = useActions();
    const [busy, track] = useBusy();
    const canSend = useCanSend();
    const sendKey = useSendKey();
    const [text, setText, clearText] = useTextDraft(`edit:${message.id}`, message.text);
    const [editing, setEditing] = useState(() => text !== message.text);
    const save = () => {
        if (busy || !canSend || (!text.trim() && !message.attachments?.length)) return;
        quietly(
            track(send({ type: 'thread.edit', threadId, messageId: message.id, text: text.trim() })).then(() => {
                clearText();
                setEditing(false);
            })
        );
    };
    const remove = () => {
        const what = only ? 'comment' : 'reply';
        if (!window.confirm(`Delete your ${what}? The agent has not answered it yet.`)) return;
        quietly(track(send({ type: 'thread.delete', threadId, messageId: message.id })));
    };
    if (editing)
        return (
            <form
                className="reply-form"
                onSubmit={(event) => {
                    event.preventDefault();
                    save();
                }}
            >
                <label className="visually-hidden" id={`edit-${message.id}-label`} htmlFor={`edit-${message.id}`}>
                    Edit your message
                </label>
                <MarkdownEditor
                    id={`edit-${message.id}`}
                    labelId={`edit-${message.id}-label`}
                    rows={2}
                    value={text}
                    onChange={setText}
                    autoFocus
                />
                <div className="row-end">
                    <span className="small muted send-hint">{sendHint(sendKey)}</span>
                    <button
                        type="button"
                        className="button-text"
                        onClick={() => {
                            if (text !== message.text && !confirmDiscard(text)) return;
                            clearText();
                            setEditing(false);
                        }}
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        className="button-primary button-small"
                        disabled={busy || !canSend || (!text.trim() && !message.attachments?.length)}
                    >
                        Save
                    </button>
                </div>
            </form>
        );
    return (
        <span className="row thread-own-tools">
            <button type="button" className="button-link small" onClick={() => setEditing(true)}>
                Edit
            </button>
            <button type="button" className="button-link small" disabled={busy || !canSend} onClick={remove}>
                Delete
            </button>
        </span>
    );
}

/**
 * A comment thread or a direct-message thread in full, as its dialog shows it: every message as markdown, the
 * agent's diagrams and what its replies touched, then, while a reply is due or the agent works on it, the agent's status.
 */
export const Thread = memo(function Thread({ id }: { id: string }) {
    const thread = useRecord('threads', id);
    const anchorState = useAnchorState(id);
    const { send, goTo } = useActions();
    const readOnly = useReadOnly();
    const [reply, setReply, clearReply] = useTextDraft(replyDraftKey(id));
    // A reply left unsent last time opens again with its box.
    const [replying, setReplying] = useState(() => reply.trim() !== '');
    const [busy, track] = useBusy();
    const canSend = useCanSend();
    const sendKey = useSendKey();
    const pastes = usePastes();
    const now = useNow();
    const agentOn = useAgentOn(id);
    const reachable = useAgentReachable();
    if (!thread) return null;
    const resolved = thread.status === 'resolved';
    const awaiting = !resolved && thread.messages.at(-1)?.author === 'user';

    const sendReply = () => {
        const text = reply.trim();
        const attachments = pastes.items.length ? pastes.items : undefined;
        if ((!text && !attachments) || busy || pastes.uploading || !canSend) return;
        quietly(
            track(send({ type: 'thread.reply', threadId: thread.id, text, attachments })).then(() => {
                clearReply();
                pastes.clear();
                setReplying(false);
            })
        );
    };

    return (
        <article
            className={`thread${resolved ? ' is-resolved' : ''}`}
            aria-label={`${thread.kind === 'message' ? 'Message' : 'Comment'} ${thread.id}`}
        >
            {thread.anchor && (
                <div className="thread-head">
                    {/* The dialog's title already names a whole-question comment's target. */}
                    {thread.anchor.quote && (
                        <p className={`thread-quote${anchorState === 'detached' ? ' is-detached' : ''}`}>
                            {thread.anchor.quote.exact}
                        </p>
                    )}
                    {thread.anchor.lines?.text && <p className="thread-quote is-code">{thread.anchor.lines.text}</p>}
                    <div className="thread-meta">
                        {thread.intent && <span className="chip">{INTENT_TITLES[thread.intent]}</span>}
                        {anchorState === 'detached' && (
                            <span className="chip chip-attention">Detached · the quoted text is gone</span>
                        )}
                        {resolved && <span className="chip">Resolved</span>}
                    </div>
                </div>
            )}
            {thread.messages.map((message) => (
                <div key={message.id} className="thread-message">
                    <Avatar author={message.author} />
                    <div className="thread-body">
                        {message.text && (
                            <div className="prose thread-text">
                                <Markdown source={message.text} document />
                            </div>
                        )}
                        <Attachments items={message.attachments} />
                        {message.blocks?.map((block, index) => (
                            <BlockView key={index} block={{ ...block, id: `${message.id}-block-${index}` }} placement="thread" />
                        ))}
                        {message.touched && message.touched.length > 0 && (
                            <ul className="touched">
                                {message.touched.map((item) => (
                                    <li key={`${item.ref}-${item.note}`}>
                                        <span className="dot dot-agent" aria-hidden="true" />
                                        <a
                                            href={`#${item.ref}`}
                                            onClick={(event) => {
                                                event.preventDefault();
                                                goTo(item.ref);
                                            }}
                                        >
                                            {item.note}
                                        </a>
                                    </li>
                                ))}
                            </ul>
                        )}
                        <span className="thread-time">{relativeTime(message.at, now)}</span>
                        {/* Your latest message stays yours to change until the agent replies or starts on it. */}
                        {!readOnly && awaiting && !agentOn && message.id === thread.messages.at(-1)?.id && (
                            <OwnMessageTools threadId={thread.id} message={message} only={thread.messages.length === 1} />
                        )}
                    </div>
                </div>
            ))}
            {(agentOn || awaiting) && (
                <p className="thread-status" role="status">
                    {agentOn ? `Agent ${agentOn}` : 'Waiting for the agent'}
                    {/* The dots say a reply is on its way: only while the agent can hear the page. */}
                    {(agentOn || reachable) && <AgentDots />}
                </p>
            )}
            {!readOnly && (
                <div className="thread-actions">
                    {replying ? (
                        <form
                            className="reply-form"
                            onSubmit={(event) => {
                                event.preventDefault();
                                sendReply();
                            }}
                        >
                            <label className="visually-hidden" id={`reply-${thread.id}-label`} htmlFor={`reply-${thread.id}`}>
                                Reply
                            </label>
                            <MarkdownEditor
                                id={`reply-${thread.id}`}
                                labelId={`reply-${thread.id}-label`}
                                rows={2}
                                value={reply}
                                onChange={setReply}
                                onPaste={pastes.onPaste}
                                autoFocus
                            />
                            <Attachments items={pastes.items} onRemove={pastes.remove} />
                            <div className="row-end">
                                <span className="small muted send-hint">{sendHint(sendKey)}</span>
                                <button
                                    type="button"
                                    className="button-text"
                                    onClick={() => {
                                        if (!confirmDiscard(reply.trim() || (pastes.items.length ? 'pasted' : ''))) return;
                                        clearReply();
                                        pastes.clear();
                                        setReplying(false);
                                    }}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="button-primary button-small"
                                    disabled={busy || !canSend || pastes.uploading || (!reply.trim() && !pastes.items.length)}
                                >
                                    Send
                                </button>
                            </div>
                        </form>
                    ) : (
                        <>
                            <button type="button" className="button-text" onClick={() => setReplying(true)}>
                                Reply
                            </button>
                            {thread.kind === 'comment' && !resolved && (
                                <button
                                    type="button"
                                    className="button-text muted"
                                    disabled={busy}
                                    onClick={() => quietly(track(send({ type: 'comment.resolve', threadId: thread.id })))}
                                >
                                    Resolve
                                </button>
                            )}
                        </>
                    )}
                </div>
            )}
        </article>
    );
});

/**
 * A thread folded to one row: what was asked and where the conversation stands, with an agent reply marked new
 * until the thread has been opened. Clicking it opens the thread.
 * `heading` names what it is on; `elementId` makes the row the thread's place on the page, for links and unread.
 */
export const ThreadRow = memo(function ThreadRow({
    id,
    heading,
    elementId,
    onOpen
}: {
    id: string;
    heading?: string;
    elementId?: string;
    onOpen: () => void;
}) {
    const thread = useRecord('threads', id);
    const anchorState = useAnchorState(id);
    const agentOn = useAgentOn(id);
    const reachable = useAgentReachable();
    const now = useNow();
    const seen = useSeen();
    if (!thread) return null;
    const last = thread.messages.at(-1);
    const replied = last?.author === 'agent';
    const unread = replied && !isSeen(seen, { ref: `thread:${id}`, at: last.at });
    const figures = thread.messages.reduce((sum, message) => sum + (message.blocks?.length ?? 0), 0);
    return (
        <button
            type="button"
            id={elementId}
            className={`thread-row${thread.status === 'resolved' ? ' is-resolved' : ''}${unread ? ' is-unread' : ''}`}
            onClick={onOpen}
        >
            {heading && (
                <span className={`thread-row-heading${anchorState === 'detached' ? ' is-detached' : ''}`}>{heading}</span>
            )}
            <span className="thread-row-ask">{thread.messages[0]?.text || 'Pasted content'}</span>
            <span className={`thread-row-meta${unread ? ' is-unread' : ''}`}>
                {unread && <span className="dot dot-agent" aria-hidden="true" />}
                {unread ? (
                    `New reply from the agent · ${relativeTime(last.at, now)}`
                ) : replied ? (
                    `Agent replied ${relativeTime(last.at, now)}`
                ) : agentOn ? (
                    <>
                        Agent {agentOn}
                        <AgentDots />
                    </>
                ) : (
                    <>
                        Waiting for the agent
                        {/* The dots say a reply is on its way: only while the agent can hear the page. */}
                        {thread.status !== 'resolved' && reachable && <AgentDots />}
                    </>
                )}
                {figures > 0 && ` · ${plural(figures, 'figure')}`}
                {anchorState === 'detached' && ' · Detached, the quoted text is gone'}
                {thread.status === 'resolved' && ' · Resolved'}
            </span>
        </button>
    );
});

/**
 * A thread open over the page, its latest message marked seen and its passage marked on the page while it shows.
 * `onShow` adds a way out to what the thread is on.
 */
export function ThreadDialog({
    id,
    title,
    onClose,
    onShow
}: {
    id: string;
    title: string;
    onClose: () => void;
    onShow?: () => void;
}) {
    const scope = useSelector(storageScope);
    // A thread the user deleted closes its dialog.
    const exists = useSelector((view) => Object.hasOwn(view.threads, id));
    const close = useRef(onClose);
    close.current = onClose;
    useEffect(() => {
        if (!exists) close.current();
    }, [exists]);
    const lastAt = useSelector((view) => {
        const thread = view.threads[id];
        return thread && (thread.messages.at(-1)?.at ?? thread.updatedAt);
    });
    useEffect(() => {
        if (lastAt) markSeen(scope, `thread:${id}`, lastAt);
    }, [scope, id, lastAt]);
    // The highlighter marks this thread's passage on the page while the dialog shows.
    useEffect(() => showOpenThread(id), [id]);
    // Escape, the backdrop and the close button ask before an unsent reply is thrown away.
    const confirmClose = () => {
        if (!confirmDiscard(loadTextDraft(scope, replyDraftKey(id)))) return false;
        saveTextDraft(scope, replyDraftKey(id), '');
        return true;
    };
    return (
        <Modal label={title} onClose={onClose} confirmClose={confirmClose} className="dialog-thread">
            <h2 className="dialog-title">{title}</h2>
            {onShow && (
                <button
                    type="button"
                    className="button-text dialog-show"
                    onClick={() => {
                        onClose();
                        onShow();
                    }}
                >
                    Show on the page
                </button>
            )}
            <Thread id={id} />
        </Modal>
    );
}
