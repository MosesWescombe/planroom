import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import {
    byCreation,
    commentsMarkdown,
    type DerivedComment,
    deriveComments,
    describeCodeAnchor,
    findingsUnlocked,
    type HostTraits,
    hostOf,
    type NoteRecord,
    type RoundRecord,
    SIGN_OFF,
    SIGN_OFF_LOCK,
    unreacted
} from '../../shared/review';
import { CodeViewer } from '../code/CodeViewer';
import { CheckIcon, CloseIcon, WarningIcon } from '../components/icons';
import { BitbucketMarkdown, TitleMarkdown } from '../components/Markdown';
import { Modal } from '../components/Modal';
import { Rail } from '../components/Rail';
import { RailEntryText } from '../components/RailEntry';
import { plural } from '../format';
import { storageScope } from '../local';
import { useReadOnly } from '../readOnly';
import { deepEqual, useSelector } from '../store';
import { confirmDiscard, loadTextDraft, useTextDraft } from '../textDraft';
import { quietly, useActions, useBusy } from '../ui';
import { BitbucketComment, CommentEditor } from './BitbucketComment';
import { FileTreeSelect } from './FileTreeSelect';
import { EARLIER_LABEL_NAMES, KIND_NAMES } from './Findings';
import { useIsCurrentRound, useShownRound } from './hooks';

/** The traits of the host the shown review posts to; none for a local branch. */
function useHost(): HostTraits | undefined {
    return useSelector((view) => (view.review ? hostOf(view.review.target) : undefined));
}

/** Where each comment came from, as its card says. */
const SOURCES: Record<DerivedComment['source'], string> = {
    agree: 'You agreed',
    reword: 'You reworded it',
    note: 'Your comment',
    summary: 'Summary'
};

/**
 * One comment as its host will show it, anchored to its diff lines, with how much of it is the reviewer's own, its
 * sign-off and its task where the host has tasks, and what happened when it was posted. `onDeleted` hears of a comment
 * of the reviewer's own once it is deleted, so it can be brought back.
 */
function CommentCard({
    comment,
    round,
    editable,
    onDeleted
}: {
    comment: DerivedComment;
    round: RoundRecord;
    editable: boolean;
    onDeleted?: (note: NoteRecord) => void;
}) {
    const host = useHost();
    const { send } = useActions();
    const [busy, track] = useBusy();
    const scope = useSelector(storageScope);
    const draftKey = `edit:${comment.key}`;
    const [text, setText, clearText] = useTextDraft(draftKey, comment.text);
    // An edit left with text in it opens again, so switching tab loses nothing.
    const [editing, setEditing] = useState(() => loadTextDraft(scope, draftKey) !== undefined);
    const post = round.posts[comment.key];
    const sent = post?.id !== undefined || Boolean(post?.dropped);
    const choose = (choice: { task?: boolean; unsigned?: boolean }) =>
        quietly(send({ type: 'comment.choose', key: comment.key, ...choice }));
    const title = useSelector((view) => (comment.itemId ? view.items[comment.itemId]?.kind : undefined));
    const note = useSelector((view) => (comment.source === 'note' ? view.notes[comment.key.slice(5)] : undefined), deepEqual);
    // The summary has its own editor below it.
    const canEdit = editable && !sent && comment.source !== 'summary';
    // A finding's comment saves as a reword of it; a comment of the reviewer's own saves in place.
    const save = () =>
        quietly(
            track(
                note
                    ? send({ type: 'note.save', id: note.id, ...(note.anchor ? { anchor: note.anchor } : {}), text })
                    : send({ type: 'item.react', itemId: comment.itemId!, verdict: 'reword', text })
            ).then(() => {
                clearText();
                setEditing(false);
            })
        );
    /** Stop editing, after asking when the edit holds unsent text. */
    const cancel = () => {
        if (!confirmDiscard(text === comment.text ? '' : text)) return;
        clearText();
        setEditing(false);
    };
    return (
        <BitbucketComment
            round={round.n}
            anchor={comment.placed}
            body={comment.body}
            id={`comment-${comment.key}`}
            summary={comment.key === 'summary'}
            target={`comment:${comment.key}`}
            editor={
                editing ? (
                    <form
                        className="reaction-form"
                        onKeyDown={(event) => {
                            if (event.key !== 'Escape') return;
                            event.preventDefault();
                            cancel();
                        }}
                        onSubmit={(event) => {
                            event.preventDefault();
                            save();
                        }}
                    >
                        <CommentEditor
                            id={`edit-${comment.key}`}
                            label="Edit the comment"
                            value={text}
                            signed={comment.signed}
                            autoFocus
                            onChange={setText}
                        />
                        <div className="row">
                            <button type="submit" className="button-primary button-small" disabled={busy || !text.trim()}>
                                Save
                            </button>
                            <button type="button" className="button-text" onClick={cancel}>
                                Cancel
                            </button>
                        </div>
                    </form>
                ) : undefined
            }
            tag={
                <span className="chip">
                    {SOURCES[comment.source]}
                    {title ? ` · ${KIND_NAMES[title]}` : ''}
                </span>
            }
        >
            <footer className="bb-foot">
                {comment.yours !== null && (
                    <span className="small" title="The share of words that are yours, by a word diff against the agent's draft">
                        {comment.yours}% yours
                    </span>
                )}
                {comment.yours !== null && (
                    <label
                        className="toggle-inline"
                        title={comment.locked ? `Locked until more than ${SIGN_OFF_LOCK}% is yours` : undefined}
                    >
                        <input
                            type="checkbox"
                            checked={comment.signed}
                            disabled={!editable || comment.locked || sent}
                            onChange={(event) => choose({ unsigned: !event.target.checked })}
                        />
                        <span>Sign "{SIGN_OFF}"</span>
                        {comment.locked && <span className="small muted">(locked: agent text)</span>}
                    </label>
                )}
                {(host?.tasks ?? true) && (
                    <label className="toggle-inline">
                        <input
                            type="checkbox"
                            checked={comment.task}
                            disabled={!editable || sent}
                            onChange={(event) => choose({ task: event.target.checked })}
                        />
                        <span>Make it a task</span>
                    </label>
                )}
                {canEdit && !editing && (
                    <button
                        type="button"
                        className="button-link small"
                        onClick={() => {
                            if (loadTextDraft(scope, draftKey) === undefined) setText(comment.text);
                            setEditing(true);
                        }}
                    >
                        Edit
                    </button>
                )}
                {note && canEdit && (
                    <button
                        type="button"
                        className="button-link small"
                        disabled={busy}
                        onClick={() => quietly(track(send({ type: 'note.delete', id: note.id })).then(() => onDeleted?.(note)))}
                    >
                        Delete
                    </button>
                )}
                {post?.id !== undefined && (
                    <span className="small posted-mark">
                        <CheckIcon /> {host?.drafts ? `Draft on ${host.name}` : 'Posted'}
                        {post.taskId !== undefined ? ', with its task' : ''}
                    </span>
                )}
                {post?.dropped && <span className="small muted">Not posted: its lines changed</span>}
                {post?.error && (
                    <span className="small error-text" role="alert">
                        <WarningIcon size={13} /> {post.error}
                    </span>
                )}
            </footer>
        </BitbucketComment>
    );
}

/**
 * The summary: the agent's draft from your takes and triage, edited here, deleted or brought back. `signed` says whether
 * it posts with the sign-off.
 */
function Summary({ round, editable, signed }: { round: RoundRecord; editable: boolean; signed: boolean }) {
    const { send } = useActions();
    const [busy, track] = useBusy();
    const { summary } = round;
    const shown = summary.text ?? summary.draft ?? '';
    const scope = useSelector(storageScope);
    const [text, setText, clearText] = useTextDraft('summary', shown);
    // An edit left with text in it opens again, so switching tab loses nothing.
    const [editing, setEditing] = useState(() => loadTextDraft(scope, 'summary') !== undefined);
    useEffect(() => {
        if (!editing) clearText();
    }, [shown, editing, clearText]);
    /** Stop editing, after asking when the edit holds unsent text. */
    const cancel = () => {
        if (!confirmDiscard(text === shown ? '' : text)) return;
        clearText();
        setEditing(false);
    };
    if (!editable) return null;
    if (summary.deleted)
        return (
            <p className="small muted summary-deleted">
                You deleted the summary, so none is posted.{' '}
                <button
                    type="button"
                    className="button-link"
                    onClick={() => quietly(send({ type: 'summary.edit', deleted: false }))}
                >
                    Bring it back
                </button>
            </p>
        );
    if (!editing)
        return (
            <div className="row summary-tools">
                <button type="button" className="button-secondary button-small" onClick={() => setEditing(true)}>
                    {shown ? 'Edit the summary' : 'Write a summary'}
                </button>
                {shown && (
                    <button
                        type="button"
                        className="button-link small"
                        onClick={() => quietly(send({ type: 'summary.edit', deleted: true }))}
                    >
                        Delete it
                    </button>
                )}
                {!summary.draft && <span className="small muted">The agent drafts one from your takes and triage.</span>}
            </div>
        );
    return (
        <form
            className="reaction-form"
            onKeyDown={(event) => {
                if (event.key !== 'Escape') return;
                event.preventDefault();
                cancel();
            }}
            onSubmit={(event) => {
                event.preventDefault();
                quietly(
                    track(send({ type: 'summary.edit', text })).then(() => {
                        clearText();
                        setEditing(false);
                    })
                );
            }}
        >
            <CommentEditor
                id="summary-text"
                label="The summary comment, posted last"
                value={text}
                signed={signed}
                onChange={setText}
            />
            <div className="row">
                <button type="submit" className="button-primary button-small" disabled={busy}>
                    Save
                </button>
                {summary.draft && (
                    <button type="button" className="button-text" onClick={() => setText(summary.draft ?? '')}>
                        Back to the agent's draft
                    </button>
                )}
                <button type="button" className="button-text" onClick={cancel}>
                    Cancel
                </button>
            </div>
        </form>
    );
}

/** The form for a comment of the reviewer's own on a line or a file of the diff, in a dialog; `onDone` closes it. */
function NoteDialog({ round, onDone }: { round: RoundRecord; onDone: () => void }) {
    const { send } = useActions();
    const [busy, track] = useBusy();
    const [file, setFile] = useState('');
    const [side, setSide] = useState<'new' | 'old'>('new');
    const [line, setLine] = useState('');
    const [text, setText, clearText] = useTextDraft('note:new');
    const start = Number(line);
    /** Close without adding, after asking when the comment holds unsent text. */
    const cancel = () => {
        if (!confirmDiscard(text)) return;
        clearText();
        onDone();
    };
    return (
        <Modal label="Add a comment of your own" onClose={cancel} className="dialog dialog-note">
            <h2 className="dialog-title">Add a comment of your own</h2>
            <form
                className="note-form"
                onSubmit={(event) => {
                    event.preventDefault();
                    const anchor = file ? { file, side, ...(line && start > 0 ? { start } : {}) } : undefined;
                    quietly(
                        track(send({ type: 'note.save', ...(anchor ? { anchor } : {}), text })).then(() => {
                            clearText();
                            onDone();
                        })
                    );
                }}
            >
                <div className="row note-where">
                    <FileTreeSelect
                        paths={round.files.map((changed) => changed.path)}
                        value={file}
                        onChange={setFile}
                        noneLabel="The pull request"
                    />
                    {file && (
                        <>
                            <select
                                className="field-select"
                                aria-label="Side"
                                value={side}
                                onChange={(event) => setSide(event.target.value === 'old' ? 'old' : 'new')}
                            >
                                <option value="new">New line</option>
                                <option value="old">Old line</option>
                            </select>
                            <input
                                className="field-input"
                                aria-label="Line, or blank for the whole file"
                                placeholder="Line"
                                inputMode="numeric"
                                value={line}
                                onChange={(event) => setLine(event.target.value.replace(/\D/g, ''))}
                            />
                        </>
                    )}
                </div>
                <CommentEditor id="note-text" label="Your comment" value={text} signed={false} onChange={setText} />
                <div className="row">
                    <button type="submit" className="button-primary button-small" disabled={busy || !text.trim()}>
                        Add comment
                    </button>
                    <button type="button" className="button-text" onClick={cancel}>
                        Cancel
                    </button>
                </div>
            </form>
        </Modal>
    );
}

/** The button that opens the form for a comment of the reviewer's own. */
function NoteForm({ round }: { round: RoundRecord }) {
    const [open, setOpen] = useState(false);
    if (round.files.length === 0) return null;
    return (
        <>
            <button type="button" className="button-secondary button-small note-open" onClick={() => setOpen(true)}>
                Add a comment of your own
            </button>
            {open && <NoteDialog round={round} onDone={() => setOpen(false)} />}
        </>
    );
}

/**
 * Your comments from earlier rounds: how each stands now, the author's replies, your comment, open, the code that shows
 * it, and resolving.
 */
function Earlier({ round, editable }: { round: RoundRecord; editable: boolean }) {
    const tasks = useHost()?.tasks ?? true;
    const { send, goTo } = useActions();
    const followups = useSelector(
        (view) =>
            Object.fromEntries(
                Object.values(view.items)
                    .filter((item) => item.round === round.n && item.replyTo && !item.withdrawn)
                    .map((item) => [item.replyTo!, item.id])
            ),
        deepEqual
    );
    const entries = Object.entries(round.earlier);
    if (entries.length === 0) return null;
    return (
        <section className="earlier" aria-label="Your earlier comments">
            <h2 className="eyebrow">Your earlier comments</h2>
            {entries.map(([key, entry]) => (
                <article key={key} className="bb-card is-earlier">
                    <header className="bb-head">
                        <span className={`badge label-${entry.label ?? 'none'}`}>
                            {entry.label ? EARLIER_LABEL_NAMES[entry.label] : 'Not labelled yet'}
                        </span>
                        <span className="small muted">
                            Round {entry.round}
                            {entry.post.anchor ? ` · ${describeCodeAnchor(entry.post.anchor)}` : ''}
                        </span>
                        {entry.resolvedAt && <span className="chip">Resolved</span>}
                    </header>
                    {entry.note && <p className="earlier-note">{entry.note}</p>}
                    {entry.replies.length > 0 && (
                        <ul className="replies">
                            {entry.replies.map((reply, index) => (
                                <li key={index}>
                                    <span className="strong">{reply.author}:</span> {reply.text}
                                </li>
                            ))}
                        </ul>
                    )}
                    <details className="earlier-fold" open>
                        <summary>Your comment</summary>
                        <div className="bb-body">
                            <BitbucketMarkdown source={entry.post.body} />
                        </div>
                    </details>
                    {entry.code && (
                        <details className="earlier-fold">
                            <summary>The code that shows it</summary>
                            <CodeViewer source={entry.code} format="diff" label="The code that shows it" title="What changed" />
                        </details>
                    )}
                    {followups[key] && (
                        <button type="button" className="button-link small" onClick={() => goTo(`item:${followups[key]}`)}>
                            The agent drafted a follow-up ({followups[key]})
                        </button>
                    )}
                    {entry.label === 'addressed' && !entry.resolvedAt && (
                        <label className="toggle-inline">
                            <input
                                type="checkbox"
                                checked={Boolean(entry.confirmed)}
                                disabled={!editable}
                                onChange={(event) =>
                                    quietly(send({ type: 'earlier.confirm', key, confirmed: event.target.checked }))
                                }
                            />
                            <span>Resolve its thread{tasks ? ' and task' : ''} when you post</span>
                        </label>
                    )}
                </article>
            ))}
        </section>
    );
}

/** For a comment on lines the author has changed since: re-anchor it, drop it, or post it as it is. */
export type Choice = 'reanchor' | 'drop' | 'anyway';

/**
 * The choices Post offers when the pull request moved on under some comments: re-anchor, drop or post anyway for each,
 * then Post once every one has a choice. `title` and `children` say what happened; `describe` names each comment.
 */
export function MovedChoices({
    keys,
    title,
    describe,
    busy,
    onPost,
    children
}: {
    keys: readonly string[];
    title: string;
    describe: (key: string) => string;
    busy: boolean;
    onPost: (choices: Record<string, Choice>) => void;
    children: ReactNode;
}) {
    const [choices, setChoices] = useState<Record<string, Choice>>({});
    const all = keys.every((key) => choices[key]);
    return (
        <section className="head-moved" aria-label="The pull request moved">
            <h2 className="strong">{title}</h2>
            <p className="small">{children}</p>
            {keys.map((key) => (
                <div key={key} className="row moved-row">
                    <span className="grow small">{describe(key)}</span>
                    <select
                        className="field-select"
                        aria-label={`What to do with ${key}`}
                        value={choices[key] ?? ''}
                        onChange={(event) => {
                            const value = event.target.value;
                            if (value === 'reanchor' || value === 'drop' || value === 'anyway')
                                setChoices({ ...choices, [key]: value });
                        }}
                    >
                        <option value="" disabled>
                            Choose…
                        </option>
                        <option value="reanchor">Re-anchor</option>
                        <option value="drop">Drop</option>
                        <option value="anyway">Post anyway</option>
                    </select>
                </div>
            ))}
            <button type="button" className="button-primary" disabled={!all || busy} onClick={() => onPost(choices)}>
                Post
            </button>
        </section>
    );
}

/**
 * Hand to agent: write the round's comments to a task file in the review's folder, from the same derivation as the
 * preview, and copy the one-line prompt that has any Claude session make the changes. It sends nothing anywhere.
 */
function HandToAgent({ comments }: { comments: DerivedComment[] }) {
    const { send } = useActions();
    const [busy, track] = useBusy();
    const [handed, setHanded] = useState<{ file: string; copied: boolean }>();
    const hand = () =>
        quietly(
            track(send({ type: 'comments.handoff' })).then(async ({ handoff }) => {
                if (!handoff) return;
                // `navigator.clipboard` is missing outside a secure context, so reach it inside the promise.
                const copied = await Promise.resolve()
                    .then(() => navigator.clipboard.writeText(handoff.prompt))
                    .then(
                        () => true,
                        () => false
                    );
                setHanded({ file: handoff.file, copied });
            })
        );
    return (
        <div className="handoff">
            <button type="button" className="button-secondary" disabled={busy || comments.length === 0} onClick={hand}>
                Hand to agent
            </button>
            {handed && (
                <span className="small" role="status">
                    {handed.copied ? 'Prompt copied: paste it into any Claude session. ' : 'Wrote the task file; copy its path. '}
                    <code>{handed.file}</code>
                </span>
            )}
        </div>
    );
}

/**
 * For a review of a local branch: switch it to the branch's pull request, by its link or number, or blank for the open
 * PR from the branch, so Post sends the comments there.
 */
export function SwitchToPullRequest({ branch }: { branch: string }) {
    const { send } = useActions();
    const [busy, track] = useBusy();
    const [open, setOpen] = useState(false);
    const [pr, setPr] = useState('');
    if (!open)
        return (
            <button type="button" className="button-secondary" onClick={() => setOpen(true)}>
                Post to a pull request
            </button>
        );
    return (
        <form
            className="row retarget-form"
            onSubmit={(event) => {
                event.preventDefault();
                quietly(track(send({ type: 'review.retarget', pr: pr.trim() })));
            }}
        >
            <input
                className="field-input grow"
                aria-label="Pull request link or number"
                placeholder={`Link or number; blank for the open PR from ${branch}`}
                value={pr}
                onChange={(event) => setPr(event.target.value)}
            />
            <button type="submit" className="button-secondary" disabled={busy}>
                {busy ? 'Finding it…' : 'Switch'}
            </button>
            <button type="button" className="button-text" onClick={() => setOpen(false)}>
                Cancel
            </button>
        </form>
    );
}

/**
 * What Post asks before it publishes `count` comments on a host with no drafts, `host` by name, where each one notifies
 * the author at once and cannot be taken back from here.
 */
export function publishQuestion(count: number, host: string): string {
    return `Publish ${plural(count, 'comment')} on ${host} now? ${count === 1 ? 'It goes' : 'They go'} live at once and the author is notified. This cannot be undone from here.`;
}

/**
 * Post, and how it went: the head check's choices, "posted 6 of 7" with the failures to retry, or the link to the PR,
 * where the reviewer finishes a review posted as drafts. Off while credentials are missing, with what to set. A local
 * branch copies the comments as Markdown instead, which sends nothing anywhere.
 */
function PostBar({ round, comments, ready }: { round: RoundRecord; comments: DerivedComment[]; ready: boolean }) {
    const review = useSelector((view) => view.review, deepEqual);
    const host = useHost();
    const drafts = Boolean(host?.drafts);
    const hostName = host?.name ?? 'the host';
    const postable = useSelector((view) => view.postable, deepEqual);
    const { send } = useActions();
    const [busy, track] = useBusy();
    const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
    if (!review) return null;
    if (review.target.kind === 'branch') {
        const copy = () =>
            Promise.resolve()
                .then(() => navigator.clipboard.writeText(commentsMarkdown(review.title, comments)))
                .then(
                    () => setCopied('copied'),
                    () => setCopied('failed')
                );
        return (
            <footer className="submit-bar">
                <div className="submit-text">
                    <span className="submit-title">A local branch has no pull request</span>
                    <span className="submit-detail">
                        Copy the comments as Markdown, which sends nothing anywhere, or switch to the branch's pull request to
                        post them there.
                    </span>
                </div>
                <SwitchToPullRequest branch={review.target.branch} />
                <HandToAgent comments={comments} />
                <button type="button" className="button-inverse" disabled={comments.length === 0} onClick={() => void copy()}>
                    {copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Copy failed' : 'Copy as Markdown'}
                </button>
            </footer>
        );
    }
    const posted = comments.filter((comment) => round.posts[comment.key]?.id !== undefined).length;
    // A host with no drafts publishes each comment, and notifies the author, the moment it lands: ask first.
    const unsent = comments.filter((comment) => {
        const sent = round.posts[comment.key];
        return sent?.id === undefined && !sent?.dropped;
    }).length;
    const post = (picked?: Record<string, Choice>) => {
        if (!drafts && !window.confirm(publishQuestion(unsent, hostName))) return;
        quietly(track(send({ type: 'comments.post', ...(picked ? { choices: picked } : {}) })));
    };
    const { posting } = round;
    if (round.postedAt)
        return (
            <footer className="submit-bar">
                <div className="submit-text">
                    <span className="submit-title">
                        {drafts ? `Posted ${plural(posted, 'draft comment')}` : `Published ${plural(posted, 'comment')}`}
                    </span>
                    <span className="submit-detail">
                        {drafts
                            ? `Finish the review in ${hostName} to publish them, with one notification to the author.`
                            : `They are on ${hostName}, the summary last.`}
                    </span>
                </div>
                <HandToAgent comments={comments} />
                {review.link && (
                    <a className="button-inverse" href={review.link} target="_blank" rel="noopener noreferrer">
                        Open in {hostName}
                    </a>
                )}
            </footer>
        );
    if (posting?.state === 'posting')
        return (
            <footer className="submit-bar" aria-busy="true">
                <div className="submit-text">
                    <span className="submit-title">Posting…</span>
                    <span className="submit-detail">
                        {posted} of {comments.length} sent. Each comment's id is kept as it lands, so nothing posts twice.
                    </span>
                </div>
            </footer>
        );
    if (posting?.state === 'moved') {
        const keys = posting.moved?.keys ?? [];
        const describe = (key: string) => {
            const comment = comments.find((candidate) => candidate.key === key);
            return `${comment?.anchor ? describeCodeAnchor(comment.anchor) : key}: ${comment?.text.slice(0, 80) ?? ''}`;
        };
        return (
            <MovedChoices keys={keys} title="The author pushed while you reviewed" describe={describe} busy={busy} onPost={post}>
                {plural(keys.length, 'comment sits', 'comments sit')} on lines that changed. Choose for each: move it to where its
                line is now, drop it, or post it where it is.
            </MovedChoices>
        );
    }
    const failed = comments.filter((comment) => round.posts[comment.key]?.error);
    return (
        <footer className="submit-bar">
            <div className="submit-text">
                <span className="submit-title">
                    {posting?.state === 'partial'
                        ? `Posted ${posted} of ${comments.length}`
                        : posting?.state === 'error'
                          ? 'Post stopped'
                          : `Ready to post ${plural(comments.length, 'comment')}`}
                </span>
                <span className="submit-detail">
                    {!postable?.ready
                        ? postable?.problem
                        : posting?.state === 'partial'
                          ? `${plural(failed.length, 'comment')} failed; Retry sends only ${failed.length === 1 ? 'that one' : 'those'}.`
                          : posting?.state === 'error'
                            ? posting.error
                            : !ready
                              ? 'Every finding needs a reaction first.'
                              : drafts
                                ? `They go up as drafts; you finish the review in ${hostName}.`
                                : `They are published on ${hostName} at once, the summary last.`}
                </span>
                {review.switched?.round === round.n && (
                    <span className="submit-detail">
                        Switched from {review.switched.branch}: each comment follows its lines to the pull request. One whose
                        lines are gone posts on its file, or on the pull request, quoting the code it was on.
                    </span>
                )}
            </div>
            <HandToAgent comments={comments} />
            <button
                type="button"
                className="button-inverse"
                disabled={!postable?.ready || !ready || busy || comments.length === 0}
                onClick={() => post()}
            >
                {posting?.state === 'partial' || posting?.state === 'error' ? 'Retry' : drafts ? 'Post as drafts' : 'Post'}
            </button>
        </footer>
    );
}

/** How long the undo for a deleted comment stays on screen. */
const UNDO_MS = 8000;

/**
 * The comment of the reviewer's own just deleted, for a few seconds, with Undo, which saves it again: its text, where
 * it sits and its task come back, though as a new comment, last in the list.
 */
function UndoDelete({ note, onDone }: { note: NoteRecord; onDone: () => void }) {
    const { send } = useActions();
    const [busy, track] = useBusy();
    useEffect(() => {
        const timer = window.setTimeout(onDone, UNDO_MS);
        return () => window.clearTimeout(timer);
    }, [onDone]);
    const undo = () =>
        quietly(
            track(
                send({
                    type: 'note.save',
                    ...(note.anchor ? { anchor: note.anchor } : {}),
                    text: note.text,
                    ...(note.task !== undefined ? { task: note.task } : {}),
                    ...(note.page !== undefined ? { page: note.page } : {}),
                    ...(note.repeat ? { repeat: note.repeat } : {})
                })
            ).then(onDone)
        );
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

/** What a comment is called in the rail: its finding's title, the first line of the reviewer's own, or Summary. */
function railTitle(comment: DerivedComment): string {
    if (comment.key === 'summary') return 'Summary';
    return comment.title ?? comment.text.trim().split('\n')[0]!;
}

/** The rail: the comments by title, oldest first, the summary last, each that failed to post marked. */
function CommentList({ comments, round }: { comments: DerivedComment[]; round: RoundRecord }) {
    const ordered = useMemo(() => [...comments].sort(byCreation), [comments]);
    return (
        <nav className="rail" aria-label="Comments">
            <div className="nav-heading">
                COMMENTS <span className="mono">{comments.length}</span>
            </div>
            <ol className="contents">
                {ordered.map((comment) => (
                    <li key={comment.key}>
                        <a
                            className="nav-item"
                            href={`#comment-${comment.key}`}
                            onClick={(event) => {
                                event.preventDefault();
                                document.getElementById(`comment-${comment.key}`)?.scrollIntoView?.({ block: 'start' });
                            }}
                        >
                            <RailEntryText anchor={comment.anchor} title={railTitle(comment)} />
                            {round.posts[comment.key]?.error && (
                                <span className="state-mark state-failed" role="img" aria-label="failed to post">
                                    <WarningIcon size={11} />
                                </span>
                            )}
                        </a>
                    </li>
                ))}
            </ol>
        </nav>
    );
}

/**
 * The Comments tab: every comment the round would post, drawn as its host will show it, then Post. Opening it with
 * every finding reacted to moves the review to its preview; until then it lists the findings still waiting.
 */
export function CommentsTab() {
    const round = useShownRound();
    const current = useIsCurrentRound(round);
    const readOnly = useReadOnly();
    const parts = useSelector(
        (view) => ({
            comments: deriveComments(view, round.n),
            waiting: unreacted(view, round.n).map((item) => ({ id: item.id, title: item.title }))
        }),
        deepEqual
    );
    const { send, goTo } = useActions();
    const unlocked = findingsUnlocked(round);
    const editable = current && !readOnly && !round.postedAt && round.posting?.state !== 'posting';
    const waiting = parts.waiting.length;
    useEffect(() => {
        if (current && !readOnly && unlocked && !round.previewing && !round.postedAt && waiting === 0)
            quietly(send({ type: 'comments.open' }));
    }, [current, readOnly, unlocked, round.previewing, round.postedAt, waiting, send]);
    const inline = useMemo(() => parts.comments.filter((comment) => comment.key !== 'summary'), [parts.comments]);
    const summary = parts.comments.find((comment) => comment.key === 'summary');
    const hostName = useHost()?.name ?? 'Bitbucket';
    const [deleted, setDeleted] = useState<NoteRecord>();
    const forget = useCallback(() => setDeleted(undefined), []);
    return (
        <>
            <Rail>
                <CommentList comments={parts.comments} round={round} />
            </Rail>
            <main className="main" id="main">
                <div className="main-inner">
                    <header className="page-head">
                        <div className="eyebrow">Comments · round {round.n}</div>
                        <h1>What you will post</h1>
                        <p className="lede">
                            Each comment as {hostName} will show it. Agent text ends with "{SIGN_OFF}" until more than half of it
                            is yours; only what you agreed with, reworded or wrote yourself is here. Post them, hand them to an
                            agent to make the changes, or both.
                        </p>
                    </header>
                    {!unlocked && <p className="muted">The comments come once you have finished or skipped the walkthrough.</p>}
                    {unlocked && waiting > 0 && (
                        <div className="callout callout-risk" role="status">
                            <div className="callout-text">
                                <span className="callout-title">
                                    {plural(waiting, 'finding still needs', 'findings still need')} a reaction
                                </span>
                                <ul className="waiting">
                                    {parts.waiting.map((item) => (
                                        <li key={item.id}>
                                            <button type="button" className="button-link" onClick={() => goTo(`item:${item.id}`)}>
                                                {item.id}: <TitleMarkdown source={item.title} />
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                    )}
                    <Earlier round={round} editable={editable} />
                    {inline.map((comment) => (
                        <CommentCard
                            key={comment.key}
                            comment={comment}
                            round={round}
                            editable={editable}
                            onDeleted={setDeleted}
                        />
                    ))}
                    {unlocked && editable && <NoteForm round={round} />}
                    {summary && <CommentCard comment={summary} round={round} editable={editable} />}
                    {unlocked && (
                        <Summary
                            round={round}
                            editable={editable}
                            signed={summary?.signed ?? round.summary.draft !== undefined}
                        />
                    )}
                    {unlocked && current && !readOnly && (
                        <PostBar round={round} comments={parts.comments} ready={waiting === 0 && Boolean(round.previewing)} />
                    )}
                    {deleted && editable && <UndoDelete key={deleted.id} note={deleted} onDone={forget} />}
                </div>
            </main>
        </>
    );
}
