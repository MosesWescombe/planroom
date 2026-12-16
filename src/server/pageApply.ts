import { describeAnchor } from '../shared/anchors.js';
import type { Density } from '../shared/annotate.js';
import { askTranscript } from '../shared/ask.js';
import { checkBlockConfig, checklistItemKey, yourTakeConfig } from '../shared/blocks.js';
import {
    acceptGate,
    afterConflict,
    assumptionTitle,
    canRequestChanges,
    directionsQuestion,
    directionTabs,
    endHow,
    isAssumption,
    listingProblems,
    openComments,
    orderedSections,
    outstandingItems,
    phase1Gate,
    sectionLabel,
    sectionOfBlock,
    unreview
} from '../shared/derive.js';
import {
    type LoggedAttachment,
    type NewLoggedEvent,
    PAGE_REQUESTS,
    type PageRequest,
    pageRequestOwner
} from '../shared/events.js';
import { type Layout, layoutFit, type PitchRecord } from '../shared/pitch.js';
import { answerProblem, describeAnswer, type QuestionRecord } from '../shared/questions.js';
import { describeQuizPlace, quizPlace } from '../shared/quiz.js';
import { HOUSEKEEPING_PAGE, pageKey, repeatOf, roundPages, sharedTicks, tickKey } from '../shared/readthrough.js';
import {
    type Attachment,
    type BlockRecord,
    blockIdsOf,
    ownRecord,
    type SectionRecord,
    type ThreadMessage,
    type ThreadRecord
} from '../shared/records.js';
import {
    currentRound,
    currentTake,
    deriveComments,
    describeTake,
    findingsUnlocked,
    handoffFile,
    hasDeck,
    impactMapOf,
    type NoteRecord,
    noAiReview,
    type ReviewerSettings,
    type ReviewPreferences,
    type RoundRecord,
    SIGN_OFF_LOCK,
    slideShown,
    TAKE_TITLES,
    TECHNIQUE_TITLES,
    unreacted
} from '../shared/review.js';
import { type Revision, type RevisionChange, revisionMeta, undoAction, undoBlocker } from '../shared/revisions.js';
import { recordsDir } from '../shared/state.js';
import type { ActivityEntry } from '../shared/view.js';
import { applyAnnotateRequest } from './annotate.js';
import { type Draft, RejectedError, reject } from './draft.js';
import type { ResolvedTarget } from './review.js';

/** The outcome of one page request: the event to log (if any) and follow-up work. */
export interface PageOutcome {
    event?: NewLoggedEvent;
    revision?: Revision;
    /** Run `openspec validate` after committing. */
    validate?: boolean;
    /** Post the review's comments after committing, with the reviewer's choices for comments on lines that changed. */
    post?: Record<string, 'reanchor' | 'drop' | 'anyway'>;
    /** Save these review preferences to this machine's `review.json`, over the ones it holds. */
    preferences?: Partial<ReviewPreferences>;
    /** Write this round's task file for Hand to agent after committing. */
    handoff?: number;
    /** Check an annotation's pull request head against its last snapshot after committing. */
    headCheck?: true;
    /** Save this density to this machine's `annotate.json`, for the next annotation to start at. */
    density?: Density;
}

/**
 * What the session read for a request before applying it: the code its anchor names, from the reviewed commit, and
 * the pull request a branch review switches to.
 */
export interface PageContext {
    code?: string[];
    retarget?: ResolvedTarget;
    /** For a pin on a pitch card: the part under it, such as "the ask", and the card picture saved as an asset. */
    pin?: { part?: string; picture?: string };
    /** For `note.restore`: the comment as it was when deleted in this session, if the session still keeps it. */
    deleted?: NoteRecord;
}

/** A pitch's card, or a 409 rejection before the agent has sent one. */
function pitchOf(draft: Draft): PitchRecord {
    return draft.state.pitch ?? reject('this pitch has no card yet: wait for the agent to send one', 'type', 409);
}

/** How a layout reads in a message: `beforeAfter` as "before and after". */
const LAYOUT_NAMES: Record<Layout, string> = {
    brief: 'brief',
    beforeAfter: 'before and after',
    scorecard: 'scorecard',
    banner: 'banner'
};

/** Log something the user did; the activity feed keeps these quiet. */
function noteYours(draft: Draft, entry: Omit<ActivityEntry, 'id' | 'at' | 'kind'>): void {
    draft.note({ ...entry, kind: 'yours' });
}

/** The question `id` names, or a 404 rejection. */
function question(draft: Draft, id: string): QuestionRecord {
    return draft.state.questions[id] ?? reject(`question ${id} does not exist`, 'questionId', 404);
}

/** The thread `id` names; thread ids are not record ids, so an inherited name such as `constructor` is not one. */
function thread(draft: Draft, id: string): ThreadRecord {
    return ownRecord(draft.state.threads, id) ?? reject(`thread ${id} does not exist`, 'threadId', 404);
}

/** A new version of a question with `changes` applied, its version bumped and `updatedAt` set. */
function bump(record: QuestionRecord, now: string, changes: Partial<QuestionRecord>): QuestionRecord {
    return { ...record, ...changes, version: record.version + 1, updatedAt: now };
}

/** Reopen a question: back to open, keeping any answer to show beside it. */
function reopened(record: QuestionRecord, now: string): QuestionRecord {
    const next = bump(record, now, { status: 'open' });
    delete next.closedReason;
    delete next.mergedInto;
    delete next.conflict;
    return next;
}

/** The next id for a comment (`C-n`) or message (`M-n`) thread, advancing its counter in the draft. */
function nextThreadId(draft: Draft, kind: 'comment' | 'message'): string {
    const counters = { ...draft.state.counters };
    counters[kind === 'comment' ? 'thread' : 'message'] += 1;
    draft.state.counters = counters;
    return kind === 'comment' ? `C-${counters.thread}` : `M-${counters.message}`;
}

/** What the user wrote in a message: its words and anything pasted into it. */
interface Said {
    text: string;
    attachments?: Attachment[];
}

/** A user message for a thread, keeping `attachments` off it when nothing was pasted. */
function userMessage(id: string, said: Said, at: string): ThreadMessage {
    const message: ThreadMessage = { id, author: 'user', text: said.text, at };
    if (said.attachments?.length) message.attachments = said.attachments;
    return message;
}

/** A message as the agent reads it: its words, and each paste with an image's repo path to open. */
function forAgent(draft: Draft, said: Said): { text: string; attachments?: LoggedAttachment[] } {
    if (!said.attachments?.length) return { text: said.text };
    const dir = `${recordsDir(draft.state)}/assets`;
    return {
        text: said.text,
        attachments: said.attachments.map((item) => (item.kind === 'image' ? { ...item, path: `${dir}/${item.asset}` } : item))
    };
}

/** A one-line summary of a message for the activity feed. */
function gist(said: Said): string {
    return said.text.slice(0, 80) || (said.attachments?.some((item) => item.kind === 'image') ? 'an image' : 'pasted text');
}

/** Start a thread with the user's first message and store it in the draft. */
function newThread(draft: Draft, kind: 'comment' | 'message', said: Said, extra: Partial<ThreadRecord>): ThreadRecord {
    const id = nextThreadId(draft, kind);
    const record: ThreadRecord = {
        id,
        kind,
        status: 'open',
        messages: [userMessage(`${id}.1`, said, draft.now)],
        version: 1,
        createdAt: draft.now,
        updatedAt: draft.now,
        ...extra
    };
    draft.putThread(record);
    return record;
}

/**
 * A comment pinned on a pitch card: a thread anchored at the spot, numbered after the card's earlier pins. The agent
 * gets the pin's number, the part under it when Planroom could tell, and the card picture as the user saw it.
 */
function pinComment(
    draft: Draft,
    request: Extract<PageRequest, { type: 'comment.create' }>,
    pin: NonNullable<PageContext['pin']>
): PageOutcome {
    if (draft.state.kind !== 'pitch') reject('only a pitch card takes pins', 'anchor.pin', 400);
    if (request.anchor.target !== 'card') reject('a pin goes on the card: set target to "card"', 'anchor.target', 400);
    pitchOf(draft);
    const number = Object.values(draft.state.threads).filter((record) => record.anchor?.pin).length + 1;
    const record = newThread(draft, 'comment', request, { anchor: request.anchor, intent: request.intent });
    noteYours(draft, { title: `You dropped pin ${number}`, detail: pin.part ?? 'on the card', ref: `thread:${record.id}` });
    const said = forAgent(draft, request);
    const picture: LoggedAttachment[] = pin.picture
        ? [{ kind: 'image', asset: pin.picture, path: `${recordsDir(draft.state)}/assets/${pin.picture}` }]
        : [];
    const attachments = [...(said.attachments ?? []), ...picture];
    return {
        event: {
            type: 'comment.create',
            threadId: record.id,
            anchor: request.anchor,
            intent: request.intent,
            pin: number,
            ...(pin.part ? { part: pin.part } : {}),
            text: said.text,
            ...(attachments.length ? { attachments } : {})
        }
    };
}

/** Forget the page's ticks and confirmation for a block an undo removes, so a later block with its id starts fresh. */
function forgetBlock(draft: Draft, id: string): void {
    draft.forgetPageMarks(id);
}

/**
 * Undo revision `n` by applying its before-images as a new revision. Refused when a later revision touched the same
 * records, or when the result would list a missing block or one block in two places.
 */
function undo(draft: Draft, revisions: readonly Revision[], n: number): { event: NewLoggedEvent; revision: Revision } {
    const blocker = undoBlocker(revisionMeta(revisions), n);
    if (blocker === 'missing') reject(`revision ${n} does not exist`, 'revision', 404);
    if (blocker === 'undone') reject(`revision ${n} was already undone`, 'revision');
    if (blocker) {
        const section = blocker.kind === 'section' ? draft.state.sections[blocker.id] : sectionOfBlock(draft.state, blocker.id);
        const label = section
            ? `§${orderedSections(draft.state).find((entry) => entry.section.id === section.id)?.number} changed again since`
            : `${blocker.id} changed again since`;
        reject(label, 'revision');
    }
    const target = revisions.find((rev) => rev.n === n)!;
    const now = draft.now;
    const touchedSections = new Set<string>();
    // Sections first, so a restored section can list blocks the undo brings back; integrity is checked at the end.
    const ordered: RevisionChange[] = [...target.changes].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'block' ? -1 : 1));
    for (const change of ordered) {
        if (change.kind === 'block') {
            const current = draft.state.blocks[change.id];
            if (!change.before) {
                draft.removeBlock(change.id);
                forgetBlock(draft, change.id);
            } else {
                const { id, type, config, caption, refs, technical } = change.before;
                const restored: BlockRecord = {
                    id,
                    type,
                    config,
                    ...(caption !== undefined ? { caption } : {}),
                    ...(refs !== undefined ? { refs } : {}),
                    ...(technical !== undefined ? { technical } : {}),
                    version: (current?.version ?? 0) + 1,
                    updatedAt: now
                };
                const check = checkBlockConfig(type, config);
                if (!check.ok) restored.problem = { reason: check.reason, issues: check.issues };
                draft.putBlock(restored);
            }
            const owner = sectionOfBlock(draft.state, change.id);
            if (owner) touchedSections.add(owner.id);
        } else {
            const current = draft.state.sections[change.id];
            if (!change.before) draft.removeSection(change.id);
            else {
                const base: SectionRecord = current ?? { ...change.before, version: 0, reviewed: false, updatedAt: now };
                draft.putSection({ ...base, ...change.before, version: base.version + 1, updatedAt: now }, true);
                touchedSections.add(change.id);
            }
        }
    }
    const broken = listingProblems(draft.state, draft.changedSections())[0];
    if (broken) {
        const where = sectionLabel(draft.state, broken.sectionId);
        reject(
            broken.kind === 'missing'
                ? `${where} lists ${broken.blockId}, which this undo would remove`
                : broken.kind === 'shared'
                  ? `${sectionLabel(draft.state, broken.owner)} and ${where} would both list ${broken.blockId}`
                  : `${where} would list ${broken.blockId} twice`,
            'revision'
        );
    }
    for (const sectionId of touchedSections) {
        const section = draft.state.sections[sectionId];
        if (section?.reviewed) draft.putSection(unreview(section, 'undo', now), false);
    }
    const newRevision = draft.state.revision + 1;
    // Undoing an undo redoes the agent's edit: both name that edit, not the undo in between.
    const { action, original } = undoAction(revisions, n);
    const edit = revisions.find((rev) => rev.n === original) ?? target;
    const did = action === 'redo' ? 'Redid' : 'Undid';
    const revision: Revision = {
        n: newRevision,
        at: now,
        summary: `${did} revision ${edit.n}: ${edit.summary}`,
        undoOf: n,
        changes: draft.revisionChanges()
    };
    draft.setRevision(newRevision);
    noteYours(draft, { title: `You ${did.toLowerCase()} revision ${edit.n}`, detail: edit.summary });
    return {
        revision,
        event: {
            type: 'edit.undone',
            revision: n,
            newRevision,
            blocks: target.changes.flatMap((change) => (change.kind === 'block' ? [change.id] : [])),
            sections: target.changes.flatMap((change) => (change.kind === 'section' ? [change.id] : []))
        }
    };
}

/** Make a read-only session editable again, keeping the phase it reached: the proposal stays validated, unaccepted. */
function reopenSession(draft: Draft): PageOutcome {
    const { acceptedAt, ended, ...phases } = draft.state.phases;
    const from = acceptedAt ? 'accepted' : ended?.how;
    if (!from) reject('This session is not read-only');
    draft.setPhases({ ...phases, acceptedAt: null });
    noteYours(draft, { title: 'You reopened the session' });
    return { event: { type: 'session.reopen', from } };
}

/**
 * Ask the agent for quiz questions on what the reader has seen. The refs that name something still on show join those
 * of earlier requests, and the agent gets them all in words with the questions it already asked. One request at a time.
 */
function requestQuiz(draft: Draft, refs: readonly string[]): PageOutcome {
    const { quiz } = draft.state;
    if (quiz.requestedAt) reject('The agent is still writing your last questions');
    const seen = [...new Set([...quiz.seen, ...refs])].flatMap((ref) => {
        const place = quizPlace(draft.state, ref);
        return place ? [{ ref, what: describeQuizPlace(draft.state, place) }] : [];
    });
    if (seen.length === 0) reject('There is nothing you have read yet to quiz you on', 'seen');
    draft.setQuiz({ seen: seen.map((entry) => entry.ref), questions: quiz.questions, requestedAt: draft.now });
    return { event: { type: 'quiz.request', seen, asked: quiz.questions.map((question) => question.question) } };
}

/** The requests every kind with comment threads takes the same way. */
const THREAD_REQUESTS: ReadonlySet<PageRequest['type']> = new Set([
    'comment.create',
    'thread.reply',
    'comment.resolve',
    'thread.edit',
    'thread.delete',
    'message.send'
]);

/**
 * The user's own message a thread ends on, which they may still edit or take back: refused once the agent has replied
 * after it, and on a resolved thread.
 */
function ownLatest(draft: Draft, threadId: string, messageId: string): { record: ThreadRecord; message: ThreadMessage } {
    const record = thread(draft, threadId);
    const message =
        record.messages.find((each) => each.id === messageId) ?? reject(`message ${messageId} does not exist`, 'messageId', 404);
    if (message.author !== 'user') reject('only your own messages can be changed', 'messageId');
    if (record.status === 'resolved') reject(`thread ${record.id} is resolved`);
    if (record.messages.at(-1)?.id !== message.id) reject('the agent has replied to it, so it stays as it is: reply instead');
    return { record, message };
}

/** The review's current round, refused when there is no review or Post is under way. */
function workingRound(draft: Draft): RoundRecord {
    const review = draft.state.review ?? reject('There is no review open');
    const round = currentRound(review);
    if (round.posting?.state === 'posting') reject('Post is running; wait for it to finish');
    return round;
}

/** Refuse a change to a round that is posted. */
function notPosted(round: RoundRecord): void {
    if (round.postedAt) reject(`Round ${round.n} is posted; it takes no more changes`);
}

/** The next id for a comment the reviewer writes (`N-n`), advancing its counter in the draft. */
function nextNoteId(draft: Draft): string {
    const counters = { ...draft.state.counters, note: draft.state.counters.note + 1 };
    draft.state.counters = counters;
    return `N-${counters.note}`;
}

/** The round's impact map while the reviewer can still write under it: published, and their concerns not yet sent. */
function impactOpen(draft: Draft, round: RoundRecord): NonNullable<ReturnType<typeof impactMapOf>> {
    if (!round.publishedAt) reject('The walkthrough is not published yet');
    notPosted(round);
    if (round.impact?.sentAt) reject('You already sent your concerns to the agent');
    return impactMapOf(draft.state, round.n) ?? reject(`Round ${round.n} has no impact map`);
}

/** Leave the preview for triage, as a changed reaction does. */
function backToTriage(draft: Draft, round: RoundRecord): void {
    if (round.previewing) draft.updateRound(round.n, (current) => ({ ...current, previewing: false }));
}

/**
 * Apply a review's own page request: a take, starting the round, the walkthrough, a reaction, a read tick, the comments,
 * posting them and handing them to an agent, preferences.
 */
function applyReviewRequest(draft: Draft, request: PageRequest, context: PageContext): PageOutcome {
    const { now, state } = draft;
    const round = workingRound(draft);
    switch (request.type) {
        case 'take.answer': {
            const block =
                ownRecord(state.blocks, request.blockId) ?? reject(`block ${request.blockId} does not exist`, 'blockId', 404);
            const config = block.type === 'yourTake' ? yourTakeConfig.safeParse(block.config).data : undefined;
            if (!config) reject(`block ${block.id} is not a your-take card`, 'blockId', 400);
            const slide = Object.values(state.slides).find((candidate) => blockIdsOf(candidate).includes(block.id));
            if (!slide || slide.round !== round.n || !slideShown(slide, round))
                reject(`block ${block.id} is not on round ${round.n}'s walkthrough`, 'blockId');
            // A card the agent changed since it was answered takes a new answer.
            if (currentTake(state.takes[block.id], block)) reject('You already gave your take on this card');
            const { answer } = request;
            if (answer.kind !== config.kind) reject(`This card asks for a ${config.kind} answer`, 'answer.kind', 400);
            if (answer.kind === 'check' && config.kind === 'check' && answer.choice >= config.options.length)
                reject(`Pick one of the ${config.options.length} options`, 'answer.choice', 400);
            const summary = describeTake(config, answer);
            draft.putTake(block.id, { answer, blockVersion: block.version, summary, at: now });
            noteYours(draft, { title: 'You gave your take', detail: TAKE_TITLES[config.kind] });
            return { event: { type: 'take.answer', blockId: block.id, kind: config.kind, answer, summary } };
        }
        case 'reviewers.start': {
            notPosted(round);
            if (round.reviewers) reject('You already started the review for this round');
            const { technique, reviewers } = request;
            if (!hasDeck(technique) && round.publishedAt)
                reject('The walkthrough is already out: choose the deck, or both', 'technique', 400);
            if (technique === 'agent' && noAiReview(reviewers))
                reject('Agent review only needs an AI review: pick a code or plan review other than none', 'reviewers', 400);
            draft.updateRound(round.n, (current) => ({ ...current, technique, reviewers: { ...reviewers, at: now } }));
            const describe = ({ strength, model, effort }: Omit<ReviewerSettings, 'plans'>, what: string) =>
                strength === 'none' ? `no ${what}` : `${what} ${strength}, ${model} at ${effort} effort`;
            noteYours(draft, {
                title: 'You started the review',
                detail: noAiReview(reviewers)
                    ? `${TECHNIQUE_TITLES[technique]}; no AI review`
                    : `${TECHNIQUE_TITLES[technique]}; ${describe(reviewers, 'code review')}; ${describe(reviewers.plans, 'plan review')}`
            });
            return {
                event: { type: 'reviewers.start', round: round.n, technique, reviewers },
                preferences: { technique, reviewers }
            };
        }
        case 'walkthrough.done': {
            if (!round.publishedAt) reject('The walkthrough is not published yet');
            if (round.walkthrough) reject(`You already ${round.walkthrough.how} this walkthrough`);
            if (request.how === 'finished' && !round.tradeoffsAt)
                reject('Trade-offs is still being written: skip to the findings instead');
            draft.updateRound(round.n, (current) => ({ ...current, walkthrough: { how: request.how, at: now } }));
            noteYours(draft, {
                title: request.how === 'finished' ? 'You finished the walkthrough' : 'You skipped to the findings'
            });
            return { event: { type: 'walkthrough.done', how: request.how, round: round.n } };
        }
        case 'impact.save': {
            const map = impactOpen(draft, round);
            const areas = new Set(map.areas.map((area) => area.id));
            for (const id of Object.keys(request.concerns))
                if (!areas.has(id)) reject(`The impact map has no area "${id}"`, 'concerns', 400);
            const concerns = Object.fromEntries(Object.entries(request.concerns).filter(([, list]) => list.length > 0));
            draft.updateRound(round.n, (current) => ({
                ...current,
                impact: { ...current.impact, concerns, added: request.added }
            }));
            return {};
        }
        case 'impact.send': {
            const map = impactOpen(draft, round);
            const { concerns = {}, added = [] } = round.impact ?? {};
            draft.updateRound(round.n, (current) => ({ ...current, impact: { concerns, added, sentAt: now } }));
            const count = [...Object.values(concerns), ...added.map((area) => area.concerns)].flat().length;
            noteYours(draft, {
                title: 'You sent your concerns on the impact map',
                detail: count ? `${count} across the areas` : 'with nothing to add'
            });
            return {
                event: {
                    type: 'impact.send',
                    round: round.n,
                    areas: [
                        ...map.areas.map((area) => ({ id: area.id, title: area.title, concerns: concerns[area.id] ?? [] })),
                        ...added
                    ]
                }
            };
        }
        case 'item.react': {
            const item = ownRecord(state.items, request.itemId);
            if (!item || item.round !== round.n) reject(`round ${round.n} has no finding ${request.itemId}`, 'itemId', 404);
            if (item.withdrawn) reject(`The agent withdrew ${item.id}: ${item.withdrawn.reason}`);
            if (!findingsUnlocked(round)) reject('Finish or skip the walkthrough first');
            notPosted(round);
            if (round.posts[`item:${item.id}`]?.id !== undefined) reject(`${item.id}'s comment is already posted`);
            const before = state.reactions[item.id];
            const next = {
                verdict: request.verdict,
                ...(request.verdict === 'reword' && request.text ? { text: request.text } : {}),
                ...(request.verdict === 'reject' && request.reason ? { reason: request.reason } : {}),
                itemVersion: item.version,
                ...(before?.task !== undefined ? { task: before.task } : {}),
                ...(before?.unsigned !== undefined ? { unsigned: before.unsigned } : {}),
                at: now
            };
            if (before && before.verdict === next.verdict && before.text === next.text && before.reason === next.reason)
                return {};
            draft.putReaction(item.id, next);
            backToTriage(draft, round);
            const verb = { agree: 'agreed with', reword: 'reworded', reject: 'rejected' }[request.verdict];
            noteYours(draft, { title: `You ${verb} ${item.id}`, detail: item.title, ref: `item:${item.id}` });
            return {
                event: {
                    type: 'item.react',
                    itemId: item.id,
                    title: item.title,
                    verdict: request.verdict,
                    ...(next.text ? { text: next.text } : {}),
                    ...(next.reason ? { reason: next.reason } : {})
                }
            };
        }
        case 'comment.choose': {
            notPosted(round);
            const comment =
                deriveComments(state, round.n).find((candidate) => candidate.key === request.key) ??
                reject(`There is no comment ${request.key} to post`, 'key', 404);
            if (round.posts[comment.key]?.id !== undefined) reject('That comment is already posted');
            if (request.unsigned !== undefined) {
                if (comment.yours === null) reject('A comment you wrote has no sign-off', 'unsigned', 400);
                if (request.unsigned && comment.locked)
                    reject(
                        `The sign-off stays while ${comment.yours}% of the words are yours; it can come off above ${SIGN_OFF_LOCK}%`,
                        'unsigned'
                    );
            }
            const choice = {
                ...(request.task !== undefined ? { task: request.task } : {}),
                ...(request.unsigned !== undefined ? { unsigned: request.unsigned } : {})
            };
            const [kind, id = ''] = comment.key.split(/:(.*)/s);
            if (kind === 'item') draft.putReaction(id, { ...state.reactions[id]!, ...choice });
            else if (kind === 'note')
                draft.putNote({ ...state.notes[id]!, ...(request.task !== undefined ? { task: request.task } : {}) });
            else draft.updateRound(round.n, (current) => ({ ...current, summary: { ...current.summary, ...choice } }));
            return {};
        }
        case 'note.save': {
            notPosted(round);
            const files = new Set(round.files.flatMap((file) => [file.path, ...(file.from ? [file.from] : [])]));
            if (request.anchor && !files.has(request.anchor.file))
                reject(`${request.anchor.file} is not in round ${round.n}'s diff`, 'anchor.file', 400);
            if (request.page !== undefined && !roundPages(state, round.n).some((page) => page.id === request.page))
                reject(`round ${round.n}'s read-through has no page ${request.page}`, 'page', 404);
            if (request.repeat && !round.index?.repeats.some((group) => group.key === request.repeat?.key))
                reject(`round ${round.n} has no repeated edit ${request.repeat.key}`, 'repeat.key', 404);
            const existing = request.id === undefined ? undefined : ownRecord(state.notes, request.id);
            if (request.id !== undefined && (!existing || existing.round !== round.n))
                reject(`round ${round.n} has no comment ${request.id}`, 'id', 404);
            if (existing && round.posts[`note:${existing.id}`]?.id !== undefined) reject('That comment is already posted');
            const task = request.task ?? existing?.task;
            const page = request.page ?? existing?.page;
            const repeat = request.repeat ?? existing?.repeat;
            draft.putNote({
                id: existing?.id ?? nextNoteId(draft),
                round: round.n,
                anchor: request.anchor,
                text: request.text,
                ...(task !== undefined ? { task } : {}),
                ...(page !== undefined ? { page } : {}),
                ...(repeat ? { repeat } : {}),
                ...(context.code ? { code: context.code } : {}),
                at: now,
                createdAt: existing ? (existing.createdAt ?? existing.at) : now
            });
            return {};
        }
        case 'note.delete': {
            const existing = ownRecord(state.notes, request.id);
            if (!existing || existing.round !== round.n) reject(`round ${round.n} has no comment ${request.id}`, 'id', 404);
            if (round.posts[`note:${existing.id}`]?.id !== undefined) reject('That comment is already posted');
            draft.removeNote(existing.id);
            return {};
        }
        case 'note.restore': {
            notPosted(round);
            const note =
                context.deleted ?? reject(`There is no comment ${request.id} deleted in this session to bring back`, 'id', 404);
            if (ownRecord(state.notes, note.id)) reject(`Comment ${note.id} is already back`, 'id', 409);
            if (note.round !== round.n) reject(`Comment ${note.id} belongs to round ${note.round}, not round ${round.n}`);
            draft.putNote(note);
            return {};
        }
        case 'summary.edit': {
            notPosted(round);
            if (round.posts.summary?.id !== undefined) reject('The summary is already posted');
            const { text: _text, ...rest } = round.summary;
            const text = request.text === undefined ? round.summary.text : request.text.trim() ? request.text : undefined;
            const summary = {
                ...rest,
                ...(text !== undefined ? { text } : {}),
                ...(request.deleted !== undefined ? { deleted: request.deleted } : {})
            };
            draft.updateRound(round.n, (current) => ({ ...current, summary }));
            return {};
        }
        case 'comments.open': {
            if (!findingsUnlocked(round)) reject('Finish or skip the walkthrough first');
            if (round.postedAt || round.previewing || unreacted(state, round.n).length) return {};
            draft.updateRound(round.n, (current) => ({ ...current, previewing: true }));
            return {};
        }
        case 'review.retarget': {
            const review = state.review;
            const resolved = context.retarget;
            if (review?.target.kind !== 'branch') reject('This review already posts to a pull request', 'type', 409);
            if (resolved?.target.kind !== 'pr') reject('The pull request was not resolved', 'pr', 400);
            const { target, title, description, author, link, source, destination } = resolved;
            draft.setReview({
                ...review,
                target,
                switched: { branch: review.target.branch, round: round.n, at: now },
                title,
                description,
                ...(author ? { author } : {}),
                ...(link ? { link } : {}),
                ...(source ? { source } : {}),
                ...(destination ? { destination } : {})
            });
            noteYours(draft, { title: `You switched the review to pull request ${target.number}`, detail: title });
            return { event: { type: 'review.retarget', target, title, ...(link ? { link } : {}) } };
        }
        case 'comments.post': {
            if (state.review?.target.kind !== 'pr')
                reject('A local branch has nothing to post to: copy the comments as Markdown instead', 'type', 400);
            notPosted(round);
            const waiting = unreacted(state, round.n).length;
            if (waiting) reject(`${waiting} finding${waiting === 1 ? '' : 's'} still need${waiting === 1 ? 's' : ''} a reaction`);
            if (!round.previewing) reject('Open Comments to preview them first');
            const moved = round.posting?.state === 'moved' ? (round.posting.moved?.keys ?? []) : [];
            const unchosen = moved.filter((key) => !request.choices?.[key]);
            if (unchosen.length)
                reject(
                    `Choose re-anchor, drop or post anyway for ${unchosen.join(', ')}, on lines the author changed`,
                    'choices',
                    400
                );
            const confirmed = Object.values(round.earlier).some((entry) => entry.confirmed && !entry.resolvedAt);
            if (deriveComments(state, round.n).length === 0 && !confirmed) reject('There is nothing to post');
            draft.updateRound(round.n, (current) => ({
                ...current,
                posting: { state: 'posting', at: now, ...(current.posting?.moved ? { moved: current.posting.moved } : {}) }
            }));
            noteYours(draft, { title: 'You posted your review' });
            return { post: request.choices ?? {} };
        }
        case 'earlier.confirm': {
            const entry =
                ownRecord(round.earlier, request.key) ??
                reject(`round ${round.n} has no earlier comment ${request.key}`, 'key', 404);
            if (request.confirmed && entry.label !== 'addressed')
                reject('Only an addressed comment can be confirmed for resolving');
            if (entry.resolvedAt) reject('That comment is already resolved');
            draft.updateRound(round.n, (current) => ({
                ...current,
                earlier: { ...current.earlier, [request.key]: { ...entry, confirmed: request.confirmed } }
            }));
            return {};
        }
        case 'read.tick': {
            if (!round.readthrough) reject('The read-through is not open yet');
            const key = tickKey(round.n, request.piece, request.place);
            let keys = [key];
            if (request.piece === HOUSEKEEPING_PAGE) {
                if (request.place !== undefined) reject('The Housekeeping page has no places', 'place', 400);
            } else {
                const piece =
                    roundPages(state, round.n)
                        .flatMap((page) => page.pieces)
                        .find((candidate) => candidate.id === request.piece) ??
                    reject(`round ${round.n}'s read-through has no piece ${request.piece}`, 'piece', 404);
                if (request.place !== undefined) {
                    const repeat = repeatOf(round.index, piece);
                    if (!repeat || request.place === repeat.example || request.place >= repeat.group.places.length)
                        reject(`piece ${piece.id} has no other place ${request.place}`, 'place', 400);
                } else {
                    // Code on several pages is unread on each at once.
                    keys = sharedTicks(state, round.index, round.n, [piece]);
                }
            }
            if (request.read) {
                if (!state.ticks[key]) draft.putTick(key, { how: request.how, at: now });
            } else for (const tick of keys) if (Object.hasOwn(state.ticks, tick)) draft.removeTick(tick);
            return {};
        }
        case 'read.mark': {
            if (!round.readthrough) reject('The read-through is not open yet');
            const known = new Set(roundPages(state, round.n).flatMap((page) => page.pieces.map((piece) => piece.id)));
            const unknown = request.pieces.find((piece) => !known.has(piece));
            if (unknown) reject(`round ${round.n}'s read-through has no piece ${unknown}`, 'pieces', 404);
            for (const piece of request.pieces) {
                const key = tickKey(round.n, piece);
                if (!state.ticks[key]) draft.putTick(key, { how: 'manual', at: now });
            }
            return {};
        }
        case 'read.walk': {
            if (!round.readthrough) reject('The read-through is not open yet');
            const key = pageKey(round.n, request.page);
            const page =
                ownRecord(state.pages, key) ?? reject(`round ${round.n}'s read-through has no page ${request.page}`, 'page', 404);
            if (page.walk) reject('This page has a code walk already');
            if (page.walkAsked) reject("The agent is still writing this page's code walk");
            draft.putPage(key, { ...page, walkAsked: now, version: page.version + 1, updatedAt: now });
            noteYours(draft, { title: 'You asked for a code walk', detail: page.title });
            return { event: { type: 'read.walk', round: round.n, page: page.id, title: page.title } };
        }
        case 'comments.handoff': {
            if (!findingsUnlocked(round)) reject('Finish or skip the walkthrough first');
            if (deriveComments(state, round.n).length === 0) reject('There is nothing to hand to an agent yet');
            noteYours(draft, { title: 'You handed the comments to an agent', detail: handoffFile(round.n) });
            return { handoff: round.n };
        }
        case 'preferences.set':
            noteYours(draft, { title: 'You changed your review preferences' });
            return {
                preferences: request.preferences,
                event: { type: 'preferences.change', preferences: request.preferences }
            };
        default:
            return reject(`A review has no ${request.type}`, 'type', 400);
    }
}

/**
 * Apply one page request to a draft. Throws RejectedError when the request does not
 * fit the current state; the session then discards the draft and answers with the
 * error, and nothing is logged.
 */
export function applyPageRequest(
    draft: Draft,
    request: PageRequest,
    revisions: readonly Revision[],
    context: PageContext = {}
): PageOutcome {
    const { now, state } = draft;
    if (!PAGE_REQUESTS[state.kind].has(request.type)) {
        if (state.kind === 'ask') reject(`An ask has no ${request.type}`, 'type', 400);
        if (request.type === 'ask.done') reject('Only an ask has answers to send', 'type', 400);
        if (state.kind === 'review') reject(`A review has no ${request.type}`, 'type', 400);
        if (state.kind === 'pitch') reject(`A pitch has no ${request.type}`, 'type', 400);
        if (state.kind === 'annotate') reject(`An annotation has no ${request.type}`, 'type', 400);
        const owner = pageRequestOwner(request.type);
        reject(
            `Only ${owner === 'pitch' ? 'a pitch' : owner === 'annotate' ? 'an annotation' : 'a review'} takes ${request.type}`,
            'type',
            400
        );
    }
    if (request.type === 'session.reopen') return reopenSession(draft);
    if (state.phases.acceptedAt) reject('The proposal was accepted; this session is read-only.');
    if (state.phases.ended)
        reject(
            state.kind === 'ask'
                ? 'You sent your answers; this ask is read-only.'
                : state.kind === 'review'
                  ? 'You ended this review; it is read-only.'
                  : state.kind === 'annotate'
                    ? 'You ended this annotation; it is read-only.'
                    : `You ${state.phases.ended.how} this session; it is read-only.`
        );
    if (request.type === 'quiz.request') return requestQuiz(draft, request.seen);
    if (state.kind === 'review' && request.type !== 'session.end' && !THREAD_REQUESTS.has(request.type))
        return applyReviewRequest(draft, request, context);
    if (state.kind === 'annotate') {
        if (state.annotate?.postedAt) reject('The comments are posted; this annotation is read-only.');
        if (request.type !== 'session.end' && !THREAD_REQUESTS.has(request.type))
            return applyAnnotateRequest(draft, request, context);
    }

    switch (request.type) {
        case 'answer.submit': {
            const record = question(draft, request.questionId);
            if (record.status === 'closed' || record.status === 'merged')
                reject(`${record.id} is ${record.status}; reopen it first`);
            if (record.status === 'streaming') reject(`${record.id} is still being written`);
            const problem = answerProblem(record, request.answer);
            if (problem) reject(problem, 'answer', 400);
            const next = bump(record, now, {
                status: 'answered',
                answer: { ...request.answer, version: request.version, at: now }
            });
            delete next.conflict;
            draft.putQuestion(next);
            const summary = describeAnswer(record, request.answer);
            noteYours(draft, { title: `You answered ${record.id}`, detail: summary, ref: record.id });
            return {
                event: {
                    type: 'answer.submit',
                    questionId: record.id,
                    version: request.version,
                    answer: request.answer,
                    summary,
                    stale: request.version < record.contentVersion
                }
            };
        }
        case 'question.reopen': {
            const record = question(draft, request.questionId);
            if (record.status === 'open' || record.status === 'streaming') reject(`${record.id} is already open`);
            draft.putQuestion(reopened(record, now));
            noteYours(draft, { title: `You reopened ${record.id}`, ref: record.id });
            return { event: { type: 'question.reopen', questionId: record.id } };
        }
        case 'conflict.resolve': {
            const record = question(draft, request.questionId);
            if (record.status !== 'conflict' || !record.conflict) reject(`${record.id} is not in conflict`);
            const other = record.conflict.with;
            const next = bump(record, now, { status: afterConflict(record) });
            delete next.conflict;
            draft.putQuestion(next);
            if (request.choice === 'change-other') {
                const otherRecord = state.questions[other];
                if (otherRecord && otherRecord.status !== 'open') draft.putQuestion(reopened(otherRecord, now));
            }
            noteYours(draft, {
                title: request.choice === 'keep' ? `You kept ${record.id}` : `You reopened ${other}`,
                detail: `resolving the conflict on ${record.id}`,
                ref: record.id
            });
            return { event: { type: 'conflict.resolve', questionId: record.id, choice: request.choice, other } };
        }
        case 'question.suggest': {
            const counters = { ...state.counters, suggestion: state.counters.suggestion + 1 };
            draft.state.counters = counters;
            const id = `S-${counters.suggestion}`;
            draft.putSuggestion({ id, text: request.text, status: 'pending', version: 1, createdAt: now });
            noteYours(draft, { title: 'You suggested a question', detail: request.text });
            return { event: { type: 'question.suggest', suggestionId: id, text: request.text } };
        }
        case 'comment.create': {
            if (request.anchor.position && request.anchor.position.end <= request.anchor.position.start)
                reject('the anchor selects no text', 'anchor.position', 400);
            if (request.anchor.pin) return pinComment(draft, request, context.pin ?? {});
            const record = newThread(draft, 'comment', request, { anchor: request.anchor, intent: request.intent });
            noteYours(draft, {
                title: 'You commented',
                detail: describeAnchor(request.anchor),
                ref: `thread:${record.id}`
            });
            return {
                event: {
                    type: 'comment.create',
                    threadId: record.id,
                    anchor: request.anchor,
                    intent: request.intent,
                    ...forAgent(draft, request)
                }
            };
        }
        case 'layout.pick': {
            const pitch = pitchOf(draft);
            if (pitch.card.layout === request.layout) reject(`the card is already a ${LAYOUT_NAMES[request.layout]}`);
            const fit = layoutFit(pitch.card, request.layout);
            if (!fit.ok) reject(`the card cannot be a ${LAYOUT_NAMES[request.layout]}: it ${fit.needs}`, 'layout', 409);
            draft.setPitch({ ...pitch, card: { ...pitch.card, layout: request.layout }, version: pitch.version + 1 });
            noteYours(draft, { title: `You picked the ${LAYOUT_NAMES[request.layout]} layout` });
            return { event: { type: 'layout.pick', layout: request.layout } };
        }
        case 'layout.fill': {
            const fit = layoutFit(pitchOf(draft).card, request.layout);
            if (fit.ok) reject(`the card already fits a ${LAYOUT_NAMES[request.layout]}: pick it instead`, 'layout', 409);
            noteYours(draft, { title: `You asked for a ${LAYOUT_NAMES[request.layout]}`, detail: `it ${fit.needs}` });
            return { event: { type: 'layout.fill', layout: request.layout, needs: fit.needs } };
        }
        case 'card.export': {
            pitchOf(draft);
            noteYours(draft, { title: request.how === 'copy' ? 'You copied the card' : 'You downloaded the card' });
            return { event: { type: 'card.export', how: request.how } };
        }
        case 'thread.reply': {
            const record = thread(draft, request.threadId);
            draft.putThread({
                ...record,
                status: 'open',
                messages: [...record.messages, userMessage(`${record.id}.${record.messages.length + 1}`, request, now)],
                version: record.version + 1,
                updatedAt: now
            });
            return { event: { type: 'thread.reply', threadId: record.id, ...forAgent(draft, request) } };
        }
        case 'comment.resolve': {
            const record = thread(draft, request.threadId);
            if (record.status === 'resolved') reject(`thread ${record.id} is already resolved`);
            draft.putThread({ ...record, status: 'resolved', version: record.version + 1, updatedAt: now });
            return { event: { type: 'comment.resolve', threadId: record.id } };
        }
        case 'thread.edit': {
            const { record, message } = ownLatest(draft, request.threadId, request.messageId);
            if (!request.text && !message.attachments?.length) reject('write a message, or delete it instead', 'text');
            if (request.text === message.text) return {};
            draft.putThread({
                ...record,
                messages: record.messages.map((each) => (each.id === message.id ? { ...each, text: request.text } : each)),
                version: record.version + 1,
                updatedAt: now
            });
            noteYours(draft, { title: 'You edited your comment', detail: gist(request), ref: `thread:${record.id}` });
            return { event: { type: 'thread.edit', threadId: record.id, messageId: message.id, text: request.text } };
        }
        case 'thread.delete': {
            const { record, message } = ownLatest(draft, request.threadId, request.messageId);
            const whole = record.messages.length === 1;
            if (whole) draft.removeThread(record.id);
            else
                draft.putThread({
                    ...record,
                    messages: record.messages.slice(0, -1),
                    version: record.version + 1,
                    updatedAt: now
                });
            noteYours(draft, { title: whole ? 'You deleted your comment' : 'You deleted your reply', detail: gist(message) });
            return { event: { type: 'thread.delete', threadId: record.id, messageId: message.id, thread: whole } };
        }
        case 'message.send': {
            const record = newThread(draft, 'message', request, {});
            noteYours(draft, { title: 'You messaged the agent', detail: gist(request), ref: `thread:${record.id}` });
            return { event: { type: 'message.send', threadId: record.id, ...forAgent(draft, request) } };
        }
        case 'review.mark': {
            const section =
                state.sections[request.sectionId] ?? reject(`section ${request.sectionId} does not exist`, 'sectionId', 404);
            if (section.reviewed === request.reviewed) return {};
            const next: SectionRecord = { ...section, reviewed: request.reviewed, version: section.version + 1, updatedAt: now };
            if (request.reviewed) {
                delete next.unreviewedBy;
                delete next.unreviewedAt;
            }
            // The tick is the user's own record: stored for the page and the submit gate, never logged for the agent.
            draft.putSection(next, false);
            return {};
        }
        case 'checklist.tick': {
            const block = state.blocks[request.blockId] ?? reject(`block ${request.blockId} does not exist`, 'blockId', 404);
            if (block.type !== 'checklist' || block.problem) reject(`block ${block.id} is not a valid checklist`, 'blockId', 400);
            if (block.config.interactive !== true) reject(`checklist ${block.id} is not interactive`, 'blockId');
            const items = Array.isArray(block.config.items) ? block.config.items : [];
            const keys = items.map((item: { id?: string }, index: number) => checklistItemKey(item, index));
            if (!keys.includes(request.item)) reject(`checklist ${block.id} has no item "${request.item}"`, 'item', 404);
            draft.putTicks(block.id, { ...(state.checklistTicks[block.id] ?? {}), [request.item]: request.done });
            return { event: { type: 'checklist.tick', blockId: block.id, item: request.item, done: request.done } };
        }
        case 'assumption.confirm': {
            const block = state.blocks[request.blockId] ?? reject(`block ${request.blockId} does not exist`, 'blockId', 404);
            if (!isAssumption(block)) reject(`block ${block.id} is not an assumption`, 'blockId', 400);
            if ((state.confirmedAssumptions[block.id] === block.version) === request.confirmed) return {};
            if (request.confirmed) draft.putConfirmed(block.id, block.version);
            else draft.dropConfirmed(block.id);
            noteYours(draft, {
                title: request.confirmed ? 'You confirmed an assumption' : 'You took back an assumption you confirmed',
                detail: assumptionTitle(block)
            });
            return {
                event: {
                    type: 'assumption.confirm',
                    blockId: block.id,
                    title: assumptionTitle(block),
                    confirmed: request.confirmed
                }
            };
        }
        case 'block.fix': {
            const block = state.blocks[request.blockId] ?? reject(`block ${request.blockId} does not exist`, 'blockId', 404);
            // Re-check too: a block stored before a rule tightened has no stored problem, but the page shows one.
            const check = checkBlockConfig(block.type, block.config);
            const issues =
                block.problem?.issues ??
                (check.ok ? undefined : check.issues) ??
                (request.thrown && [{ path: '', message: `threw while drawing: ${request.thrown}` }]);
            if (!issues) reject(`block ${block.id} renders fine`, 'blockId');
            return { event: { type: 'block.fix', blockId: block.id, blockType: block.type, issues } };
        }
        case 'edit.undo': {
            const { event, revision } = undo(draft, revisions, request.revision);
            return { event, revision };
        }
        case 'stage.advance': {
            if (state.phases.phase1.completed) reject('Phase 1 is already complete');
            if (state.phases.phase1.aligned) reject('The goals are already agreed');
            draft.setPhases({ ...state.phases, phase1: { ...state.phases.phase1, aligned: { by: 'user', at: now } } });
            noteYours(draft, { title: 'You agreed the goals' });
            return {
                event: {
                    type: 'stage.advance',
                    to: 'explore',
                    open: phase1Gate(state).unresolved.map((q) => ({ questionId: q.id, title: q.title, status: q.status }))
                }
            };
        }
        case 'phase.complete': {
            if (state.phases.phase1.completed) reject('Phase 1 is already complete');
            // Once directions are investigated, finishing means going ahead with one of them.
            const tabs = directionTabs(state);
            const chosen = request.direction === undefined ? undefined : tabs.find((tab) => tab.id === request.direction);
            if (tabs.length && !request.direction)
                reject(`Choose the direction to go ahead with: ${tabs.map((tab) => tab.label).join(', ')}`, 'direction', 400);
            if (request.direction !== undefined && !chosen)
                reject(`"${request.direction}" is not a direction you are investigating`, 'direction', 400);
            const gate = phase1Gate(state, chosen?.id);
            if (request.path === 'finished' && !gate.canFinish) {
                reject(
                    `Phase 1 cannot finish yet: ${gate.total - gate.resolved} of ${gate.total} questions are unresolved or need a look`
                );
            }
            draft.setPhases({
                ...state.phases,
                phase1: {
                    ...state.phases.phase1,
                    completed: true,
                    path: request.path,
                    at: now,
                    ...(chosen ? { direction: chosen.id } : {})
                }
            });
            noteYours(draft, {
                title: chosen
                    ? `You went ahead with ${chosen.label}`
                    : request.path === 'finished'
                      ? 'You finished phase 1'
                      : 'You chose to draft with assumptions',
                ...(chosen && request.path === 'assumptions' ? { detail: 'unresolved questions carried as assumptions' } : {}),
                ...(chosen ? { ref: directionsQuestion(state)?.id } : {})
            });
            return {
                event: {
                    type: 'phase.complete',
                    path: request.path,
                    ...(chosen ? { direction: { id: chosen.id, label: chosen.label } } : {}),
                    assumptions: gate.unresolved.map((q) => ({ questionId: q.id, title: q.title, status: q.status }))
                }
            };
        }
        case 'phase.submit': {
            if (!state.phases.phase1.completed) reject('Finish phase 1 before submitting');
            if (request.changeId !== state.changeId)
                reject(`this session plans ${state.changeId}, not ${request.changeId}`, 'changeId', 400);
            if (request.revision !== state.revision)
                reject(`the write-up is at revision ${state.revision}; review it again before submitting`, 'revision');
            const items = outstandingItems(state);
            if (items.length && !request.anyway) {
                throw new RejectedError(
                    items.map((item) => ({ path: item.ref, message: item.label })),
                    409
                );
            }
            draft.setPhases({
                ...state.phases,
                submission: { revision: request.revision, validate: request.validate, outstanding: items, at: now },
                proposalReadyAt: null,
                proposalUnlocked: false
            });
            noteYours(draft, {
                title: `You submitted write-up v${request.revision}`,
                detail: items.length ? `${items.length} items outstanding` : undefined
            });
            return {
                event: {
                    type: 'phase.submit',
                    changeId: state.changeId,
                    revision: request.revision,
                    validate: request.validate,
                    outstanding: items
                }
            };
        }
        case 'validation.rerun': {
            if (!state.phases.submission) reject('Submit the write-up before validating');
            if (!state.phases.proposalReadyAt) reject('The agent has not proposed the change yet; wait for it to finish');
            return { validate: true };
        }
        case 'proposal.accept': {
            const gate = acceptGate(state);
            if (!gate.canAccept) reject(gate.reason ?? 'The proposal cannot be accepted yet');
            draft.setPhases({ ...state.phases, acceptedAt: now });
            noteYours(draft, { title: 'You accepted the proposal' });
            return { event: { type: 'proposal.accept', changeId: state.changeId, pitchCard: request.pitchCard } };
        }
        case 'proposal.requestChanges': {
            if (!state.phases.proposalUnlocked) reject('There is no proposal to review yet');
            if (!canRequestChanges(state, request.text)) reject('Leave a comment on the proposal or write a message first');
            const message = request.text ? newThread(draft, 'message', { text: request.text }, {}) : undefined;
            draft.setPhases({ ...state.phases, changesRequestedAt: now });
            noteYours(draft, { title: 'You requested changes', ...(request.text ? { detail: request.text.slice(0, 80) } : {}) });
            return {
                event: {
                    type: 'proposal.requestChanges',
                    ...(request.text ? { text: request.text } : {}),
                    ...(message ? { threadId: message.id } : {}),
                    openComments: openComments(state, ['proposal']).map((open) => open.id)
                }
            };
        }
        case 'ask.done': {
            draft.setPhases({ ...state.phases, ended: { how: 'finished', at: now } });
            noteYours(draft, { title: 'You sent your answers' });
            return { event: { type: 'ask.done', context: askTranscript(draft.state), pitchCard: request.pitchCard } };
        }
        case 'session.end': {
            const how = endHow(state);
            draft.setPhases({ ...state.phases, ended: { how, at: now } });
            noteYours(draft, { title: how === 'finished' ? 'You finished the session' : 'You cancelled the session' });
            return { event: { type: 'session.end', how } };
        }
        default:
            return {};
    }
}
