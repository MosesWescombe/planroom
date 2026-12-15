import { type KeyboardEvent, useEffect, useState } from 'react';
import { ANNOTATION_KIND_TITLES, type AnnotateComment, type AnnotationRecord } from '../../shared/annotate';
import type { CodeAnchor, PostRecord } from '../../shared/review';
import { fetchDiff } from '../api';
import { type CodeRow, CodeViewer, type LineSelection, parsePatch } from '../code/CodeViewer';
import { resolveLanguage } from '../code/highlight';
import { commentOnWhole, openComposer } from '../comments/composer';
import { MAX_QUOTE, type SelectionBox } from '../comments/selection';
import { CheckIcon, WarningIcon } from '../components/icons';
import { BitbucketMarkdown } from '../components/Markdown';
import { BitbucketComment, CommentEditor } from '../review/BitbucketComment';
import { elementIdFor, quietly, useActions, useBusy } from '../ui';

/** The key that drops or restores the focused comment card. */
export const DROP_KEY = 'd';

/** A row's line number on `side`; none for a removed line on the new side. */
function lineOf(row: CodeRow, side: CodeAnchor['side']): number | undefined {
    return side === 'old' ? row.oldNumber : row.kind === 'remove' ? undefined : row.number;
}

/**
 * The rows a card shows for `anchor`: its lines with two either side, or `wide`, the whole change around them, from the
 * hunk header before them to the next one. A comment on a whole file shows the file's diff only when wide.
 */
export function excerptRows(rows: readonly CodeRow[], anchor: CodeAnchor, wide: boolean): CodeRow[] {
    const at = anchor.start === undefined ? -1 : rows.findIndex((row) => lineOf(row, anchor.side) === anchor.start);
    if (at === -1) return wide ? [...rows] : [];
    const last = Math.max(
        at,
        rows.findIndex((row) => lineOf(row, anchor.side) === (anchor.end ?? anchor.start))
    );
    if (!wide) return rows.slice(Math.max(0, at - 2), last + 3).filter((row) => row.kind !== 'hunk');
    let from = at;
    while (from > 0 && rows[from - 1]?.kind !== 'hunk') from -= 1;
    let to = last;
    while (to + 1 < rows.length && rows[to + 1]?.kind !== 'hunk') to += 1;
    return rows.slice(Math.max(0, from - 1), to + 1);
}

/** One file's diff in snapshot `n`, as rows, fetched again when the snapshot changes. */
function useFileRows(n: number, file: string): CodeRow[] | undefined {
    const key = `${n}:${file}`;
    const [loaded, setLoaded] = useState<{ key: string; rows: CodeRow[] }>();
    useEffect(() => {
        let live = true;
        fetchDiff(n, file).then(
            (patch) => live && setLoaded({ key, rows: parsePatch(patch) }),
            () => live && setLoaded({ key, rows: [] })
        );
        return () => {
            live = false;
        };
    }, [n, file, key]);
    return loaded?.key === key ? loaded.rows : undefined;
}

/** "line 4" or "lines 4-9", for what the author picked. */
function linesLabel(selection: Pick<LineSelection, 'start' | 'end'>): string {
    return selection.start === selection.end ? `line ${selection.start}` : `lines ${selection.start}-${selection.end}`;
}

/**
 * What the author does with lines they picked in a change: push back on them, which reaches the agent as a comment on
 * `target` with the file and lines, or write a comment of their own on them, which Post sends as written.
 */
function PickedLines({
    file,
    target,
    picked,
    rework,
    onDone
}: {
    file: string;
    target: string;
    picked: { selection: LineSelection; at: SelectionBox };
    rework: boolean;
    onDone: () => void;
}) {
    const { send } = useActions();
    const [busy, track] = useBusy();
    const [writing, setWriting] = useState(false);
    const [text, setText] = useState('');
    const { text: code, ...span } = picked.selection;
    if (writing)
        return (
            <form
                className="reaction-form picked-lines"
                onSubmit={(event) => {
                    event.preventDefault();
                    quietly(track(send({ type: 'note.save', anchor: { file, ...span }, text })).then(onDone));
                }}
            >
                <CommentEditor
                    id={`own-${target}`}
                    label={`Your comment on ${linesLabel(span)}, posted as you write it`}
                    value={text}
                    signed={false}
                    onChange={setText}
                />
                <div className="row">
                    <button type="submit" className="button-primary button-small" disabled={busy || !text.trim()}>
                        Add comment
                    </button>
                    <button type="button" className="button-text" onClick={onDone}>
                        Cancel
                    </button>
                </div>
            </form>
        );
    return (
        <div className="row picked-lines" role="group" aria-label={`What to do with ${linesLabel(span)}`}>
            <span className="small strong">{linesLabel(span)}:</span>
            {rework && (
                <button
                    type="button"
                    className="button-secondary button-small"
                    onClick={() => {
                        openComposer({
                            anchor: { target, lines: { file, ...span, ...(code ? { text: code.slice(0, MAX_QUOTE) } : {}) } },
                            intent: 'change',
                            at: picked.at
                        });
                        onDone();
                    }}
                >
                    Push back on them
                </button>
            )}
            <button type="button" className="button-secondary button-small" onClick={() => setWriting(true)}>
                Comment on them yourself
            </button>
            <button type="button" className="button-text" onClick={onDone}>
                Cancel
            </button>
        </div>
    );
}

/**
 * The code a comment sits on, from snapshot `n`: its lines with two either side, widening to the whole change. While
 * `editable`, picking lines offers pushback and a comment of the author's own. `anchor` without lines shows the file's
 * changes only when widened; `startWide` opens it widened.
 */
export function ChangeExcerpt({
    n,
    anchor,
    target,
    editable,
    rework,
    startWide = false
}: {
    n: number;
    anchor: CodeAnchor;
    /** The anchor target a pushback on picked lines is a comment on. */
    target: string;
    editable: boolean;
    rework: boolean;
    startWide?: boolean;
}) {
    const rows = useFileRows(n, anchor.file);
    const [wide, setWide] = useState(startWide);
    const [picked, setPicked] = useState<{ selection: LineSelection; at: SelectionBox }>();
    if (!rows) return null;
    const shown = excerptRows(rows, anchor, wide);
    const marked: LineSelection | undefined =
        anchor.start === undefined ? undefined : { side: anchor.side, start: anchor.start, end: anchor.end ?? anchor.start };
    const widen = (
        <button type="button" className="button-link small" aria-expanded={wide} onClick={() => setWide(!wide)}>
            {wide ? 'Show less' : anchor.start === undefined ? "Show the file's changes" : 'Show the whole change'}
        </button>
    );
    if (shown.length === 0) return <div className="annotate-widen">{widen}</div>;
    return (
        <div className="annotate-excerpt">
            <CodeViewer
                rows={shown}
                format="diff"
                language={resolveLanguage('', undefined, anchor.file)}
                label={`The change at ${anchor.file}`}
                tools={widen}
                {...(picked ? { selection: picked.selection } : marked ? { selection: marked } : {})}
                {...(editable ? { onSelect: (selection: LineSelection, at: SelectionBox) => setPicked({ selection, at }) } : {})}
            />
            {picked && (
                <PickedLines
                    file={anchor.file}
                    target={target}
                    picked={picked}
                    rework={rework}
                    onDone={() => setPicked(undefined)}
                />
            )}
        </div>
    );
}

/** How a rework left a comment's lines, as its card says. */
const FLAG_TITLES: Record<NonNullable<AnnotateComment['flag']>, string> = {
    changed: 'Code changed',
    orphaned: 'Lines gone'
};

/** Ask the agent, in one click, to rework the code as its opinion on `target` says. */
function ReworkButton({ target, opinion }: { target: string; opinion: string }) {
    const { send } = useActions();
    const [busy, track] = useBusy();
    return (
        <button
            type="button"
            className="button-secondary button-small"
            disabled={busy}
            onClick={() =>
                quietly(
                    track(
                        send({
                            type: 'comment.create',
                            anchor: { target },
                            intent: 'change',
                            text: `Rework it as you suggest: "${opinion}"`
                        })
                    )
                )
            }
        >
            Rework
        </button>
    );
}

/**
 * One comment as the PR's host will show it, on the code it sits on. The author drops it in one click or with the D key
 * while the card has focus, brings it back, rewords it in place or takes the agent's newer draft, and pushes back on the
 * comment or on lines they pick. The agent's opinion is folded under it and never posted. `rework` is off while the
 * PR's branch is not checked out.
 */
export function AnnotationCard({
    comment,
    snapshot,
    post,
    editable,
    rework
}: {
    comment: AnnotateComment;
    snapshot: number;
    post: PostRecord | undefined;
    editable: boolean;
    rework: boolean;
}) {
    const { send } = useActions();
    const [busy, track] = useBusy();
    const [editing, setEditing] = useState(false);
    const [text, setText] = useState(comment.text);
    const own = comment.source === 'note';
    const id = own ? comment.key.slice(5) : comment.annotationId!;
    const mark = (change: { dropped?: boolean; text?: string | null }) =>
        quietly(track(send({ type: 'annotation.mark', id, ...change })));
    const save = () =>
        quietly(
            track(
                own
                    ? send({ type: 'note.save', id, ...(comment.anchor ? { anchor: comment.anchor } : {}), text })
                    : send({ type: 'annotation.mark', id, text })
            ).then(() => setEditing(false))
        );
    const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.target !== event.currentTarget || event.key.toLowerCase() !== DROP_KEY) return;
        if (event.metaKey || event.ctrlKey || event.altKey || !editable || own) return;
        event.preventDefault();
        mark({ dropped: !comment.dropped });
    };
    return (
        // The card takes focus so the drop key reaches it; its own controls keep theirs.
        <div
            role="group"
            id={elementIdFor(comment.key)}
            className={`annotation-card${comment.dropped ? ' is-dropped' : ''}`}
            tabIndex={0}
            aria-keyshortcuts={editable && !own ? DROP_KEY.toUpperCase() : undefined}
            aria-label={`${own ? 'Your comment' : ANNOTATION_KIND_TITLES[comment.kind ?? 'why']} comment${comment.dropped ? ', dropped' : ''}`}
            onKeyDown={onKey}
        >
            <BitbucketComment
                round={snapshot}
                anchor={comment.placed}
                body={comment.body}
                target={comment.key}
                tag={
                    <span className="row annotation-tags">
                        <span className="chip">{own ? 'Yours' : ANNOTATION_KIND_TITLES[comment.kind ?? 'why']}</span>
                        {comment.reworded && <span className="chip">Reworded</span>}
                        {comment.flag && <span className="chip chip-attention">{FLAG_TITLES[comment.flag]}</span>}
                    </span>
                }
                excerpt={
                    comment.anchor && !comment.dropped ? (
                        <ChangeExcerpt
                            n={snapshot}
                            anchor={comment.anchor}
                            target={comment.key}
                            editable={editable}
                            rework={rework}
                        />
                    ) : null
                }
                editor={
                    editing ? (
                        <form
                            className="reaction-form"
                            onSubmit={(event) => {
                                event.preventDefault();
                                save();
                            }}
                        >
                            <CommentEditor
                                id={`edit-${comment.key}`}
                                label="Reword the comment"
                                value={text}
                                signed={false}
                                onChange={setText}
                            />
                            <div className="row">
                                <button type="submit" className="button-primary button-small" disabled={busy || !text.trim()}>
                                    Save
                                </button>
                                <button type="button" className="button-text" onClick={() => setEditing(false)}>
                                    Cancel
                                </button>
                            </div>
                        </form>
                    ) : undefined
                }
            >
                {comment.offered && editable && !comment.dropped && (
                    <div className="annotation-offered">
                        <span className="small strong">The agent redrafted it after a rework:</span>
                        <div className="bb-body">
                            <BitbucketMarkdown source={comment.offered} />
                        </div>
                        <button type="button" className="button-link small" disabled={busy} onClick={() => mark({ text: null })}>
                            Use it
                        </button>
                    </div>
                )}
                {comment.opinion && !comment.dropped && (
                    <details className="annotation-opinion">
                        <summary className="small strong">The agent's opinion, never posted</summary>
                        <p className="small">{comment.opinion}</p>
                        {editable && rework && <ReworkButton target={comment.key} opinion={comment.opinion} />}
                    </details>
                )}
                <footer className="bb-foot">
                    {editable && !own && (
                        <button
                            type="button"
                            className="button-secondary button-small"
                            title={`${comment.dropped ? 'Bring it back' : 'Drop it'} (${DROP_KEY.toUpperCase()})`}
                            disabled={busy}
                            onClick={() => mark({ dropped: !comment.dropped })}
                        >
                            {comment.dropped ? 'Bring it back' : 'Drop'}
                        </button>
                    )}
                    {editable && !comment.dropped && !editing && (
                        <button
                            type="button"
                            className="button-link small"
                            onClick={() => {
                                setText(comment.text);
                                setEditing(true);
                            }}
                        >
                            {own ? 'Edit' : 'Reword'}
                        </button>
                    )}
                    {editable && comment.reworded && !comment.dropped && (
                        <button type="button" className="button-link small" disabled={busy} onClick={() => mark({ text: null })}>
                            Back to the agent's words
                        </button>
                    )}
                    {editable && own && (
                        <button
                            type="button"
                            className="button-link small"
                            disabled={busy}
                            onClick={() => quietly(track(send({ type: 'note.delete', id })))}
                        >
                            Delete
                        </button>
                    )}
                    {editable && rework && !own && !comment.dropped && (
                        <button
                            type="button"
                            className="button-link small"
                            onClick={(event) => commentOnWhole(comment.key, 'change', event.currentTarget)}
                        >
                            Push back
                        </button>
                    )}
                    {post?.id !== undefined && !post.error && (
                        <span className="small posted-mark">
                            <CheckIcon /> {post.resolved ? 'Posted and resolved' : 'Posted'}
                        </span>
                    )}
                    {post?.dropped && <span className="small muted">Not posted: you dropped it when its lines changed</span>}
                    {post?.error && (
                        <span className="small error-text" role="alert">
                            <WarningIcon size={13} /> {post.error}
                        </span>
                    )}
                </footer>
            </BitbucketComment>
        </div>
    );
}

/**
 * One of the agent's suggestions: an opinion about lines with no comment, such as a leftover debug line. It is listed
 * apart from the comments and never posted; Rework asks the agent to act on it, and the author can push back on it.
 */
export function SuggestionCard({
    suggestion,
    snapshot,
    editable,
    rework
}: {
    suggestion: AnnotationRecord;
    snapshot: number;
    editable: boolean;
    rework: boolean;
}) {
    const target = `annotation:${suggestion.id}`;
    return (
        <article className="bb-card annotation-suggestion" id={elementIdFor(target)}>
            <header className="bb-file-head">
                <span className="mono truncate">
                    {suggestion.anchor.file}
                    {suggestion.anchor.start === undefined
                        ? ''
                        : `:${suggestion.anchor.start}${suggestion.anchor.end && suggestion.anchor.end !== suggestion.anchor.start ? `-${suggestion.anchor.end}` : ''}`}
                </span>
                <span className="chip">Suggestion</span>
            </header>
            <ChangeExcerpt n={snapshot} anchor={suggestion.anchor} target={target} editable={editable} rework={rework} />
            <div className="bb-comment">
                <div className="bb-comment-main">
                    <span className="strong">The agent suggests</span>
                    <div className="bb-body" data-anchor-target={target}>
                        <BitbucketMarkdown source={suggestion.text} />
                    </div>
                </div>
            </div>
            {editable && rework && (
                <footer className="bb-foot">
                    <ReworkButton target={target} opinion={suggestion.text} />
                    <button
                        type="button"
                        className="button-link small"
                        onClick={(event) => commentOnWhole(target, 'change', event.currentTarget)}
                    >
                        Push back
                    </button>
                </footer>
            )}
        </article>
    );
}
