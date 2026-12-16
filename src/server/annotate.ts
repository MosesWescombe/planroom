import isEqual from 'lodash/isEqual.js';
import {
    type AnnotateRecord,
    type AnnotationRecord,
    currentSnapshot,
    type Density,
    liveAnnotation,
    postableComments,
    type SnapshotRecord
} from '../shared/annotate.js';
import type { AgentEvent, NewLoggedEvent, PageRequest } from '../shared/events.js';
import type { MovedBlock } from '../shared/readthrough.js';
import { ownRecord } from '../shared/records.js';
import { type ChangedFile, type CodeAnchor, describeCodeAnchor, MAX_QUOTED_LINES, type NoteRecord } from '../shared/review.js';
import type { SessionState } from '../shared/state.js';
import type { ActivityEntry } from '../shared/view.js';
import type { BatchResult } from './agentApply.js';
import { type Draft, reject } from './draft.js';
import type { PullRequestClient } from './hosts.js';
import { buildLineIndex } from './lineIndex.js';
import type { PageContext, PageOutcome } from './pageApply.js';
import {
    asPreviewed,
    fetchedHead,
    type HeadCheck,
    type HeadState,
    onChangedLines,
    type PostChoice,
    reason,
    sendComments
} from './posting.js';
import { pullRequestOf, type ResolvedTarget } from './review.js';
import {
    changedFiles,
    commitOf,
    currentBranch,
    deleteRefs,
    diffHunks,
    fileAt,
    type Hunk,
    isAncestor,
    keepRef,
    mergeBase,
    snapshotWorkingCopy,
    treeOf
} from './worktree.js';

/**
 * Annotate on the server: the agent's events and the page's requests for an annotation, its snapshots of the author's
 * working copy, the head check that compares code rather than commits, and Post. The agent writes only `annotations`
 * and the page only `annotationMarks` and `notes`, so a re-draft never undoes the author's drop or reword.
 */

// ---------------------------------------------------------------- snapshots

/** The ref prefix that keeps an annotation's snapshots from garbage collection. */
export function snapshotRefs(id: string): string {
    return `refs/planroom/annotate/${id}/`;
}

/** Snapshot `n` of `commit`: its diff from where it left `base`, and its line index. */
async function snapshotOf(
    repoRoot: string,
    n: number,
    commit: string,
    base: string,
    why: string,
    now: string
): Promise<SnapshotRecord> {
    const from = await mergeBase(repoRoot, base, commit);
    return {
        n,
        commit,
        base: from,
        files: await changedFiles(repoRoot, from, commit),
        index: await buildLineIndex(repoRoot, from, commit),
        reason: why,
        at: now
    };
}

/** The branch the annotation's changes are on: the PR's source branch, or the local branch itself. */
function sourceBranch(target: Pick<ResolvedTarget, 'target' | 'source'>): string | undefined {
    return target.source ?? (target.target.kind === 'branch' ? target.target.branch : undefined);
}

/** Why rework is off in `repoRoot`, or undefined when the annotation's branch is checked out there. */
export async function reworkOff(repoRoot: string, branch: string | undefined): Promise<string | undefined> {
    const here = await currentBranch(repoRoot);
    if (branch !== undefined && here === branch) return undefined;
    return `Rework needs ${branch ?? 'the branch'} checked out, and this checkout is on ${here ?? 'a detached HEAD'}: the comments are on the branch's last commit`;
}

/**
 * A new annotation of `resolved`, at the density the author chose last. With its branch checked out, the first snapshot
 * is of the working copy, so edits not yet committed are annotated too; on any other branch it is the branch's last
 * commit and rework is off.
 */
export async function freshAnnotate(
    repoRoot: string,
    resolved: ResolvedTarget,
    density: Density,
    now: string
): Promise<AnnotateRecord> {
    const { id, target, title, description, author, link, source, destination } = resolved;
    const off = await reworkOff(repoRoot, sourceBranch(resolved));
    const commit = off ? resolved.head : await snapshotWorkingCopy(repoRoot, `Planroom annotate ${id} snapshot 1`);
    await keepRef(repoRoot, `${snapshotRefs(id)}1`, commit);
    return {
        target,
        title,
        description,
        ...(author ? { author } : {}),
        ...(link ? { link } : {}),
        ...(source ? { source } : {}),
        ...(destination ? { destination } : {}),
        ...(off ? { reworkOff: off } : {}),
        density,
        snapshots: [await snapshotOf(repoRoot, 1, commit, resolved.base, 'the annotation started', now)],
        posts: {}
    };
}

/** What a snapshot did: whether it took one, and the comments it moved, flagged as changed, or left on no lines. */
export interface SnapshotResult {
    taken: boolean;
    snapshot: number;
    moved: string[];
    flagged: string[];
    orphaned: string[];
    /** The server's hint of code that moved, to confirm by reading. */
    moves: string[];
}

/** One comment's anchor after a rework: where it is now, and how the rework left its lines. */
interface Followed {
    anchor: CodeAnchor;
    moved: boolean;
    flag?: 'changed' | 'orphaned';
}

/** Where one old line is after `hunks`: shifted, inside a hunk that rewrote it, or deleted with nothing in its place. */
function mapLine(hunks: readonly Hunk[], line: number): { line: number; rewritten: boolean; deleted: boolean } {
    let offset = 0;
    for (const hunk of hunks) {
        // A pure insertion goes after old line `oldStart`.
        if (hunk.oldCount === 0) {
            if (hunk.oldStart < line) offset += hunk.newCount;
            else break;
            continue;
        }
        if (line < hunk.oldStart) break;
        if (line >= hunk.oldStart + hunk.oldCount) {
            offset += hunk.newCount - hunk.oldCount;
            continue;
        }
        if (hunk.newCount === 0) return { line: hunk.newStart + 1, rewritten: false, deleted: true };
        return { line: hunk.newStart + Math.min(line - hunk.oldStart, hunk.newCount - 1), rewritten: true, deleted: false };
    }
    return { line: line + offset, rewritten: false, deleted: false };
}

/**
 * Where old lines `start` to `end` are after `hunks`, the way a code host moves a comment between versions: shifted
 * with the lines around them, `changed` when a hunk rewrote any of them or inserted lines among them, `gone` when every
 * one was deleted with nothing in its place.
 */
export function mapSpan(
    hunks: readonly Hunk[],
    start: number,
    end: number
): { start: number; end: number; changed: boolean; gone: boolean } {
    const lines = Array.from({ length: end - start + 1 }, (_, at) => mapLine(hunks, start + at));
    const inserted = hunks.some((hunk) => hunk.oldCount === 0 && hunk.oldStart >= start && hunk.oldStart < end);
    const first = lines[0]!.line;
    return {
        start: first,
        end: Math.max(first, lines[lines.length - 1]!.line),
        changed: inserted || lines.some((line) => line.rewritten || line.deleted),
        gone: lines.every((line) => line.deleted)
    };
}

/**
 * Where `anchor`, written on `from`, is at `to`: moved with its lines through the diff between them, flagged `changed`
 * when the rework rewrote them and `orphaned`, on the whole file, when it deleted them or the file.
 */
async function follow(repoRoot: string, from: SnapshotRecord, to: SnapshotRecord, anchor: CodeAnchor): Promise<Followed> {
    // The old side reads from the base, which a rework leaves alone.
    if (anchor.side === 'old') return { anchor, moved: false, ...(from.base === to.base ? {} : { flag: 'changed' }) };
    const hunks = await diffHunks(repoRoot, from.commit, to.commit, anchor.file);
    if (!hunks) return { anchor: { file: anchor.file, side: anchor.side }, moved: anchor.start !== undefined, flag: 'orphaned' };
    if (anchor.start === undefined) return { anchor, moved: false };
    const span = mapSpan(hunks, anchor.start, anchor.end ?? anchor.start);
    if (span.gone) return { anchor: { file: anchor.file, side: anchor.side }, moved: true, flag: 'orphaned' };
    const next: CodeAnchor = { ...anchor, start: span.start, ...(anchor.end !== undefined ? { end: span.end } : {}) };
    return { anchor: next, moved: !isEqual(next, anchor), ...(span.changed ? { flag: 'changed' } : {}) };
}

/** The code `anchor` names at `commit`, cut to what a comment quotes; none for a whole file. */
export async function quotedAt(repoRoot: string, snapshot: SnapshotRecord, anchor: CodeAnchor): Promise<string[] | undefined> {
    if (anchor.start === undefined) return undefined;
    const old = anchor.side === 'old';
    const file = old ? (snapshot.files.find((changed) => changed.path === anchor.file)?.from ?? anchor.file) : anchor.file;
    const lines = await fileAt(repoRoot, old ? snapshot.base : snapshot.commit, file);
    const end = Math.min(anchor.end ?? anchor.start, anchor.start + MAX_QUOTED_LINES - 1);
    const code = lines?.slice(anchor.start - 1, end);
    return code?.length ? code : undefined;
}

/** The moves the server's line index found, as the agent reads them: `from (old) -> to`. */
export function moveHints(snapshot: Pick<SnapshotRecord, 'index'>): string[] {
    const span = ([start, end]: [number, number]) => (start === end ? `${start}` : `${start}-${end}`);
    return (snapshot.index?.moves ?? []).map(
        (move: MovedBlock) => `${move.from.file}:${span(move.from.lines)} (old) -> ${move.to.file}:${span(move.to.lines)}`
    );
}

/**
 * Snapshot the working copy after a rework and move every comment with its lines, in `draft`. A working copy with the
 * same code as the last snapshot takes none. Runs in the session's queue, before the rest of the agent's batch.
 */
export async function takeSnapshot(repoRoot: string, id: string, draft: Draft, why: string): Promise<SnapshotResult> {
    const annotate = draft.state.annotate ?? reject('There is no annotation open');
    if (annotate.reworkOff) reject(annotate.reworkOff, 'events');
    const previous = currentSnapshot(annotate);
    const none = { moved: [], flagged: [], orphaned: [] };
    const commit = await snapshotWorkingCopy(repoRoot, `Planroom annotate ${id} snapshot ${previous.n + 1}`);
    if ((await treeOf(repoRoot, commit)) === (await treeOf(repoRoot, previous.commit)))
        return { taken: false, snapshot: previous.n, ...none, moves: moveHints(previous) };
    const n = previous.n + 1;
    await keepRef(repoRoot, `${snapshotRefs(id)}${n}`, commit);
    const snapshot = await snapshotOf(repoRoot, n, commit, previous.base, why, draft.now);
    draft.setAnnotate({ ...annotate, snapshots: [...annotate.snapshots, snapshot] });

    const result: SnapshotResult = { taken: true, snapshot: n, ...none, moves: moveHints(snapshot) };
    for (const annotation of Object.values(draft.state.annotations)) {
        if (annotation.withdrawn) continue;
        const followed = await follow(repoRoot, previous, snapshot, annotation.anchor);
        const code = await quotedAt(repoRoot, snapshot, followed.anchor);
        const flag = followed.flag ?? annotation.flag;
        const { code: _code, flag: _flag, ...rest } = annotation;
        draft.putAnnotation({
            ...rest,
            anchor: followed.anchor,
            snapshot: n,
            ...(code ? { code } : {}),
            ...(flag ? { flag } : {})
        });
        if (followed.moved) result.moved.push(annotation.id);
        if (followed.flag === 'changed') result.flagged.push(annotation.id);
        if (followed.flag === 'orphaned') result.orphaned.push(annotation.id);
    }
    for (const note of Object.values(draft.state.notes)) {
        if (!note.anchor) continue;
        const followed = await follow(repoRoot, previous, snapshot, note.anchor);
        const code = await quotedAt(repoRoot, snapshot, followed.anchor);
        const { code: _code, ...rest } = note;
        draft.putNote({ ...rest, anchor: followed.anchor, round: n, ...(code ? { code } : {}) });
    }
    draft.note({
        title: `Took snapshot ${n}`,
        detail: [
            why,
            result.moved.length ? `${result.moved.length} moved` : '',
            result.flagged.length ? `${result.flagged.length} with changed code` : '',
            result.orphaned.length ? `${result.orphaned.length} lost their lines` : ''
        ]
            .filter(Boolean)
            .join(', ')
    });
    return result;
}

/** Delete an annotation's snapshot refs, when its session ends. */
export async function dropSnapshots(repoRoot: string, id: string): Promise<void> {
    await deleteRefs(repoRoot, snapshotRefs(id));
}

// ---------------------------------------------------------------- the head check

/**
 * Annotate's head check: the PR has the snapshot when the PR head's code is the snapshot's, whatever the commit. When
 * the PR head is in the history the snapshot was taken on, the snapshot is not pushed yet. Otherwise the head moved on.
 */
export const treeCheck: HeadCheck = {
    async check(repoRoot, placedOn, info) {
        const head = await fetchedHead(repoRoot, info);
        if ((await treeOf(repoRoot, head)) === (await treeOf(repoRoot, placedOn))) return { state: 'same' };
        const parent = await commitOf(repoRoot, `${placedOn}^`);
        if (parent && (await isAncestor(repoRoot, head, parent))) return { state: 'behind' };
        return { state: 'moved', head };
    }
};

// ---------------------------------------------------------------- the agent's events

type Fail = (index: number, path: string, message: string) => void;

/** Whether `file` is in the snapshot's diff, by its path or a renamed file's old path. */
function inDiff(files: readonly ChangedFile[], file: string): boolean {
    return files.some((changed) => changed.path === file || changed.from === file);
}

/** The annotation an agent event writes to, or a failure when it is posted or there is none. */
function openAnnotate(draft: Draft, index: number, fail: Fail): AnnotateRecord | undefined {
    const annotate = draft.state.annotate;
    if (!annotate) fail(index, '.type', 'there is no annotation open');
    else if (annotate.postedAt) fail(index, '.type', 'the comments are posted, so this annotation is read-only. Stop.');
    else return annotate;
    return undefined;
}

/**
 * Apply one of annotate's own agent events. `snapshot.take` was taken by the session before the batch, so it only
 * reports here. `quoted` is the code each annotation's anchor names, read by the session from the last snapshot.
 */
export function applyAnnotateEvent(
    draft: Draft,
    event: Extract<AgentEvent, { type: 'scope.set' | 'annotation.upsert' | 'annotation.withdraw' | 'snapshot.take' }>,
    index: number,
    fail: Fail,
    result: BatchResult,
    quoted: ReadonlyMap<string, string[]>
): void {
    const annotate = openAnnotate(draft, index, fail);
    if (!annotate) return;
    const now = draft.now;
    switch (event.type) {
        case 'scope.set': {
            if (annotate.scope?.editedAt) {
                fail(
                    index,
                    '.scope',
                    'the author edited the scope: work from their version, and reply in a thread to suggest a change'
                );
                return;
            }
            const changed = !isEqual(annotate.scope, event.scope);
            if (changed) {
                draft.setAnnotate({ ...annotate, scope: event.scope });
                draft.note({
                    title: event.scope.ticket ? `Set the scope from ${event.scope.ticket}` : 'Found no ticket',
                    ...(event.scope.title ? { detail: event.scope.title } : {})
                });
            }
            result.applied.push({ index, type: event.type, ref: 'scope', changed });
            return;
        }
        case 'annotation.upsert': {
            const { annotation } = event;
            const snapshot = currentSnapshot(annotate);
            if (!inDiff(snapshot.files, annotation.anchor.file)) {
                fail(index, '.annotation.anchor.file', `${annotation.anchor.file} is not in snapshot ${snapshot.n}'s diff`);
                return;
            }
            if (annotation.from && !inDiff(snapshot.files, annotation.from.file)) {
                fail(index, '.annotation.from.file', `${annotation.from.file} is not in snapshot ${snapshot.n}'s diff`);
                return;
            }
            const code = quoted.get(annotation.id);
            if (annotation.anchor.start !== undefined && !code) {
                fail(
                    index,
                    '.annotation.anchor.start',
                    `${describeCodeAnchor(annotation.anchor)} names no lines of the file in snapshot ${snapshot.n}`
                );
                return;
            }
            const existing = ownRecord(draft.state.annotations, annotation.id);
            const content = JSON.parse(JSON.stringify(annotation)) as typeof annotation;
            const same =
                existing &&
                !existing.withdrawn &&
                existing.snapshot === snapshot.n &&
                isEqual(
                    { ...content },
                    {
                        id: existing.id,
                        kind: existing.kind,
                        anchor: existing.anchor,
                        text: existing.text,
                        ...(existing.from ? { from: existing.from } : {}),
                        ...(existing.opinion ? { opinion: existing.opinion } : {})
                    }
                );
            if (!same) {
                const record: AnnotationRecord = {
                    ...content,
                    version: (existing?.version ?? 0) + 1,
                    snapshot: snapshot.n,
                    ...(code ? { code } : {}),
                    createdAt: existing?.createdAt ?? now,
                    updatedAt: now
                };
                draft.putAnnotation(record);
                draft.note({
                    title: `${existing && !existing.withdrawn ? 'Re-drafted' : 'Drafted'} ${annotation.kind === 'suggestion' ? 'a suggestion' : 'a comment'}`,
                    detail: describeCodeAnchor(annotation.anchor),
                    ref: `annotation:${annotation.id}`
                });
            }
            result.applied.push({
                index,
                type: event.type,
                ref: annotation.id,
                version: draft.state.annotations[annotation.id]?.version,
                changed: !same
            });
            return;
        }
        case 'annotation.withdraw': {
            const existing = ownRecord(draft.state.annotations, event.id);
            if (!existing) {
                fail(index, '.id', `there is no annotation ${event.id}`);
                return;
            }
            const changed = existing.withdrawn !== event.reason;
            if (changed) {
                draft.putAnnotation({ ...existing, withdrawn: event.reason, version: existing.version + 1, updatedAt: now });
                draft.note({
                    title: 'Withdrew a comment',
                    detail: event.reason,
                    ref: `annotation:${existing.id}`,
                    kind: 'closed'
                });
            }
            result.applied.push({ index, type: event.type, ref: event.id, changed });
            return;
        }
        case 'snapshot.take': {
            result.applied.push({
                index,
                type: event.type,
                ref: `snapshot ${currentSnapshot(annotate).n}`,
                changed: Boolean(result.snapshot?.taken)
            });
            return;
        }
    }
}

// ---------------------------------------------------------------- the page's requests

/** Log something the author did; the activity feed keeps these quiet. */
function noteYours(draft: Draft, entry: Omit<ActivityEntry, 'id' | 'at' | 'kind'>): void {
    draft.note({ ...entry, kind: 'yours' });
}

/** The annotation a page request changes, refused once posted or while Post runs. */
function editable(draft: Draft): AnnotateRecord {
    const annotate = draft.state.annotate ?? reject('There is no annotation open');
    if (annotate.postedAt) reject('The comments are posted; this annotation is read-only.');
    if (annotate.posting?.state === 'posting') reject('Post is running; wait for it to finish');
    return annotate;
}

/** The next id for a comment of the author's own. */
function nextNoteId(draft: Draft): string {
    const counters = { ...draft.state.counters, note: draft.state.counters.note + 1 };
    draft.state.counters = counters;
    return `N-${counters.note}`;
}

/** Apply one of an annotation's own page requests, or a note or the switch to a PR. */
export function applyAnnotateRequest(draft: Draft, request: PageRequest, context: PageContext): PageOutcome {
    const { now, state } = draft;
    const annotate = editable(draft);
    switch (request.type) {
        case 'scope.edit': {
            draft.setAnnotate({ ...annotate, scope: { ...request.scope, editedAt: now } });
            noteYours(draft, {
                title: 'You corrected the scope',
                ...(request.scope.ticket ? { detail: request.scope.ticket } : {})
            });
            return { event: { type: 'scope.edit', scope: request.scope } };
        }
        case 'annotation.mark': {
            const annotation = liveAnnotation(state, request.id) ?? reject(`there is no comment ${request.id}`, 'id', 404);
            if (annotation.kind === 'suggestion')
                reject('A suggestion is never posted, so it has nothing to drop or reword', 'id', 400);
            const current = state.annotationMarks[annotation.id];
            const dropped = request.dropped ?? current?.dropped ?? false;
            const asked = request.text === null ? undefined : (request.text ?? current?.text);
            const text = asked !== undefined && asked !== annotation.text ? asked : undefined;
            const version = typeof request.text === 'string' ? annotation.version : (current?.version ?? annotation.version);
            draft.putAnnotationMark(
                annotation.id,
                dropped || text !== undefined
                    ? { ...(dropped ? { dropped: true } : {}), ...(text !== undefined ? { text } : {}), version, at: now }
                    : null
            );
            noteYours(draft, {
                title:
                    request.dropped === true
                        ? 'You dropped a comment'
                        : request.dropped === false
                          ? 'You brought a comment back'
                          : text !== undefined
                            ? 'You reworded a comment'
                            : 'You went back to the drafted words',
                detail: describeCodeAnchor(annotation.anchor),
                ref: `annotation:${annotation.id}`
            });
            return {
                event: {
                    type: 'annotation.mark',
                    id: annotation.id,
                    dropped,
                    reworded: text !== undefined,
                    ...(text !== undefined ? { text } : {})
                }
            };
        }
        case 'density.set': {
            if (annotate.density === request.density) return {};
            draft.setAnnotate({ ...annotate, density: request.density });
            noteYours(draft, { title: `You set the density to ${request.density}` });
            return {
                density: request.density,
                event: { type: 'density.set', density: request.density, from: annotate.density }
            };
        }
        case 'push.request': {
            if (annotate.reworkOff) reject(annotate.reworkOff);
            draft.setAnnotate({ ...annotate, pushRequestedAt: now });
            noteYours(draft, { title: 'You asked the agent to commit and push' });
            return { event: { type: 'push.request', ...(annotate.source ? { branch: annotate.source } : {}) } };
        }
        case 'head.check':
            if (annotate.target.kind !== 'pr') reject('A local branch has no pull request to check', 'type', 400);
            return { headCheck: true };
        case 'annotations.post': {
            if (annotate.target.kind !== 'pr')
                reject('A local branch has nothing to post to: copy the comments as Markdown instead', 'type', 400);
            const moved = annotate.posting?.state === 'moved' ? (annotate.posting.moved?.keys ?? []) : [];
            const unchosen = moved.filter((key) => !request.choices?.[key]);
            if (unchosen.length)
                reject(
                    `Choose re-anchor, drop or post anyway for ${unchosen.join(', ')}, on lines the PR changed since`,
                    'choices',
                    400
                );
            if (postableComments(state).length === 0) reject('There is nothing to post');
            draft.setAnnotate({
                ...annotate,
                posting: { state: 'posting', at: now, ...(annotate.posting?.moved ? { moved: annotate.posting.moved } : {}) }
            });
            noteYours(draft, { title: 'You posted the comments' });
            return { post: request.choices ?? {} };
        }
        case 'note.save': {
            const snapshot = currentSnapshot(annotate);
            if (request.anchor && !inDiff(snapshot.files, request.anchor.file))
                reject(`${request.anchor.file} is not in the diff`, 'anchor.file', 400);
            const existing = request.id === undefined ? undefined : ownRecord(state.notes, request.id);
            if (request.id !== undefined && !existing) reject(`there is no comment ${request.id}`, 'id', 404);
            if (existing && annotate.posts[`note:${existing.id}`]?.id !== undefined) reject('That comment is already posted');
            const note: NoteRecord = {
                id: existing?.id ?? nextNoteId(draft),
                round: snapshot.n,
                ...(request.anchor ? { anchor: request.anchor } : {}),
                text: request.text,
                ...(context.code ? { code: context.code } : {}),
                at: now,
                createdAt: existing ? (existing.createdAt ?? existing.at) : now
            };
            draft.putNote(note);
            if (!existing)
                noteYours(draft, {
                    title: 'You wrote a comment',
                    ...(request.anchor ? { detail: describeCodeAnchor(request.anchor) } : {})
                });
            return {};
        }
        case 'note.delete': {
            const existing = ownRecord(state.notes, request.id) ?? reject(`there is no comment ${request.id}`, 'id', 404);
            if (annotate.posts[`note:${existing.id}`]?.id !== undefined) reject('That comment is already posted');
            draft.removeNote(existing.id);
            return {};
        }
        case 'note.restore': {
            const note =
                context.deleted ?? reject(`There is no comment ${request.id} deleted in this session to bring back`, 'id', 404);
            if (ownRecord(state.notes, note.id)) reject(`Comment ${note.id} is already back`, 'id', 409);
            draft.putNote(note);
            return {};
        }
        case 'review.retarget': {
            const resolved = context.retarget;
            if (annotate.target.kind !== 'branch') reject('This annotation already posts to a pull request', 'type', 409);
            if (resolved?.target.kind !== 'pr') reject('The pull request was not resolved', 'pr', 400);
            const { target, title, description, author, link, source, destination } = resolved;
            draft.setAnnotate({
                ...annotate,
                target,
                switched: { branch: annotate.target.branch, at: now },
                title,
                description,
                ...(author ? { author } : {}),
                ...(link ? { link } : {}),
                ...(source ? { source } : {}),
                ...(destination ? { destination } : {})
            });
            noteYours(draft, { title: `You switched to pull request ${target.number}`, detail: title });
            return { event: { type: 'review.retarget', target, title, ...(link ? { link } : {}) } };
        }
        default:
            return reject(`An annotation has no ${request.type}`, 'type', 400);
    }
}

// ---------------------------------------------------------------- Post

/** What annotate's Post needs from its session. */
export interface AnnotatePostingContext {
    repoRoot: string;
    client: PullRequestClient;
    state: () => SessionState;
    change: (fn: (draft: Draft) => NewLoggedEvent | undefined) => Promise<void>;
    closed: () => boolean;
}

/** Store where the PR's head stands against the last snapshot. */
function headPatch(draft: Draft, head: HeadState): void {
    const annotate = draft.state.annotate;
    if (!annotate) return;
    draft.setAnnotate({
        ...annotate,
        head: { state: head.state, ...(head.state === 'moved' ? { commit: head.head } : {}), at: draft.now }
    });
}

/** Check the PR's head against the last snapshot and store where it stands; a failure is logged, not thrown. */
export async function checkHead(context: AnnotatePostingContext): Promise<void> {
    const annotate = context.state().annotate;
    const pr = annotate ? pullRequestOf(annotate.target) : undefined;
    if (!annotate || !pr || annotate.postedAt) return;
    try {
        const info = await context.client.pullRequest(pr);
        const head = await treeCheck.check(context.repoRoot, currentSnapshot(annotate).commit, info);
        await context.change((draft) => {
            headPatch(draft, head);
            return undefined;
        });
    } catch (error) {
        console.error(`planroom: could not check the pull request's head: ${reason(error)}`);
    }
}

/**
 * Post the kept comments live and resolved: no drafts, no summary and no tasks, each placed as the page showed it and
 * resolved once created, so reviewers read them as notes rather than open questions. Waits while the PR has not got the
 * last snapshot's code, and asks the author about comments on lines the PR changed since. Records each comment's id as
 * the host returns it, so a retry sends only what failed or was never sent, and only resolves one already created.
 */
export async function postAnnotations(context: AnnotatePostingContext, choices: Record<string, PostChoice>): Promise<void> {
    const { repoRoot, client } = context;
    const stopWith = (posting: AnnotateRecord['posting'], head?: HeadState) =>
        context.change((draft) => {
            const annotate = draft.state.annotate!;
            const { posting: _posting, ...rest } = annotate;
            draft.setAnnotate({ ...rest, ...(posting ? { posting } : {}) });
            if (head) headPatch(draft, head);
            return undefined;
        });
    try {
        const state = context.state();
        const annotate = state.annotate!;
        const pr = pullRequestOf(annotate.target)!;
        const snapshot = currentSnapshot(annotate);
        const comments = postableComments(state);
        const info = await client.pullRequest(pr);
        const head = await treeCheck.check(repoRoot, snapshot.commit, info);
        const at = new Date().toISOString();
        if (head.state === 'behind') {
            await stopWith({ state: 'behind', at }, head);
            return;
        }
        let movedTo: string | undefined;
        if (head.state === 'moved') {
            movedTo = head.head;
            const keys = await onChangedLines(repoRoot, snapshot.commit, annotate.posts, movedTo, comments);
            if (keys.some((key) => !choices[key])) {
                await stopWith({ state: 'moved', at, moved: { head: movedTo, keys } }, head);
                return;
            }
        }
        const ends = { base: snapshot.base, head: snapshot.commit };
        const sent = await sendComments(repoRoot, client, {
            pr,
            comments,
            sent: annotate.posts,
            pending: false,
            resolve: true,
            choices,
            place: asPreviewed(repoRoot, ends, movedTo),
            record: (key, post) =>
                context.change((draft) => {
                    const current = draft.state.annotate!;
                    draft.setAnnotate({ ...current, posts: { ...current.posts, [key]: post } });
                    return undefined;
                }),
            closed: context.closed
        });
        if (!sent) return;
        const failed = comments.filter((comment) => sent[comment.key]?.error !== undefined).map((comment) => comment.key);
        const posted = comments.filter((comment) => sent[comment.key]?.id !== undefined && !sent[comment.key]?.error).length;
        await context.change((draft) => {
            const current = draft.state.annotate!;
            const { posting: _posting, ...rest } = current;
            const done = failed.length === 0;
            draft.setAnnotate({
                ...rest,
                ...(done ? { postedAt: draft.now } : { posting: { state: 'partial', at: draft.now } }),
                head: { state: head.state, ...(movedTo ? { commit: movedTo } : {}), at: draft.now }
            });
            draft.note({
                title: done ? `Posted ${posted} comment${posted === 1 ? '' : 's'}` : `Posted ${posted} of ${comments.length}`,
                ...(failed.length ? { detail: `${failed.length} failed: retry to send only those` } : {}),
                ...(done ? {} : { kind: 'attention' as const })
            });
            return { type: 'annotate.posted', posted, total: comments.length, failed };
        });
    } catch (error) {
        await stopWith({ state: 'error', at: new Date().toISOString(), error: reason(error) });
    }
}
