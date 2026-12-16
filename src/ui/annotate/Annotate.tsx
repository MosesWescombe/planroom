import { useMemo, useState } from 'react';
import {
    type AnnotateComment,
    type AnnotateRecord,
    annotateComments,
    annotateMarkdown,
    countByKind,
    currentSnapshot,
    DENSITY_DETAILS,
    DENSITY_TITLES,
    type ScopeRecord,
    sideList,
    suggestions,
    uncommentedFiles
} from '../../shared/annotate';
import { DENSITIES, describeCodeAnchor, hostOf } from '../../shared/review';
import { useStatus } from '../agentStatus';
import { commentOnWhole, INTENT_TITLES } from '../comments/composer';
import { FileTree, FOLD_OVER, treeOf } from '../components/FileTree';
import { ChevronIcon } from '../components/icons';
import { Rail } from '../components/Rail';
import { RailEntryText } from '../components/RailEntry';
import { plural } from '../format';
import { useReadOnly } from '../readOnly';
import { MovedChoices, SwitchToPullRequest } from '../review/Comments';
import { useUnseen } from '../seen';
import { deepEqual, useSelector } from '../store';
import { elementIdFor, quietly, useActions, useBusy } from '../ui';
import { AnnotationCard, ChangeExcerpt, SuggestionCard } from './AnnotationCard';

/** The anchor target of a pushback on the pull request as a whole. */
export const PULL_REQUEST_TARGET = 'pull-request';

/** The anchor target of a pushback on a whole changed file. */
export function changedFileTarget(path: string): string {
    return `changed:${path}`;
}

/** The comments, suggestions and files the page shows, derived from the view in one place. */
function useAnnotation() {
    return useSelector((view) => {
        const parts = {
            annotate: view.annotate,
            annotations: view.annotations,
            annotationMarks: view.annotationMarks,
            notes: view.notes
        };
        return {
            comments: annotateComments(parts),
            suggestions: suggestions(parts),
            uncommented: uncommentedFiles(parts).map((file) => file.path)
        };
    }, deepEqual);
}

/** What the side list calls each group, in its order. */
const GROUP_TITLES = { outOfScope: 'Out of scope', moved: 'Moved', why: 'Why', note: 'Yours', dropped: 'Dropped' } as const;

/** A comment's group in the side list. */
function groupOf(comment: AnnotateComment): keyof typeof GROUP_TITLES {
    return comment.dropped ? 'dropped' : (comment.kind ?? 'note');
}

/** The side list: out of scope first, then moved, why and the author's own, dropped ones greyed at the bottom. */
function SideList({ comments }: { comments: AnnotateComment[] }) {
    const ordered = useMemo(() => sideList(comments), [comments]);
    const counts = countByKind(comments);
    const { goTo } = useActions();
    let last: string | undefined;
    return (
        <nav className="rail" aria-label="Comments">
            <div className="nav-heading">
                COMMENTS <span className="mono">{comments.length - counts.dropped}</span>
            </div>
            <ol className="contents annotate-side">
                {ordered.map((comment) => {
                    const group = groupOf(comment);
                    const heading =
                        group === last ? null : (
                            <span className="annotate-group">
                                {GROUP_TITLES[group]} <span className="mono">{counts[group]}</span>
                            </span>
                        );
                    last = group;
                    return (
                        <li key={comment.key} className={comment.dropped ? 'is-dropped' : undefined}>
                            {heading}
                            <a
                                className="nav-item"
                                href={`#${elementIdFor(comment.key)}`}
                                onClick={(event) => {
                                    event.preventDefault();
                                    goTo(comment.key);
                                }}
                            >
                                <RailEntryText anchor={comment.anchor} title={comment.text.trim().split('\n')[0] ?? ''} />
                            </a>
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}

/** Lines of text, one item each, with blank lines dropped. */
function linesOf(text: string): string[] {
    return text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
}

/** The form that corrects the scope: the ticket's key, link and title, and what it asks for, one line each. */
function ScopeForm({ scope, onDone }: { scope: ScopeRecord | undefined; onDone: () => void }) {
    const { send } = useActions();
    const [busy, track] = useBusy();
    const [ticket, setTicket] = useState(scope?.ticket ?? '');
    const [link, setLink] = useState(scope?.link ?? '');
    const [title, setTitle] = useState(scope?.title ?? '');
    const [bullets, setBullets] = useState((scope?.bullets ?? []).join('\n'));
    const optional = (value: string) => value.trim() || undefined;
    return (
        <form
            className="annotate-scope-form"
            onSubmit={(event) => {
                event.preventDefault();
                const next = {
                    ticket: optional(ticket),
                    link: optional(link),
                    title: optional(title),
                    bullets: linesOf(bullets)
                };
                quietly(
                    track(
                        send({
                            type: 'scope.edit',
                            scope: {
                                ...(next.ticket ? { ticket: next.ticket } : {}),
                                ...(next.link ? { link: next.link } : {}),
                                ...(next.title ? { title: next.title } : {}),
                                bullets: next.bullets
                            }
                        })
                    ).then(onDone)
                );
            }}
        >
            <div className="row">
                <label className="field">
                    <span className="field-label">Ticket</span>
                    <input
                        className="field-input"
                        value={ticket}
                        placeholder="PLAT-412"
                        onChange={(event) => setTicket(event.target.value)}
                    />
                </label>
                <label className="field grow">
                    <span className="field-label">Link</span>
                    <input
                        className="field-input"
                        value={link}
                        placeholder="https://"
                        onChange={(event) => setLink(event.target.value)}
                    />
                </label>
            </div>
            <label className="field">
                <span className="field-label">Title</span>
                <input className="field-input" value={title} onChange={(event) => setTitle(event.target.value)} />
            </label>
            <label className="field">
                <span className="field-label">What it asks for, one line each</span>
                <textarea className="field-input" rows={4} value={bullets} onChange={(event) => setBullets(event.target.value)} />
            </label>
            <div className="row">
                <button type="submit" className="button-primary button-small" disabled={busy}>
                    Save the scope
                </button>
                <button type="button" className="button-text" onClick={onDone}>
                    Cancel
                </button>
            </div>
        </form>
    );
}

/** How many of the scope's lines show before Show all; one more than this shows whole, as a toggle would hide only it. */
const SCOPE_SHOWN = 4;

/**
 * The scope card: what the ticket asks for, which decides what is out of scope. With no ticket it asks the author for
 * the link or the scope; an edit goes to the agent, which adds and withdraws out-of-scope comments to match.
 */
function ScopeCard({ scope, editable }: { scope: ScopeRecord | undefined; editable: boolean }) {
    const [editing, setEditing] = useState(false);
    const [allBullets, setAllBullets] = useState(false);
    const trimmed = (scope?.bullets.length ?? 0) > SCOPE_SHOWN + 1 && !allBullets;
    if (editing) return <ScopeForm scope={scope} onDone={() => setEditing(false)} />;
    if (!scope)
        return (
            <section className="callout callout-risk annotate-scope" aria-label="Scope">
                <div className="callout-text">
                    <span className="callout-title">No ticket found yet</span>
                    <span>Paste the ticket's link or write what it asks for. Until then, no change is called out of scope.</span>
                    {editable && (
                        <button type="button" className="button-secondary button-small" onClick={() => setEditing(true)}>
                            Set the scope
                        </button>
                    )}
                </div>
            </section>
        );
    return (
        <section className="annotate-scope" aria-label="Scope">
            <div className="row">
                <span className="eyebrow">Scope</span>
                {scope.ticket &&
                    (scope.link ? (
                        <a className="mono" href={scope.link} target="_blank" rel="noopener noreferrer">
                            {scope.ticket}
                        </a>
                    ) : (
                        <span className="mono">{scope.ticket}</span>
                    ))}
                {scope.editedAt && <span className="chip">Edited by you</span>}
                {editable && (
                    <button type="button" className="button-link small" onClick={() => setEditing(true)}>
                        Edit
                    </button>
                )}
            </div>
            {scope.title && <p className="strong">{scope.title}</p>}
            {scope.bullets.length > 0 && (
                <ul className="annotate-scope-list">
                    {(trimmed ? scope.bullets.slice(0, SCOPE_SHOWN) : scope.bullets).map((bullet, index) => (
                        <li key={index}>{bullet}</li>
                    ))}
                </ul>
            )}
            {scope.bullets.length > SCOPE_SHOWN + 1 && (
                <button
                    type="button"
                    className="button-link small"
                    aria-expanded={allBullets}
                    onClick={() => setAllBullets(!allBullets)}
                >
                    {allBullets ? 'Show fewer' : `Show all ${scope.bullets.length}`}
                </button>
            )}
        </section>
    );
}

/** How many not-obvious comments the agent writes; the choice is remembered for the next annotation. */
function DensityPicker({ density, editable }: { density: AnnotateRecord['density']; editable: boolean }) {
    const { send } = useActions();
    return (
        <fieldset className="annotate-density">
            <legend className="small strong">How many comments</legend>
            <div className="row">
                {DENSITIES.map((each) => (
                    <button
                        key={each}
                        type="button"
                        className={`choice-chip${each === density ? ' is-pressed' : ''}`}
                        aria-pressed={each === density}
                        title={DENSITY_DETAILS[each]}
                        disabled={!editable}
                        onClick={() => each !== density && quietly(send({ type: 'density.set', density: each }))}
                    >
                        {DENSITY_TITLES[each]}
                    </button>
                ))}
            </div>
            <span className="small muted">{DENSITY_DETAILS[density]}. Moved and out-of-scope changes always get a comment.</span>
        </fieldset>
    );
}

/** Commit and push, the author's ask: the agent commits the working copy as one commit and pushes it. */
function PushButton({ asked }: { asked: boolean }) {
    const { send } = useActions();
    const [busy, track] = useBusy();
    return (
        <button
            type="button"
            className="button-secondary"
            disabled={busy}
            onClick={() => quietly(track(send({ type: 'push.request' })))}
        >
            {asked ? 'Asked to commit and push' : 'Commit and push'}
        </button>
    );
}

/** Check the PR's head again, as after a push the author made themselves. */
function CheckButton() {
    const { send } = useActions();
    const [busy, track] = useBusy();
    return (
        <button
            type="button"
            className="button-text"
            disabled={busy}
            onClick={() => quietly(track(send({ type: 'head.check' })))}
        >
            Check again
        </button>
    );
}

/** While the PR has not got the code on the page: the note that blocks Post, with Commit and push and Check again. */
function NotPushed({ annotate, editable }: { annotate: AnnotateRecord; editable: boolean }) {
    if (annotate.target.kind !== 'pr' || annotate.head?.state !== 'behind' || annotate.postedAt) return null;
    return (
        <div className="callout callout-risk" role="status">
            <div className="callout-text">
                <span className="callout-title">Not pushed yet</span>
                <span>
                    The pull request has not got the code on this page, so the comments cannot go on it yet. Commit and push, then
                    post.
                </span>
                {editable && (
                    <div className="row">
                        {!annotate.reworkOff && <PushButton asked={Boolean(annotate.pushRequestedAt)} />}
                        <CheckButton />
                    </div>
                )}
            </div>
        </div>
    );
}

/**
 * Post, and how it went: Not pushed yet, the choices for comments on lines the PR changed since, "Posted 6 of 7" with
 * Retry, or the link once posted. Comments go up live, each one emailing the PR's reviewers. A branch with no PR copies
 * the comments as Markdown instead, or switches to its PR. Before posting it says when the agent is still writing
 * comments and how many the author has not opened yet, and never asks again on Post.
 */
function PostBar({ annotate, comments, editable }: { annotate: AnnotateRecord; comments: AnnotateComment[]; editable: boolean }) {
    const postable = useSelector((view) => view.postable, deepEqual);
    const { send } = useActions();
    const [busy, track] = useBusy();
    const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
    const kept = comments.filter((comment) => !comment.dropped);
    const pushing = !annotate.reworkOff && !annotate.postedAt;
    const asked = Boolean(annotate.pushRequestedAt);
    if (annotate.target.kind === 'branch') {
        const copy = () =>
            Promise.resolve()
                .then(() => navigator.clipboard.writeText(annotateMarkdown(annotate.title, comments)))
                .then(
                    () => setCopied('copied'),
                    () => setCopied('failed')
                );
        return (
            <footer className="submit-bar">
                <div className="submit-text">
                    <span className="submit-title">This branch has no pull request yet</span>
                    <span className="submit-detail">
                        Copy the comments as Markdown, which sends nothing anywhere, or open a pull request and switch to it to
                        post them there.
                    </span>
                </div>
                {editable && pushing && <PushButton asked={asked} />}
                {editable && <SwitchToPullRequest branch={annotate.target.branch} />}
                <button type="button" className="button-inverse" disabled={kept.length === 0} onClick={() => void copy()}>
                    {copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Copy failed' : 'Copy as Markdown'}
                </button>
            </footer>
        );
    }
    const hostName = hostOf(annotate.target)?.name ?? 'the host';
    // A comment counts once it is on the host and resolved: one posted but not resolved still has its error.
    const posted = kept.filter(
        (comment) => annotate.posts[comment.key]?.id !== undefined && !annotate.posts[comment.key]?.error
    ).length;
    const post = (choices?: Record<string, 'reanchor' | 'drop' | 'anyway'>) =>
        quietly(track(send({ type: 'annotations.post', ...(choices ? { choices } : {}) })));
    const { posting } = annotate;
    if (annotate.postedAt)
        return (
            <footer className="submit-bar">
                <div className="submit-text">
                    <span className="submit-title">Posted {plural(posted, 'comment')}</span>
                    <span className="submit-detail">They are on {hostName}, resolved. This annotation is now read-only.</span>
                </div>
                {annotate.link && (
                    <a className="button-inverse" href={annotate.link} target="_blank" rel="noopener noreferrer">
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
                        {posted} of {kept.length} sent. Each comment's id is kept as it lands, so nothing posts twice.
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
            <MovedChoices keys={keys} title="The pull request moved on" describe={describe} busy={busy} onPost={post}>
                {plural(keys.length, 'comment sits', 'comments sit')} on lines the pull request has changed since this page's
                code. Choose for each: move it to where its line is now, drop it, or post it where it is.
            </MovedChoices>
        );
    }
    const behind = annotate.head?.state === 'behind' || posting?.state === 'behind';
    const failed = kept.filter((comment) => annotate.posts[comment.key]?.error);
    const ready = !behind && posting?.state !== 'partial' && posting?.state !== 'error';
    return (
        <footer className="submit-bar">
            <div className="submit-text">
                <span className="submit-title">
                    {behind
                        ? 'Not pushed yet'
                        : posting?.state === 'partial'
                          ? `Posted ${posted} of ${kept.length}`
                          : posting?.state === 'error'
                            ? 'Post stopped'
                            : `Ready to post ${plural(kept.length, 'comment')}`}
                </span>
                <span className="submit-detail">
                    {!postable?.ready
                        ? postable?.problem
                        : behind
                          ? 'The pull request has not got the code on this page. Commit and push, then post.'
                          : posting?.state === 'partial'
                            ? `${plural(failed.length, 'comment')} failed; Retry sends only ${failed.length === 1 ? 'that one' : 'those'}.`
                            : posting?.state === 'error'
                              ? posting.error
                              : `They are published on ${hostName} at once and resolved, so they read as notes, not open questions. Each one emails the pull request's reviewers: post while the pull request is a draft, or before you add reviewers, to keep their inboxes quiet.`}
                </span>
                {ready && <BeforePosting comments={kept} />}
                {annotate.switched && (
                    <span className="submit-detail">
                        Switched from {annotate.switched.branch}: each comment follows its lines to the pull request.
                    </span>
                )}
            </div>
            {editable && pushing && behind && <PushButton asked={asked} />}
            {editable && <CheckButton />}
            <button
                type="button"
                className="button-inverse"
                disabled={!editable || !postable?.ready || behind || busy || kept.length === 0}
                onClick={() => post()}
            >
                {posting?.state === 'partial' || posting?.state === 'error' ? 'Retry' : 'Post'}
            </button>
        </footer>
    );
}

/**
 * What the author may want to know before pressing Post: that the agent is still writing comments, and how many kept
 * comments they have not had on screen yet, by the page's what-is-new tracking. Post is never blocked by either.
 */
function BeforePosting({ comments }: { comments: AnnotateComment[] }) {
    const { busy } = useStatus();
    const unseen = useUnseen();
    const unopened = comments.filter((comment) => unseen.has(comment.key)).length;
    if (!busy && unopened === 0) return null;
    return (
        <span className="submit-detail" role="status">
            {busy && 'The agent is still writing comments. '}
            {unopened > 0 && `${plural(unopened, 'comment')} not opened yet.`}
        </span>
    );
}

/** The changed files with no comment, by name: the author can see a file's changes and push back on the whole file. */
function UncommentedFiles({
    files,
    snapshot,
    editable,
    rework
}: {
    files: string[];
    snapshot: number;
    editable: boolean;
    rework: boolean;
}) {
    const [open, setOpen] = useState<string>();
    if (files.length === 0) return null;
    const { root, top } = treeOf(files);
    const fold = files.length > FOLD_OVER;
    return (
        <section className="annotate-files" aria-label="Files with no comment">
            <h2 className="eyebrow">Files with no comment · {files.length}</h2>
            <div className="file-tree">
                {root && (
                    <div className="file-tree-head">
                        <span className="file-root">{root}/</span>
                    </div>
                )}
                <FileTree
                    folder={top}
                    open={() => !fold}
                    renderFile={({ name, path }) => (
                        <li key={path} className="tree-file annotate-file" id={elementIdFor(changedFileTarget(path))}>
                            <span className="tree-file-name" title={path} data-anchor-target={changedFileTarget(path)}>
                                {name}
                            </span>
                            <span className="annotate-file-tools">
                                <button
                                    type="button"
                                    className="button-link small"
                                    aria-expanded={open === path}
                                    aria-label={`${open === path ? 'Hide' : 'Show'} the changes to ${path}`}
                                    onClick={() => setOpen(open === path ? undefined : path)}
                                >
                                    {open === path ? 'Hide changes' : 'Changes'}
                                </button>
                                {editable && rework && (
                                    <button
                                        type="button"
                                        className="button-link small"
                                        onClick={(event) =>
                                            commentOnWhole(changedFileTarget(path), 'change', event.currentTarget)
                                        }
                                    >
                                        {INTENT_TITLES.change}
                                    </button>
                                )}
                            </span>
                            {open === path && (
                                <div className="annotate-file-changes">
                                    <ChangeExcerpt
                                        n={snapshot}
                                        anchor={{ file: path, side: 'new' }}
                                        target={changedFileTarget(path)}
                                        editable={editable}
                                        rework={rework}
                                        startWide
                                    />
                                </div>
                            )}
                        </li>
                    )}
                />
            </div>
        </section>
    );
}

/**
 * The annotate page: the author's own PR, with a short comment on each change whose reason is not obvious, each moved
 * block and each change outside the ticket's scope. Only commented changes show, each on its code; files with no
 * comment are listed by name. The author drops, rewords and pushes back, the agent reworks the code live, and Post sends
 * what the author kept.
 */
export function Annotate() {
    const annotate = useSelector((view) => view.annotate, deepEqual);
    const { comments, suggestions: suggested, uncommented } = useAnnotation();
    const readOnly = useReadOnly();
    if (!annotate) return null;
    const snapshot = currentSnapshot(annotate);
    const editable = !readOnly && !annotate.postedAt && annotate.posting?.state !== 'posting';
    const rework = !annotate.reworkOff;
    const kept = comments.filter((comment) => !comment.dropped);
    const dropped = comments.filter((comment) => comment.dropped);
    const card = (comment: AnnotateComment) => (
        <AnnotationCard
            key={comment.key}
            comment={comment}
            snapshot={snapshot.n}
            post={annotate.posts[comment.key]}
            editable={editable}
            rework={rework}
        />
    );
    return (
        <>
            <Rail>
                <SideList comments={comments} />
            </Rail>
            <main className="main" id="main">
                <div className="main-inner annotate-main">
                    <header className="page-head" id={PULL_REQUEST_TARGET}>
                        <div className="eyebrow">
                            Annotate ·{' '}
                            {annotate.target.kind === 'pr' ? `pull request ${annotate.target.number}` : annotate.target.branch}
                            {annotate.snapshots.length > 1 ? ` · snapshot ${snapshot.n}` : ''}
                        </div>
                        <h1 data-anchor-target={PULL_REQUEST_TARGET}>{annotate.title}</h1>
                        <p className="lede">
                            Short comments on why your changes exist, for your reviewers. Drop what you do not want, reword in
                            place, or push back on the code and the agent reworks it. Nothing is posted until you press Post.
                        </p>
                        {editable && rework && (
                            <button
                                type="button"
                                className="button-link small"
                                onClick={(event) => commentOnWhole(PULL_REQUEST_TARGET, 'change', event.currentTarget)}
                            >
                                {INTENT_TITLES.change}: the whole pull request
                            </button>
                        )}
                    </header>
                    {annotate.reworkOff && (
                        <div className="callout" role="status">
                            <div className="callout-text">
                                <span className="callout-title">Rework is off</span>
                                <span>
                                    {annotate.reworkOff} The comments are on the branch's last commit, and the agent cannot change
                                    the code.
                                </span>
                            </div>
                        </div>
                    )}
                    <ScopeCard scope={annotate.scope} editable={editable} />
                    <DensityPicker density={annotate.density} editable={editable} />
                    <NotPushed annotate={annotate} editable={editable} />
                    <section className="annotate-comments" aria-label="Comments">
                        <h2 className="eyebrow">Comments · {kept.length}</h2>
                        {kept.length === 0 && (
                            <p className="muted">No comments yet. The agent adds them as it reads the change.</p>
                        )}
                        {kept.map(card)}
                    </section>
                    {dropped.length > 0 && (
                        <section className="annotate-dropped" aria-label="Dropped comments">
                            {/* Folded, as the author has already said no to them; going to one from the rail unfolds it. */}
                            <details className="annotate-dropped-fold">
                                <summary>
                                    <ChevronIcon />
                                    <h2 className="eyebrow">Dropped · {dropped.length}</h2>
                                    <span className="small muted">Never posted. Bring one back to post it.</span>
                                </summary>
                                {dropped.map(card)}
                            </details>
                        </section>
                    )}
                    {suggested.length > 0 && (
                        <section className="annotate-suggestions" aria-label="Suggestions">
                            <h2 className="eyebrow">Suggestions · never posted</h2>
                            {suggested.map((suggestion) => (
                                <SuggestionCard
                                    key={suggestion.id}
                                    suggestion={suggestion}
                                    snapshot={snapshot.n}
                                    editable={editable}
                                    rework={rework}
                                />
                            ))}
                        </section>
                    )}
                    <UncommentedFiles files={uncommented} snapshot={snapshot.n} editable={editable} rework={rework} />
                    {!readOnly && <PostBar annotate={annotate} comments={comments} editable={editable} />}
                </div>
            </main>
        </>
    );
}
