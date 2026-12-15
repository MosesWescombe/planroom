import type { NewLoggedEvent } from '../shared/events.js';
import type { LineIndex } from '../shared/readthrough.js';
import {
    type CodeAnchor,
    commentBody,
    currentRound,
    type DerivedComment,
    deriveComments,
    HOSTS,
    looseOpening,
    type PostRecord,
    placement,
    type RoundRecord
} from '../shared/review.js';
import type { SessionState } from '../shared/state.js';
import type { Draft } from './draft.js';
import { HostError, type PullRequestClient, type PullRequestInfo, type PullRequestRef } from './hosts.js';
import { buildLineIndex } from './lineIndex.js';
import { fetchPullRequestCommits, pullRequestOf, reanchor } from './review.js';
import { changedLines, commitOf, fetchBranch, fileAt } from './worktree.js';

/**
 * Post: the Planroom server sends a round's comments to the PR's host from the same records, through the same
 * derivation, the preview renders, so each body sent is the body the reviewer saw. It checks the PR head first, records
 * each comment's id the moment the host returns it, and a retry sends only what failed.
 */

/** What posting needs from its session. */
export interface PostingContext {
    repoRoot: string;
    client: PullRequestClient;
    /** The session's committed state now. */
    state: () => SessionState;
    /** Apply a change through a draft, persisted before it resolves, logging the event it returns. */
    change: (fn: (draft: Draft) => NewLoggedEvent | undefined) => Promise<void>;
    /** Whether the session closed, which stops posting. */
    closed: () => boolean;
}

/** What posting needs of a comment: its key, where it was written and placed, and the body to send. */
export type Postable = Pick<DerivedComment, 'key' | 'anchor' | 'placed' | 'body'>;

/** A diff's two ends: the commit its old side reads from, and the commit its new side reads from. */
export interface Ends {
    base: string;
    head: string;
}

/** The text of `anchor`'s last line, at `ends.head`, or `ends.base` for the old side; none for a whole file. */
async function lastLineOf(repoRoot: string, ends: Ends, anchor: CodeAnchor | undefined) {
    if (anchor?.start === undefined) return undefined;
    const lines = await fileAt(repoRoot, anchor.side === 'old' ? ends.base : ends.head, anchor.file);
    return lines?.[(anchor.end ?? anchor.start) - 1];
}

/** The pull request's diff as its host shows it: its ends and its line index, for placing comments on it. */
type PullRequestDiff = Ends & { index: LineIndex };

/**
 * A comment of the round a review was switched from its local branch to its PR in, followed across to the PR's diff:
 * its lines found again by their text and placed as posting places them there. One whose lines are gone posts loose,
 * quoting the code it was written on: on its file, or with its file gone, on the pull request as a whole.
 */
async function followed(
    repoRoot: string,
    round: RoundRecord,
    diff: PullRequestDiff,
    comment: DerivedComment,
    anyLine: boolean
): Promise<{ anchor?: CodeAnchor; body: string }> {
    const { anchor } = comment;
    if (!anchor) return { body: comment.body };
    const old = anchor.side === 'old';
    const found = await reanchor(repoRoot, old ? round.base : round.head, old ? diff.base : diff.head, anchor);
    const body = (opening: string) => commentBody(`${opening}${comment.content}`, comment.signed);
    if (!found || (anchor.start !== undefined && found.start === undefined))
        return { ...(found ? { anchor: found } : {}), body: body(looseOpening(anchor, comment.code, Boolean(found))) };
    const { placed, opening } = placement(diff.index, found, comment.code, anyLine);
    return { ...(placed ? { anchor: placed } : {}), body: body(opening) };
}

/** A task's text: the comment's first line of prose, cut to a task's length. */
function taskText(comment: DerivedComment): string {
    const line = comment.text.split('\n').find((candidate) => candidate.trim() && !candidate.startsWith('```')) ?? 'Follow up';
    const plain = line.replace(/^[#>*\-\s]+/, '').trim();
    return plain.length > 200 ? `${plain.slice(0, 199)}…` : plain;
}

/** An error in words for the page, never with a request's credentials, which no error here carries. */
export function reason(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/** Record one comment's outcome in the current round's posts. */
function record(key: string, post: PostRecord): (draft: Draft) => undefined {
    return (draft) => {
        const round = currentRound(draft.state.review!);
        draft.updateRound(round.n, (current) => ({ ...current, posts: { ...current.posts, [key]: post } }));
        return undefined;
    };
}

/**
 * The comments not yet sent that sit on lines changed between `placedOn`, the commit they were placed on, and `head`,
 * the one the pull request moved to: each needs its author to choose re-anchor, drop or post anyway.
 */
export async function onChangedLines(
    repoRoot: string,
    placedOn: string,
    posts: Record<string, PostRecord>,
    head: string,
    comments: readonly Postable[]
): Promise<string[]> {
    const keys: string[] = [];
    for (const comment of comments) {
        const { anchor } = comment;
        if (posts[comment.key]?.id !== undefined || !anchor || anchor.side === 'old') continue;
        if (!(await fileAt(repoRoot, head, anchor.file))) {
            keys.push(comment.key);
            continue;
        }
        if (anchor.start === undefined) continue;
        const { touched } = await changedLines(repoRoot, placedOn, head, anchor.file);
        for (let line = anchor.start; line <= (anchor.end ?? anchor.start); line += 1)
            if (touched.has(line)) {
                keys.push(comment.key);
                break;
            }
    }
    return keys;
}

/** How the author chose to treat one comment on lines the pull request changed since. */
export type PostChoice = 'reanchor' | 'drop' | 'anyway';

/**
 * Where the pull request stands against the code the comments were placed on: it has that code (`same`), it has not
 * got it yet (`behind`: the author has not pushed it), or it moved on to `head`, fetched here.
 */
export type HeadState = { state: 'same' } | { state: 'behind' } | { state: 'moved'; head: string };

/**
 * How Post knows the pull request still has the code its comments were placed on: a Strategy each session kind supplies.
 * A review compares commits; an annotation compares its snapshot's code with the head's.
 */
export interface HeadCheck {
    check(repoRoot: string, placedOn: string, info: PullRequestInfo): Promise<HeadState>;
}

/** The commit the pull request's source branch is at, fetched so its code can be read here. */
export async function fetchedHead(repoRoot: string, info: PullRequestInfo): Promise<string> {
    await fetchBranch(repoRoot, info.source.branch);
    const head = await commitOf(repoRoot, info.source.commit);
    if (!head) throw new Error(`the PR head moved to ${info.source.commit}, which could not be fetched`);
    return head;
}

/** A review's head check: the PR is where it was when its head commit is the reviewed one, and moved on otherwise. */
export const commitCheck: HeadCheck = {
    async check(repoRoot, placedOn, info) {
        if (placedOn.startsWith(info.source.commit)) return { state: 'same' };
        return { state: 'moved', head: await fetchedHead(repoRoot, info) };
    }
};

/** Where one comment is sent, with what body, and the diff ends its lines are read from. */
export interface Placed {
    anchor?: CodeAnchor;
    body: string;
    ends: Ends;
}

/**
 * Comments sent where the preview placed them: on their last line, or on the file for a line off the diff. One the
 * author chose to re-anchor moves to where its lines are at `movedTo`, the commit the pull request moved on to.
 */
export function asPreviewed(
    repoRoot: string,
    ends: Ends,
    movedTo: string | undefined
): (comment: Postable, choice: PostChoice | undefined) => Promise<Placed> {
    return async (comment, choice) => {
        const reanchored =
            choice === 'reanchor' && movedTo && comment.anchor
                ? await reanchor(repoRoot, ends.head, movedTo, comment.anchor)
                : undefined;
        const anchor =
            choice !== 'reanchor' || !movedTo || !comment.anchor
                ? comment.placed
                : comment.placed?.start === undefined && reanchored
                  ? { file: reanchored.file, side: reanchored.side }
                  : reanchored;
        return {
            ...(anchor ? { anchor } : {}),
            body: comment.body,
            ends: reanchored && movedTo ? { base: ends.base, head: movedTo } : ends
        };
    };
}

/** One Post's comments, what was sent of them before, and how to place each and record what happened to it. */
export interface Sending<T extends Postable> {
    pr: PullRequestRef;
    comments: readonly T[];
    /** What an earlier Post of the same comments sent, by key: a comment with an id or dropped is not sent again. */
    sent: Record<string, PostRecord>;
    /** Create each comment as a draft the author publishes on the host, where it has drafts. */
    pending: boolean;
    /** Resolve each comment as soon as it is created, so it posts resolved. */
    resolve?: boolean;
    choices: Record<string, PostChoice>;
    place: (comment: T, choice: PostChoice | undefined) => Promise<Placed>;
    /** The host's id of the comment a reply goes under, if it is one. */
    parentOf?: (comment: T) => number | undefined;
    /** Store one comment's outcome, persisted before it resolves. */
    record: (key: string, post: PostRecord) => Promise<void>;
    closed: () => boolean;
}

/**
 * Resolve a comment already on the host, keeping its id and its creation time. A comment the host says is resolved
 * already (Bitbucket answers 409) counts as resolved, so a retry after a lost answer does not fail. One that cannot be
 * resolved keeps an error, so a retry resolves it without creating it again.
 */
async function resolvePosted(
    client: PullRequestClient,
    pr: PullRequestRef,
    post: PostRecord & { id: number }
): Promise<PostRecord> {
    const { error: _error, ...rest } = post;
    try {
        await client.resolveComment(pr, post.id);
    } catch (error) {
        if (!(error instanceof HostError && error.status === 409))
            return { ...rest, error: `Posted, but not resolved: ${reason(error)}` };
    }
    return { ...rest, resolved: true };
}

/**
 * Create each comment not yet sent, in order, recording its id the moment the host returns it, so a retry sends only
 * what failed or was never sent. A comment the author chose to drop is recorded as dropped and never sent. With
 * `resolve`, each comment is resolved once created, and a retry resolves one that was created but not resolved.
 * Resolves with every comment's outcome, or with undefined when the session closed part way.
 */
export async function sendComments<T extends Postable>(
    repoRoot: string,
    client: PullRequestClient,
    sending: Sending<T>
): Promise<Record<string, PostRecord> | undefined> {
    const sent = { ...sending.sent };
    const resolve = async (key: string) => {
        const post = sent[key];
        if (!sending.resolve || post?.id === undefined || post.resolved) return;
        sent[key] = await resolvePosted(client, sending.pr, { ...post, id: post.id });
        await sending.record(key, sent[key]!);
    };
    for (const comment of sending.comments) {
        if (sending.closed()) return undefined;
        if (sent[comment.key]?.dropped) continue;
        if (sent[comment.key]?.id !== undefined) {
            await resolve(comment.key);
            continue;
        }
        const at = new Date().toISOString();
        const choice = sending.choices[comment.key];
        if (choice === 'drop') {
            sent[comment.key] = { body: comment.body, dropped: true, at };
            await sending.record(comment.key, sent[comment.key]!);
            continue;
        }
        const { anchor, body, ends } = await sending.place(comment, choice);
        const parent = sending.parentOf?.(comment);
        try {
            const lastLine = await lastLineOf(repoRoot, ends, anchor);
            const id = await client.createComment(sending.pr, {
                body,
                ...(anchor ? { anchor } : {}),
                ...(lastLine !== undefined ? { lastLine } : {}),
                ...(parent !== undefined ? { parent } : {}),
                pending: sending.pending
            });
            sent[comment.key] = { id, body, ...(anchor ? { anchor } : {}), at };
        } catch (error) {
            sent[comment.key] = { body, ...(anchor ? { anchor } : {}), error: reason(error), at };
        }
        await sending.record(comment.key, sent[comment.key]!);
        await resolve(comment.key);
    }
    return sent;
}

/**
 * Post the current round: check the head, then create each comment not yet sent, the summary last, then the tasks,
 * then resolve the earlier comments the reviewer confirmed. It never throws: the outcome lands in the round's
 * `posting`, `posts` and `postedAt`, and a `review.posted` event when it ran to the end.
 */
export async function postRound(context: PostingContext, choices: Record<string, PostChoice>): Promise<void> {
    const { repoRoot, client } = context;
    const stopWith = (patch: Pick<RoundRecord, 'posting'>) =>
        context.change((draft) => {
            draft.updateRound(currentRound(draft.state.review!).n, (current) => ({ ...current, ...patch }));
            return undefined;
        });
    try {
        const state = context.state();
        const review = state.review!;
        const pr = pullRequestOf(review.target)!;
        const host = HOSTS[pr.host];
        const round = currentRound(review);
        const comments = deriveComments(state, round.n);

        const info = await client.pullRequest(pr);
        // A round switched from its local branch follows its comments across to the PR's diff, asking nothing.
        let diff: PullRequestDiff | undefined;
        if (review.switched?.round === round.n) {
            const ends = await fetchPullRequestCommits(repoRoot, info);
            diff = { ...ends, index: await buildLineIndex(repoRoot, ends.base, ends.head) };
        }
        let movedTo: string | undefined;
        const head = diff ? undefined : await commitCheck.check(repoRoot, round.head, info);
        if (head?.state === 'moved') {
            movedTo = head.head;
            const keys = await onChangedLines(repoRoot, round.head, round.posts, movedTo, comments);
            if (keys.some((key) => !choices[key])) {
                await stopWith({ posting: { state: 'moved', at: new Date().toISOString(), moved: { head: movedTo, keys } } });
                return;
            }
        }

        const switchedTo = diff;
        const sent = await sendComments(repoRoot, client, {
            pr,
            comments,
            sent: round.posts,
            pending: host.drafts,
            choices,
            place: switchedTo
                ? async (comment) => ({
                      ...(await followed(repoRoot, round, switchedTo, comment, host.anyLine)),
                      ends: switchedTo
                  })
                : asPreviewed(repoRoot, round, movedTo),
            parentOf: (comment) => (comment.replyTo ? round.earlier[comment.replyTo]?.post.id : undefined),
            record: (key, post) => context.change(record(key, post)),
            closed: context.closed
        });
        if (!sent) return;

        for (const comment of comments) {
            const post = sent[comment.key];
            if (context.closed()) return;
            if (!client.createTask || !comment.task || post?.id === undefined || post.taskId !== undefined) continue;
            try {
                const taskId = await client.createTask(pr, {
                    comment: post.id,
                    body: taskText(comment),
                    pending: host.drafts
                });
                sent[comment.key] = { ...post, taskId };
            } catch (error) {
                sent[comment.key] = { ...post, error: `the task failed: ${reason(error)}` };
            }
            await context.change(record(comment.key, sent[comment.key]!));
        }

        const resolved: Record<string, string> = {};
        const failedResolves: string[] = [];
        for (const [key, entry] of Object.entries(round.earlier)) {
            if (!entry.confirmed || entry.resolvedAt || entry.post.id === undefined) continue;
            try {
                await client.resolveComment(pr, entry.post.id);
                if (entry.post.taskId !== undefined) await client.resolveTask?.(pr, entry.post.taskId);
                resolved[key] = new Date().toISOString();
            } catch (error) {
                failedResolves.push(key);
                console.error(`planroom: could not resolve ${key}: ${reason(error)}`);
            }
        }

        const failed = [
            ...comments.filter((comment) => sent[comment.key]?.error !== undefined).map((comment) => comment.key),
            ...failedResolves
        ];
        const posted = comments.filter((comment) => sent[comment.key]?.id !== undefined).length;
        await context.change((draft) => {
            const n = currentRound(draft.state.review!).n;
            const now = draft.now;
            draft.updateRound(n, (current) => {
                const earlier = Object.fromEntries(
                    Object.entries(current.earlier).map(([key, entry]) => [
                        key,
                        resolved[key] ? { ...entry, resolvedAt: resolved[key] } : entry
                    ])
                );
                const { posting: _posting, ...rest } = current;
                return failed.length
                    ? { ...rest, earlier, posting: { state: 'partial', at: now } }
                    : { ...rest, earlier, postedAt: now };
            });
            draft.note({
                title: failed.length ? `Posted ${posted} of ${comments.length} comments` : 'Posted the review',
                ...(failed.length
                    ? { detail: `${failed.length} failed; retry to send only those`, kind: 'attention' as const }
                    : {})
            });
            return { type: 'review.posted', round: n, posted, total: comments.length, failed, drafts: host.drafts };
        });
    } catch (error) {
        await stopWith({ posting: { state: 'error', at: new Date().toISOString(), error: reason(error) } });
    }
}
