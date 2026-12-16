import { existsSync, promises as fs } from 'node:fs';
import { dirname, join } from 'node:path';
import isEqual from 'lodash/isEqual.js';
import omit from 'lodash/omit.js';
import sortBy from 'lodash/sortBy.js';
import { currentSnapshot, type DiffEnds, diffEndsOf } from '../shared/annotate.js';
import { checkCommand, currentPhase, isReadOnly, orderedQuestions } from '../shared/derive.js';
import { type LoggedEvent, type NewLoggedEvent, type PageRequest, pageRequest } from '../shared/events.js';
import { toIssues } from '../shared/issues.js';
import type { PitchCard, PitchSource } from '../shared/pitch.js';
import type { QuestionRecord } from '../shared/questions.js';
import type { ValidationRecord } from '../shared/records.js';
import {
    type CodeAnchor,
    currentRound,
    type FolderListing,
    type Handoff,
    handoffFile,
    handoffMarkdown,
    handoffPrompt,
    MAX_QUOTED_LINES,
    type NoteRecord,
    type ReviewPreferences,
    reviewBranch,
    reviewPreferences,
    reviewStage,
    type SearchResult
} from '../shared/review.js';
import { type Revision, revisionMeta } from '../shared/revisions.js';
import { emptyState, PLAN_ROOTS, type PlanFormat, planDir, planFormat, type SessionState } from '../shared/state.js';
import type { ActivityEntry, AgentStatus, Patch, ProposalView, View } from '../shared/view.js';
import { applyAgentBatch, type BatchResult, parseBatch } from './agentApply.js';
import {
    checkHead,
    dropSnapshots,
    freshAnnotate,
    postAnnotations,
    quotedAt,
    reworkOff,
    type SnapshotResult,
    takeSnapshot
} from './annotate.js';
import { checkMarkdownPlan, scanChangeFolder, watchChangeFolder } from './changeFolder.js';
import { declares } from './declarations.js';
import { type ChannelNotifier, EventDelivery, type WaitResult } from './delivery.js';
import { Draft, RejectedError } from './draft.js';
import { readIfExists, writeAtomic } from './fsutil.js';
import { itemName, type Library, localDate } from './library.js';
import { buildLineIndex } from './lineIndex.js';
import { acquireLock, releaseLock, releaseLockSync, updateLock } from './lock.js';
import type { OpenSpecRunner } from './openspec.js';
import { applyPageRequest } from './pageApply.js';
import { type CardDrawer, type DrawnCard, partAt } from './pitch/draw.js';
import { type PostChoice, postRound } from './posting.js';
import {
    annotatePreferencesFile,
    readAnnotatePreferences,
    readPreferences,
    writeAnnotatePreferences,
    writePreferences
} from './preferences.js';
import { freshReview, nextRound, type ResolvedTarget, type ReviewHost, resolveTarget } from './review.js';
import {
    annotateDir,
    askDir,
    ignoreInGit,
    LOCAL_FILES,
    pitchDir,
    planroomDir,
    reviewDir,
    SessionStore,
    WRITE_UP_FILE
} from './store.js';
import { describeWork, followsAgent, PHASE_WORK, REVIEW_WORK, type Work } from './work.js';
import { ensureWorktree, fileAt, filePatch, GitError, git, removeWorktree } from './worktree.js';

/** The most matches a name search returns. */
export const MAX_SEARCH_MATCHES = 200;

/** kebab-case: lowercase letters and digits in words joined by single hyphens. */
export const CHANGE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** How long the top bar says "Agent editing …" after a write. */
const EDITING_MS = 8_000;
/**
 * How long a question can sit `streaming` with the agent's other updates coming through before the server asks the
 * agent to finish or close it, and how long after asking before it asks again.
 */
const STREAMING_STALE_MS = 120_000;
export const ACTIVITY_LIMIT = 60;

export interface OpenOptions {
    repoRoot: string;
    changeId: string;
    title?: string;
    /** The format for a new plan. A plan that exists keeps its own, and a different one here is refused. */
    format?: PlanFormat;
    /** The repo's folder for Markdown plans, relative to it. Unset: `agent-plans`. */
    plansRoot?: string;
    cli: OpenSpecRunner;
    /** Returns the current time; tests pass a fixed clock. */
    now?: () => Date;
}

/** What `Session.openAsk` needs: the repo, the ask's id, and for a new ask its title and transcript file. */
export interface AskOptions {
    repoRoot: string;
    askId: string;
    title?: string;
    /** The repo-relative `.md` file the transcript is written to when the user sends their answers. */
    output?: string;
    cli: OpenSpecRunner;
    now?: () => Date;
}

/** What `Session.openPitch` needs: the repo, the pitch's id, the card for a new pitch, and how to draw and file it. */
export interface PitchOptions {
    repoRoot: string;
    pitchId: string;
    /** The card a new pitch opens with. A pitch that exists keeps its own until `setCard`. */
    card?: PitchCard;
    /** The plan or ask the card sums up. */
    from?: PitchSource;
    /** Draws the card; loaded once per process, on first use. */
    drawer: () => Promise<CardDrawer>;
    /** ~/Planroom, where Copy and Download file the card. */
    library: Library;
    cli: OpenSpecRunner;
    now?: () => Date;
}

/** What `Session.openReview` needs: the repo, the resolved target, and access to its host and the preferences file. */
export interface ReviewOptions {
    repoRoot: string;
    resolved: ResolvedTarget;
    host: ReviewHost;
    cli: OpenSpecRunner;
    now?: () => Date;
}

/** What `Session.openAnnotate` needs: the repo, the resolved target, and access to its host and the preferences file. */
export interface AnnotateOptions {
    repoRoot: string;
    resolved: ResolvedTarget;
    host: ReviewHost;
    cli: OpenSpecRunner;
    now?: () => Date;
}

/** Reject an id that is not kebab-case before anything touches the disk. */
function checkId(id: string, path: string, example: string): void {
    if (!CHANGE_ID.test(id))
        throw new RejectedError(
            [{ path, message: `"${id}" is not kebab-case: use lowercase letters, digits and single hyphens, like ${example}` }],
            400
        );
}

/** How a format reads in a message. */
const FORMAT_NAME: Record<PlanFormat, string> = { openspec: 'an OpenSpec change', markdown: 'a Markdown plan' };

/**
 * The format to open `changeId` in: the one its plan was created in, else `requested`, else OpenSpec in a repo with an
 * `openspec/` directory and Markdown in one without. Refuses a requested format the existing plan was not created in,
 * and an id with a plan in both formats' folders. `plansRoot` is the repo's Markdown plans folder.
 */
export function formatFor(repoRoot: string, changeId: string, requested: PlanFormat | undefined, plansRoot?: string): PlanFormat {
    const planned = planFormat.options.filter((format) =>
        existsSync(join(planroomDir(repoRoot, format, changeId, plansRoot), 'state.json'))
    );
    const [existing] = planned;
    if (planned.length > 1) {
        const where = planned.map((format) => `${planDir(format, changeId, plansRoot)}/`).join(' and ');
        throw new RejectedError([{ path: 'changeId', message: `${changeId} has a plan in both ${where}: move one aside` }], 409);
    }
    if (existing && requested && requested !== existing) {
        throw new RejectedError(
            [
                {
                    path: 'format',
                    message: `${changeId} is already planned as ${FORMAT_NAME[existing]} in ${planDir(existing, changeId, plansRoot)}/: open it without a format, or choose another change id`
                }
            ],
            409
        );
    }
    return existing ?? requested ?? (existsSync(join(repoRoot, 'openspec')) ? 'openspec' : 'markdown');
}

/**
 * The Markdown plans folder to open `changeId` with for the agent: `plansDir`, the folder it passed for the repo, else
 * `remembered`, the repo's on this machine, else the default. Refuses `plansDir` for an OpenSpec plan, and a new
 * Markdown plan when the repo has neither and no `agent-plans/`, so the agent asks the user where its plans go.
 */
export function plansRootFor(
    repoRoot: string,
    changeId: string,
    format: PlanFormat | undefined,
    plansDir: string | undefined,
    remembered: string | undefined
): string | undefined {
    const plansRoot = plansDir ?? remembered;
    const opens = formatFor(repoRoot, changeId, format, plansRoot);
    if (plansDir !== undefined && opens !== 'markdown')
        throw new RejectedError(
            [
                {
                    path: 'plansDir',
                    message: `${changeId} opens as ${FORMAT_NAME[opens]}, which lives in ${PLAN_ROOTS.openspec}/: plansDir is for Markdown plans, so leave it out or open a new plan with format "markdown"`
                }
            ],
            400
        );
    // With no plans folder chosen and no agent-plans/, the plan cannot exist yet: a new one asks first.
    if (opens === 'markdown' && plansRoot === undefined && !existsSync(join(repoRoot, PLAN_ROOTS.markdown)))
        throw new RejectedError(
            [
                {
                    path: 'plansDir',
                    message: `${repoRoot} has no ${PLAN_ROOTS.markdown}/ folder and no folder for Markdown plans remembered: ask the user where this repo's Markdown plans should go (${PLAN_ROOTS.markdown}/ is the default), then call planroom_open again with plansDir set to that folder, relative to repoRoot. Nothing was created`
                }
            ],
            400
        );
    return plansRoot;
}

/** The fields a page view adds to the persisted state, which the server works out live. */
export type LiveFields = Pick<
    View,
    | 'agent'
    | 'activity'
    | 'revisions'
    | 'proposal'
    | 'validating'
    | 'viewOnly'
    | 'elsewhere'
    | 'preferences'
    | 'postable'
    | 'worktreeDir'
>;

/** A plan's page view: the page's fields of its persisted state, plus the live ones. */
export function viewOf(state: SessionState, live: LiveFields): View {
    const {
        changeId,
        title,
        kind,
        format,
        plansRoot,
        output,
        createdAt,
        questions,
        suggestions,
        understanding,
        sections,
        blocks,
        threads,
        checklistTicks,
        confirmedAssumptions,
        traces,
        validation,
        phases,
        revision,
        review,
        slides,
        items,
        reactions,
        takes,
        notes,
        pages,
        ticks,
        pitch,
        annotate,
        annotations,
        annotationMarks,
        filedOn,
        quiz
    } = state;
    return {
        changeId,
        title,
        kind,
        format,
        ...(plansRoot !== undefined ? { plansRoot } : {}),
        ...(output !== undefined ? { output } : {}),
        createdAt,
        questions,
        suggestions,
        understanding,
        sections,
        blocks,
        threads,
        checklistTicks,
        confirmedAssumptions,
        traces,
        validation,
        phases,
        revision,
        review,
        slides,
        items,
        reactions,
        takes,
        notes,
        pages,
        ticks,
        pitch,
        annotate,
        annotations,
        annotationMarks,
        filedOn,
        quiz,
        ...live
    };
}

/**
 * One planning session for one OpenSpec change, owned by this process. Every change
 * goes through one queue, is persisted before it is acknowledged, and is broadcast to
 * connected pages as record patches.
 */
export class Session {
    private queue: Promise<unknown> = Promise.resolve();
    private readonly listeners = new Set<(patches: Patch[]) => void>();
    /** The newest activity entries, newest first; every entry is also appended to the store's activity log. */
    private activity: ActivityEntry[];
    private activityId: number;
    /** The activity log's appends, in order, off the queue: the feed is a convenience, not the record. */
    private activityLog: Promise<void> = Promise.resolve();
    private editing: { label: string; until: number } | undefined;
    private editingTimer: NodeJS.Timeout | undefined;
    /** What the agent is on: set from what its last wait returned or its own `doing`, cleared when it waits again. */
    private work: Work | undefined;
    /** What the agent's running subagents are doing, as it last said. Kept across waits. */
    private subagents: string[] = [];
    /** When the agent's last batch applied, in ms: a question it left `streaming` before then was passed by. */
    private lastUpdate = 0;
    /** When the server last asked the agent about each question it left `streaming`, in ms. */
    private readonly askedAbout = new Map<string, number>();
    private streamingTimer: NodeJS.Timeout | undefined;
    private proposal: ProposalView;
    /** Validations in flight; more than one when the user re-runs while one is still going. */
    private validations = 0;
    private stopWatching: (() => void) | undefined;
    /** A review's access to its PR host, and its preferences file. */
    private host: ReviewHost | undefined;
    /** A review's preferences, as last read or saved. */
    private preferences: ReviewPreferences | undefined;
    /** The Post in flight, if any. */
    private posting: Promise<void> | undefined;
    /** An annotation's head check in flight, if any. */
    private checking: Promise<void> | undefined;
    /**
     * The reviewer's own comments deleted in this run, by id, as they were, so Undo brings one back whole.
     * ponytail: kept in memory only, so a restart loses them; Undo lasts seconds, so persist them only if that bites.
     */
    private readonly deletedNotes = new Map<string, NoteRecord>();
    /** ~/Planroom: a pitch files its card there on export, and a plan its copy on accept. Unset: nothing is filed. */
    library: Library | undefined;
    /** Draws a pitch's card. */
    private drawer: (() => Promise<CardDrawer>) | undefined;
    /** A pitch's card as last drawn, by card version, so the preview, a pin and an export share one drawing. */
    private drawn: { version: number; card: Promise<DrawnCard> } | undefined;
    /** Releases the lock synchronously if the process exits with the session still open. */
    private readonly exitHandler = () => releaseLockSync(this.store.lockFile);
    readonly delivery: EventDelivery;
    /** The newest seq when this session was opened: events up to it were logged by an earlier run. */
    readonly openedSeq: number;
    closed = false;

    /** Private: sessions come from `Session.open` or `Session.openAsk`, which take the lock and load the state first. */
    private constructor(
        private readonly repoRoot: string,
        /** The plan's folder, or an ask's records folder, which is never watched or validated. */
        readonly changeDir: string,
        readonly store: SessionStore,
        private state: SessionState,
        events: LoggedEvent[],
        private revisions: Revision[],
        activity: ActivityEntry[],
        private readonly cli: OpenSpecRunner,
        private readonly clock: () => Date
    ) {
        this.activity = activity;
        this.activityId = Math.max(0, ...activity.map((entry) => entry.id));
        this.delivery = new EventDelivery(events, state.agentCursor, () => clock().getTime());
        this.openedSeq = this.delivery.lastSeq;
        this.delivery.onChange(() => this.agentChanged());
        this.proposal = { files: [], scannedAt: this.nowIso() };
        process.once('exit', this.exitHandler);
    }

    /**
     * Open or resume the session for a change: reject a non-kebab-case id before
     * touching anything, scaffold an OpenSpec change with `openspec new change` when it
     * does not exist, take the lock, and restore the persisted state. A Markdown plan
     * lives in `<plansRoot>/<id>/` instead, which needs no scaffold. Its `.planroom/`
     * gets a `.gitignore` for the files that stay local.
     */
    static async open(options: OpenOptions): Promise<{ session: Session; resumed: boolean }> {
        const { repoRoot, changeId, plansRoot, cli } = options;
        checkId(changeId, 'changeId', 'add-api-rate-limiting');
        const format = formatFor(repoRoot, changeId, options.format, plansRoot);
        // Otherwise `openspec new change` would quietly create an OpenSpec root here.
        if (format === 'openspec' && !existsSync(join(repoRoot, 'openspec')))
            throw new RejectedError(
                [
                    {
                        path: 'format',
                        message: `No openspec/ directory in ${repoRoot} or above it: plan in markdown, or run \`openspec init\` first`
                    }
                ],
                400
            );
        const changeDir = join(repoRoot, planDir(format, changeId, plansRoot));
        if (format === 'openspec' && !existsSync(changeDir)) {
            await cli.newChange(changeId);
            if (!existsSync(changeDir)) throw new Error(`openspec new change did not create ${changeDir}`);
        }
        const dir = planroomDir(repoRoot, format, changeId, plansRoot);
        await ignoreInGit(dir, LOCAL_FILES);
        return Session.start(options, changeDir, new SessionStore(dir), (now) => ({
            ...emptyState(changeId, options.title?.trim() || changeId, now, format),
            ...(format === 'markdown' && plansRoot && plansRoot !== PLAN_ROOTS.markdown ? { plansRoot } : {})
        }));
    }

    /**
     * Open or resume an ask in `.planroom/asks/<askId>/`, which needs no `openspec/` and whose `.planroom/` ignores
     * itself in git. A resumed ask is as it was left: `reopenAsk` makes a sent one editable again, and `setOutput`
     * points it at another file.
     */
    static async openAsk(options: AskOptions): Promise<{ session: Session; resumed: boolean }> {
        const { repoRoot, askId, output } = options;
        checkId(askId, 'askId', 'auth-migration-questions');
        const dir = askDir(repoRoot, askId);
        await ignoreInGit(join(repoRoot, '.planroom'));
        return Session.start(options, dir, new SessionStore(dir), (now) => ({
            ...emptyState(askId, options.title?.trim() || askId, now),
            kind: 'ask',
            ...(output === undefined ? {} : { output })
        }));
    }

    /**
     * Open or resume a pitch in `.planroom/pitches/<pitchId>/`, which needs no `openspec/` and whose `.planroom/` ignores
     * itself in git. A new pitch opens with `card`. A resumed one is as it was left, with its comments: `setCard`
     * replaces its card, and `reopenPitch` makes one the user ended editable again.
     */
    static async openPitch(options: PitchOptions): Promise<{ session: Session; resumed: boolean }> {
        const { repoRoot, pitchId, card, from } = options;
        checkId(pitchId, 'pitchId', 'split-app-css');
        const dir = pitchDir(repoRoot, pitchId);
        if (!card && !existsSync(join(dir, 'state.json')))
            throw new RejectedError([{ path: 'card', message: `${pitchId} is a new pitch: send its card` }], 400);
        await ignoreInGit(join(repoRoot, '.planroom'));
        const opened = await Session.start(options, dir, new SessionStore(dir), (now) => ({
            ...emptyState(pitchId, card?.title ?? pitchId, now),
            kind: 'pitch',
            pitch: card ? { card, version: 1, ...(from ? { from } : {}) } : null
        }));
        opened.session.drawer = options.drawer;
        opened.session.library = options.library;
        return opened;
    }

    /**
     * Open or resume a review in `.planroom/reviews/<id>/`, which needs no `openspec/` and whose `.planroom/` ignores
     * itself in git. A new review starts at round 1 of the resolved target. `syncReview` then brings it up to date.
     */
    static async openReview(options: ReviewOptions): Promise<{ session: Session; resumed: boolean }> {
        const { repoRoot, resolved, host } = options;
        checkId(resolved.id, 'target', 'pr-412');
        const dir = reviewDir(repoRoot, resolved.id);
        await ignoreInGit(join(repoRoot, '.planroom'));
        const opened = await Session.start(options, dir, new SessionStore(dir), async (now) => ({
            ...emptyState(resolved.id, resolved.title, now),
            kind: 'review',
            review: await freshReview(repoRoot, resolved, now)
        }));
        opened.session.host = host;
        opened.session.preferences = await readPreferences(host.preferencesFile);
        return opened;
    }

    /**
     * Open or resume an annotation in `.planroom/annotations/<id>/`, whose `.planroom/` ignores itself in git. A new one
     * takes its first snapshot of the working copy, at the density the author chose last. `syncAnnotate` then checks
     * the branch and the PR's head.
     */
    static async openAnnotate(options: AnnotateOptions): Promise<{ session: Session; resumed: boolean }> {
        const { repoRoot, resolved, host } = options;
        checkId(resolved.id, 'target', 'pr-412');
        const dir = annotateDir(repoRoot, resolved.id);
        await ignoreInGit(join(repoRoot, '.planroom'));
        const { density } = await readAnnotatePreferences(annotatePreferencesFile(host.preferencesFile));
        const opened = await Session.start(options, dir, new SessionStore(dir), async (now) => ({
            ...emptyState(resolved.id, resolved.title, now),
            kind: 'annotate',
            annotate: await freshAnnotate(repoRoot, resolved, density, now)
        }));
        opened.session.host = host;
        return opened;
    }

    /** Take the lock, then restore the persisted state or start one from `fresh`, and watch a plan's folder. */
    private static async start(
        options: Pick<OpenOptions, 'repoRoot' | 'cli' | 'now'>,
        changeDir: string,
        store: SessionStore,
        fresh: (now: string) => SessionState | Promise<SessionState>
    ): Promise<{ session: Session; resumed: boolean }> {
        const clock = options.now ?? (() => new Date());
        await store.init();
        await acquireLock(store.lockFile, '(starting)', clock().toISOString());
        try {
            const loaded = await store.load();
            const state = loaded?.state ?? (await fresh(clock().toISOString()));
            if (!loaded) await store.saveState(state);
            const { repoRoot, cli } = options;
            const session = new Session(
                repoRoot,
                changeDir,
                store,
                state,
                loaded?.events ?? [],
                loaded?.revisions ?? [],
                await store.loadActivity(ACTIVITY_LIMIT),
                cli,
                clock
            );
            if (state.kind === 'plan') await session.startWatching();
            return { session, resumed: loaded !== undefined };
        } catch (error) {
            await releaseLock(store.lockFile);
            throw error;
        }
    }

    /** The OpenSpec change this session plans. */
    get changeId(): string {
        return this.state.changeId;
    }

    /** The committed state. Treat it as read-only: writes go through a `Draft`. */
    get current(): SessionState {
        return this.state;
    }

    /** The session clock's time as an ISO string. */
    private nowIso(): string {
        return this.clock().toISOString();
    }

    /**
     * Make a sent ask editable again for the agent's next questions, once its `ask.done` has reached the agent, and
     * count that event as read so it is not handed over again. Until then the ask stays as the user sent it: the agent
     * has their answers to read first. Resolves with whether the ask takes questions.
     */
    reopenAsk(): Promise<boolean> {
        return this.reopenEnded('Reopened for more questions');
    }

    /**
     * Make a pitch the user ended editable again, once its `session.end` has reached the agent, the same way as
     * `reopenAsk`. Resolves with whether the pitch takes changes.
     */
    reopenPitch(): Promise<boolean> {
        return this.reopenEnded('Reopened the card');
    }

    /** Reopen an ended ask or pitch whose end the agent has had, noting `title`. Resolves with whether it is open. */
    private reopenEnded(title: string): Promise<boolean> {
        return this.exclusive(async () => {
            const { ended, ...phases } = this.state.phases;
            if (!ended) return true;
            // Nothing follows an ask's `ask.done`: the page and the agent are refused once it is sent.
            const done = this.state.lastEvent?.seq ?? 0;
            if (!this.delivery.reached(done)) return false;
            this.delivery.acknowledge(done);
            const draft = new Draft(this.state, this.nowIso());
            draft.state.agentCursor = this.delivery.agentCursor;
            draft.setPhases(phases);
            draft.note({ title });
            await this.store.saveState(draft.state);
            this.commit(draft);
            return true;
        });
    }

    /**
     * Replace a pitch's card, bumping its version, when the agent opens it again with a card or from a saved source.
     * `filedOn` is the day a saved card was first filed, so exporting it again replaces the same item in ~/Planroom.
     */
    setCard(card: PitchCard, options: { from?: PitchSource; filedOn?: string } = {}): Promise<void> {
        return this.exclusive(async () => {
            const previous = this.state.pitch;
            const from = options.from ?? previous?.from;
            const filedOn = this.state.filedOn ?? options.filedOn ?? null;
            if (previous && isEqual(previous.card, card) && isEqual(previous.from, from) && filedOn === this.state.filedOn)
                return;
            const draft = new Draft(this.state, this.nowIso());
            draft.setPitch({ card, version: (previous?.version ?? 0) + 1, ...(from ? { from } : {}) });
            if (filedOn && filedOn !== this.state.filedOn) draft.setFiledOn(filedOn);
            if (!isEqual(previous?.card, card))
                draft.note({ title: previous ? 'Redrew the card' : 'Drew the card', detail: card.layout });
            await this.store.saveState(draft.state);
            this.commit(draft);
        });
    }

    /**
     * A pitch's card as it stands, drawn once per version: the page's preview, the picture a pin carries and the PNG an
     * export files are all this drawing. Refused before the agent has sent a card.
     */
    async drawCard(): Promise<{ version: number; drawn: DrawnCard }> {
        const pitch = this.state.pitch;
        if (!pitch || !this.drawer)
            throw new RejectedError([{ path: '', message: 'This pitch has no card yet: wait for the agent to send one' }], 409);
        const { version } = pitch;
        if (this.drawn?.version !== version) {
            const meta = { id: this.changeId, date: localDate(new Date(this.state.createdAt)) };
            const card = this.drawer().then((drawer) => drawer.draw(pitch.card, meta));
            // A failed drawing is not kept, so the next request draws again.
            card.catch(() => {
                if (this.drawn?.card === card) this.drawn = undefined;
            });
            this.drawn = { version, card };
        }
        return { version, drawn: await this.drawn.card };
    }

    /**
     * What a pin on the card carries to the agent: the part under the spot, when the drawing marks one there, and the
     * card picture the user pinned, saved as an asset. Empty when there is no card to pin, which the request refuses.
     */
    private async pinContext(spot: { x: number; y: number }): Promise<{ part?: string; picture?: string }> {
        if (this.state.kind !== 'pitch' || !this.state.pitch) return {};
        const { version, drawn } = await this.drawCard();
        const picture = `card-v${version}.png`;
        const file = join(this.store.assetsDir, picture);
        if (!existsSync(file)) {
            await fs.mkdir(this.store.assetsDir, { recursive: true });
            await writeAtomic(file, drawn.png);
        }
        const part = partAt(drawn.parts, spot)?.label;
        return { ...(part ? { part } : {}), picture };
    }

    /**
     * File a pitch's card and its source in ~/Planroom for a Copy or Download, keeping the day it was first filed so a
     * later export replaces the same item. Says where it went, or why it could not be filed, for the `card.export` event.
     */
    private async fileCard(draft: Draft): Promise<{ file?: string; fileError?: string }> {
        try {
            const pitch = draft.state.pitch;
            if (!pitch || !this.library) throw new Error('this Planroom has no ~/Planroom folder to file it in');
            const { drawn } = await this.drawCard();
            const filedOn = draft.state.filedOn ?? localDate(this.clock());
            const name = itemName(filedOn, this.clock(), this.repoRoot, this.changeId);
            const paths = await this.library.fileCard(name, drawn.png, {
                planroom: 'pitch-card',
                version: 1,
                repo: this.repoRoot,
                pitchId: this.changeId,
                filedOn,
                card: pitch.card,
                ...(pitch.from ? { from: pitch.from } : {})
            });
            if (draft.state.filedOn !== filedOn) draft.setFiledOn(filedOn);
            return { file: paths.png };
        } catch (error) {
            return {
                fileError: `The card could not be filed in ~/Planroom: ${error instanceof Error ? error.message : String(error)}`
            };
        }
    }

    /**
     * Keep a plan's write-up as the page drew it on submit, replacing the last one, so accepting the plan can file a
     * readable copy in ~/Planroom. Only a plan has a write-up.
     */
    async saveWriteUp(html: string): Promise<void> {
        if (this.state.kind !== 'plan')
            throw new RejectedError([{ path: '', message: 'Only a plan has a write-up to save' }], 409);
        await writeAtomic(join(this.store.dir, WRITE_UP_FILE), html);
    }

    /**
     * Copy an accepted plan into ~/Planroom: its files, and the write-up saved on submit when there is one. Keeps the day
     * it was first filed, so accepting it again replaces the same copy. Says where it went, or why it could not be
     * copied, for the `proposal.accept` event; with no library, nothing is copied and nothing is said.
     */
    private async copyPlan(draft: Draft): Promise<{ copy?: string; copyError?: string }> {
        if (!this.library) return {};
        try {
            const filedOn = draft.state.filedOn ?? localDate(this.clock());
            const name = itemName(filedOn, this.clock(), this.repoRoot, this.changeId);
            const writeUp = await readIfExists(join(this.store.dir, WRITE_UP_FILE));
            const copy = await this.library.copyPlan(name, this.changeDir, writeUp);
            if (draft.state.filedOn !== filedOn) draft.setFiledOn(filedOn);
            return { copy };
        } catch (error) {
            return {
                copyError: `The plan could not be copied to ~/Planroom: ${error instanceof Error ? error.message : String(error)}`
            };
        }
    }

    /** Point an ask's transcript at `output` from now on. */
    setOutput(output: string): Promise<void> {
        return this.exclusive(async () => {
            if (this.state.output === output) return;
            this.state = { ...this.state, output };
            await this.store.saveState(this.state);
            this.broadcast([{ field: 'output', value: output }]);
        });
    }

    /** A review's worktree, as an absolute path. */
    get worktreeDir(): string | undefined {
        return this.state.review ? join(this.repoRoot, this.state.review.worktree) : undefined;
    }

    /** Where a review's `code` excerpts are read from: its worktree, at the commit under review. */
    get codeRoot(): string | undefined {
        return this.worktreeDir;
    }

    /**
     * Bring a review up to date with its target: reopen it if the reviewer ended it, release a Post a crash cut short so
     * it can be retried, and start the next round when a posted round's head has moved. Then check the worktree out at
     * the current round's head. A reopened review starts the agent afresh, so it counts everything logged as read.
     */
    async syncReview(resolved: ResolvedTarget): Promise<void> {
        const host = this.host;
        if (!host || !this.state.review) throw new Error('syncReview outside a review');
        await this.exclusive(async () => {
            const review = this.state.review!;
            const round = currentRound(review);
            const draft = new Draft(this.state, this.nowIso());
            const { ended, ...phases } = draft.state.phases;
            if (ended) {
                draft.setPhases(phases);
                this.delivery.acknowledge(this.delivery.lastSeq);
                draft.state.agentCursor = this.delivery.agentCursor;
                draft.note({ title: 'Reopened the review' });
            }
            const { title, description, author, link } = resolved;
            const summary = { ...review, title, description, ...(author ? { author } : {}), ...(link ? { link } : {}) };
            if (round.posting?.state === 'posting') {
                summary.rounds = review.rounds.map((each) =>
                    each.n === round.n ? { ...each, posting: { state: 'partial' as const, at: draft.now } } : each
                );
            }
            // A review opened before the read-through existed has no line index yet.
            if (!round.index) {
                const index = await buildLineIndex(this.repoRoot, round.base, round.head);
                summary.rounds = summary.rounds.map((each) => (each.n === round.n ? { ...each, index } : each));
            }
            if (round.postedAt && resolved.head !== round.head) {
                const next = await nextRound(this.repoRoot, review, resolved.head, resolved.base, host.access, draft.now);
                summary.rounds = [...summary.rounds, next];
                draft.note({ title: `Round ${next.n} started`, detail: 'the author pushed since your review', kind: 'question' });
            }
            draft.setReview(summary);
            await this.store.saveState(draft.state);
            this.commit(draft);
        });
        await ensureWorktree(this.repoRoot, this.worktreeDir!, currentRound(this.state.review!).head);
    }

    /**
     * Bring a resumed annotation up to date: whether its branch is still checked out here, which decides whether rework
     * is on, and a Post that a closed session cut short, marked partial so a retry sends what is left. Then check the
     * PR's head against the last snapshot in the background.
     */
    async syncAnnotate(): Promise<void> {
        if (!this.state.annotate) throw new Error('syncAnnotate outside an annotation');
        await this.exclusive(async () => {
            const annotate = this.state.annotate!;
            const branch = annotate.source ?? (annotate.target.kind === 'branch' ? annotate.target.branch : undefined);
            const off = annotate.postedAt ? annotate.reworkOff : await reworkOff(this.repoRoot, branch);
            const { reworkOff: _off, posting, ...rest } = annotate;
            const next = {
                ...rest,
                ...(off ? { reworkOff: off } : {}),
                ...(posting
                    ? { posting: posting.state === 'posting' ? { state: 'partial' as const, at: this.nowIso() } : posting }
                    : {})
            };
            if (isEqual(next, annotate)) return;
            const draft = new Draft(this.state, this.nowIso());
            draft.setAnnotate(next);
            await this.store.saveState(draft.state);
            this.commit(draft);
        });
        this.startHeadCheck();
    }

    /** A review's preferences: this machine's `review.json`, as last read or saved. */
    get reviewPreferences(): ReviewPreferences | undefined {
        return this.preferences;
    }

    /** Whether a review can post, and what to set up while it cannot. */
    get postable(): { ready: boolean; problem?: string } | undefined {
        if (!this.host) return undefined;
        const { ready, problem } = this.host.access;
        return { ready, ...(problem ? { problem } : {}) };
    }

    /**
     * The ends of the diff `n` names, or of the current one, refused when there is none: a review's round, or an
     * annotation's snapshot. The diff, search and folder routes read through it, so both kinds serve them.
     */
    private reviewRound(n: number | undefined): DiffEnds {
        const ends = diffEndsOf(this.state, n);
        if (!ends) throw new RejectedError([{ path: 'round', message: 'There is no such round' }], 404);
        return ends;
    }

    /**
     * One round's diff, of one file or all of them, from its base to its head. `full` gives a file's diff with every
     * line of it as context, for the read-through to show a piece as it is now or as a diff.
     */
    async reviewDiff(roundNumber: number | undefined, file?: string, full = false): Promise<{ round: number; patch: string }> {
        const round = this.reviewRound(roundNumber);
        const changed = file === undefined ? undefined : round.files.find((each) => each.path === file || each.from === file);
        if (file !== undefined && !changed)
            throw new RejectedError([{ path: 'file', message: `${file} is not in round ${round.n}'s diff` }], 404);
        // A renamed file needs both its paths, or git cannot pair them and diffs it as a new file.
        const paths = changed ? [changed.path, ...(changed.from ? [changed.from] : [])] : undefined;
        return { round: round.n, patch: await filePatch(this.repoRoot, round.base, round.head, paths, full) };
    }

    /**
     * Every whole-word match of `query` in the round's reviewed commit, as a plain-text search of tracked files with
     * `git grep -n -w -F`, or with `definition` only the matches on lines that declare it, at most
     * `MAX_SEARCH_MATCHES` of them.
     */
    async reviewSearch(roundNumber: number | undefined, query: string, definition = false): Promise<SearchResult> {
        const round = this.reviewRound(roundNumber);
        const name = query.trim();
        if (!name || name.length > 200 || /[\n\r]/.test(name))
            throw new RejectedError([{ path: 'q', message: 'search for one name of at most 200 characters' }], 400);
        // ponytail: reads every match before cutting to the first 200; stream git grep and stop at 201 if a very common
        // name ever overflows the output buffer.
        let out = '';
        try {
            out = await git(this.repoRoot, ['grep', '-n', '-w', '-F', '-I', '-z', '--full-name', '-e', name, round.head, '--']);
        } catch (error) {
            // git grep exits 1 when nothing matches.
            if (!(error instanceof GitError && error.exitCode === 1)) throw error;
        }
        const prefix = `${round.head}:`;
        const found = out.split('\n').flatMap((entry) => {
            const [path = '', line = '', ...text] = entry.split('\0');
            return path.startsWith(prefix)
                ? [{ file: path.slice(prefix.length), line: Number(line), text: text.join('\0') }]
                : [];
        });
        const matches = definition ? found.filter((match) => declares(match.text, name)) : found;
        return {
            round: round.n,
            query: name,
            matches: matches.slice(0, MAX_SEARCH_MATCHES),
            truncated: matches.length > MAX_SEARCH_MATCHES
        };
    }

    /**
     * What `folder` holds in the round's reviewed commit, read with `git ls-tree`, so the read-through can show where a
     * file sits in the whole repo. Pathspecs are literal, so a name with `*` or `:(` matches only itself.
     */
    async reviewFolder(roundNumber: number | undefined, folder: string): Promise<FolderListing> {
        const round = this.reviewRound(roundNumber);
        if (folder.length > 1000 || /[\0\n\r]/.test(folder) || folder.startsWith('/') || folder.split('/').includes('..'))
            throw new RejectedError([{ path: 'path', message: 'name a folder of the repo, from its root' }], 400);
        const out = await git(this.repoRoot, [
            '--literal-pathspecs',
            'ls-tree',
            '-z',
            '--full-tree',
            round.head,
            ...(folder ? ['--', `${folder}/`] : [])
        ]);
        const entries = out
            .split('\0')
            .filter(Boolean)
            .map((line) => {
                const tab = line.indexOf('\t');
                const path = line.slice(tab + 1);
                return { name: path.slice(path.lastIndexOf('/') + 1), folder: line.split(' ')[1] === 'tree' };
            });
        return {
            round: round.n,
            path: folder,
            entries: sortBy(entries, [(entry) => !entry.folder, (entry) => entry.name.toLowerCase()])
        };
    }

    /** The code `anchor` names in the current round, from its head or, on the old side, its base; cut to what a comment quotes. */
    private async codeAt(anchor: CodeAnchor | undefined): Promise<string[] | undefined> {
        const annotate = this.state.annotate;
        if (annotate && anchor) return quotedAt(this.repoRoot, currentSnapshot(annotate), anchor);
        const review = this.state.review;
        if (!review || anchor?.start === undefined) return undefined;
        const round = currentRound(review);
        const old = anchor.side === 'old';
        const file = old ? (round.files.find((changed) => changed.path === anchor.file)?.from ?? anchor.file) : anchor.file;
        const lines = await fileAt(this.repoRoot, old ? round.base : round.head, file);
        const end = Math.min(anchor.end ?? anchor.start, anchor.start + MAX_QUOTED_LINES - 1);
        return lines?.slice(anchor.start - 1, end);
    }

    /** Write round `n`'s task file into the review's folder, from the same derivation the preview renders. */
    private async writeHandoff(n: number): Promise<Handoff> {
        const review = this.state.review!;
        const round = review.rounds.find((candidate) => candidate.n === n)!;
        const file = join(this.changeDir, handoffFile(n));
        await writeAtomic(file, handoffMarkdown(this.state, n));
        return { file, prompt: handoffPrompt(file, reviewBranch(review), round.head) };
    }

    /** Record the page URL in the lock, so a second session's error can name it. */
    async publishUrl(url: string): Promise<void> {
        await updateLock(this.store.lockFile, url, this.nowIso());
    }

    /** Run `fn` after every earlier change has committed. */
    private exclusive<T>(fn: () => Promise<T>): Promise<T> {
        const run = this.queue.then(fn, fn);
        this.queue = run.catch(() => undefined);
        return run;
    }

    // ---------------------------------------------------------------- agent side

    /** Apply a `planroom_emit` batch: all of it, or none of it with every problem reported. */
    emit(input: unknown): Promise<BatchResult> {
        this.delivery.touch();
        return this.exclusive(async () => {
            const { events, summary, doing, subagents } = parseBatch(input);
            const draft = new Draft(this.state, this.nowIso());
            // An annotation's snapshot comes first, so the rest of the batch sits on the new code.
            const take = this.state.kind === 'annotate' ? events.find((event) => event.type === 'snapshot.take') : undefined;
            const snapshot: SnapshotResult | undefined =
                take?.type === 'snapshot.take' ? await takeSnapshot(this.repoRoot, this.changeId, draft, take.reason) : undefined;
            const quoted = new Map<string, string[]>();
            const annotate = draft.state.annotate;
            await Promise.all(
                events.map(async (event) => {
                    if (event.type === 'item.upsert') {
                        const code = await this.codeAt(event.item.anchor).catch(() => undefined);
                        if (code) quoted.set(event.item.id, code);
                    }
                    if (event.type === 'annotation.upsert' && annotate) {
                        const { annotation } = event;
                        const code = await quotedAt(this.repoRoot, currentSnapshot(annotate), annotation.anchor).catch(
                            () => undefined
                        );
                        if (code) quoted.set(annotation.id, code);
                    }
                })
            );
            const { result, revision, editing, validate } = applyAgentBatch(
                draft,
                events,
                summary,
                this.preferences,
                quoted,
                snapshot
            );
            if (revision) await this.store.saveRevision(revision);
            await this.store.saveState(draft.state);
            this.commit(draft, revision);
            this.lastUpdate = Date.parse(draft.now);
            this.scheduleStreamingCheck();
            if (doing) this.work = { ...this.work, doing: followsAgent(doing) };
            if (subagents) {
                this.subagents = subagents.map(followsAgent);
                this.delivery.setSubagentsRunning(subagents.length > 0);
            }
            if (editing) this.markEditing(editing);
            else if (doing || subagents) this.agentChanged();
            if (validate) this.startValidation('proposal.ready');
            if (snapshot) this.startHeadCheck();
            return result;
        });
    }

    /** When a question last went quiet: its last change, or the last time the server asked the agent about it. */
    private quietSince(question: QuestionRecord): number {
        return Math.max(Date.parse(question.updatedAt), this.askedAbout.get(question.id) ?? 0);
    }

    /** Questions still `streaming` that the agent's later updates passed by, while Phase 1 takes questions. */
    private passedBy(): QuestionRecord[] {
        if (isReadOnly(this.state) || this.state.phases.phase1.completed) return [];
        return orderedQuestions(this.state).filter(
            (question) => question.status === 'streaming' && this.lastUpdate > this.quietSince(question)
        );
    }

    /** Check on the questions left streaming once the first of them has been quiet for `STREAMING_STALE_MS`. */
    private scheduleStreamingCheck(): void {
        clearTimeout(this.streamingTimer);
        const due = Math.min(...this.passedBy().map((question) => this.quietSince(question) + STREAMING_STALE_MS));
        if (due === Infinity) return;
        this.streamingTimer = setTimeout(() => void this.checkStreaming(), Math.max(0, due - this.clock().getTime()));
        this.streamingTimer.unref();
    }

    /** Ask the agent to finish or close each question it has left streaming that long, then schedule the next check. */
    private async checkStreaming(): Promise<void> {
        await this.exclusive(async () => {
            if (this.closed) return;
            const draft = new Draft(this.state, this.nowIso());
            const now = Date.parse(draft.now);
            const stale = this.passedBy().filter((question) => now - this.quietSince(question) >= STREAMING_STALE_MS);
            if (!stale.length) return;
            for (const question of stale) this.askedAbout.set(question.id, now);
            await this.appendServerEvent(draft, {
                type: 'streaming.check',
                questions: stale.map((question) => ({ questionId: question.id, title: question.title }))
            });
        }).catch((error: unknown) => console.error(`planroom: could not check on the questions of ${this.changeId}`, error));
        if (!this.closed) this.scheduleStreamingCheck();
    }

    /** Wait for page events after `after`. Also records the agent's cursor for the next resume. */
    async wait(after: number, timeoutSec: number, signal?: AbortSignal): Promise<WaitResult> {
        this.work = undefined;
        const result = await this.delivery.wait(after, timeoutSec * 1000, signal);
        if (result.events.length) {
            this.work = describeWork(result.events, this.state);
            this.agentChanged();
        }
        await this.saveCursor();
        return result;
    }

    /**
     * Record that the agent has read through `seq` without waiting again: for an event that ends the session, which no
     * later wait on it acknowledges.
     */
    async acknowledge(seq: number): Promise<void> {
        this.delivery.acknowledge(seq);
        await this.saveCursor();
    }

    /** Persist the agent's cursor once it has moved past the saved one, so a resume carries on from it. */
    private async saveCursor(): Promise<void> {
        if (this.delivery.agentCursor <= this.state.agentCursor) return;
        await this.exclusive(async () => {
            if (this.delivery.agentCursor <= this.state.agentCursor) return;
            this.state = { ...this.state, agentCursor: this.delivery.agentCursor };
            await this.store.saveState(this.state);
        });
    }

    /** Attach or detach the channel push for events that arrive while no wait is parked. */
    setNotifier(notifier: ChannelNotifier | undefined): void {
        this.delivery.setNotifier(notifier);
    }

    // ---------------------------------------------------------------- page side

    /**
     * Handle one page request. Accepted requests are persisted (snapshot, then log)
     * before this resolves, and the logged event's `seq` is the acknowledgement.
     */
    handlePage(input: unknown): Promise<{ seq?: number; handoff?: Handoff }> {
        return this.exclusive(async () => {
            const parsed = pageRequest.safeParse(input);
            if (!parsed.success) throw new RejectedError(toIssues(parsed.error), 400);
            if (
                (parsed.data.type === 'comments.post' || parsed.data.type === 'annotations.post') &&
                this.host &&
                !this.host.access.ready
            )
                throw new RejectedError([{ path: 'type', message: this.host.access.problem ?? 'Posting is not set up' }], 409);
            const code = parsed.data.type === 'note.save' ? await this.codeAt(parsed.data.anchor) : undefined;
            const retarget = parsed.data.type === 'review.retarget' ? await this.pullRequestFor(parsed.data.pr) : undefined;
            const spot = parsed.data.type === 'comment.create' ? parsed.data.anchor.pin : undefined;
            const pin = spot ? await this.pinContext(spot) : undefined;
            const deleted = parsed.data.type === 'note.restore' ? this.deletedNotes.get(parsed.data.id) : undefined;
            const draft = new Draft(this.state, this.nowIso());
            const outcome = applyPageRequest(draft, parsed.data, this.revisions, {
                ...(code ? { code } : {}),
                ...(retarget ? { retarget } : {}),
                ...(pin ? { pin } : {}),
                ...(deleted ? { deleted } : {})
            });
            if (outcome.preferences && this.host) {
                const preferences = reviewPreferences.parse({ ...this.preferences, ...outcome.preferences });
                await writePreferences(this.host.preferencesFile, preferences);
                this.preferences = preferences;
                this.broadcast([{ field: 'preferences', value: preferences }]);
            }
            if (outcome.density && this.host)
                await writeAnnotatePreferences(annotatePreferencesFile(this.host.preferencesFile), { density: outcome.density });
            let sent = outcome.event;
            if (sent?.type === 'ask.done') sent = { ...sent, ...(await this.writeOutput(draft.state.output, sent.context)) };
            if (sent?.type === 'card.export') sent = { ...sent, ...(await this.fileCard(draft)) };
            if (sent?.type === 'proposal.accept') sent = { ...sent, ...(await this.copyPlan(draft)) };
            const event = sent ? this.stamp(sent, draft.now) : undefined;
            if (event) draft.state.lastEvent = event;
            if (outcome.revision) await this.store.saveRevision(outcome.revision);
            await this.store.saveState(draft.state);
            if (event) await this.store.appendEvent(event);
            const before = this.state;
            this.commit(draft, outcome.revision);
            this.keepDeletedNote(parsed.data, before);
            if (event) this.delivery.publish(event);
            if (outcome.validate) this.startValidation('rerun');
            if (outcome.post) this.startPosting(outcome.post);
            if (outcome.headCheck) this.startHeadCheck();
            if (event?.type === 'session.end' && draft.state.kind === 'annotate')
                await dropSnapshots(this.repoRoot, this.changeId).catch((error: unknown) =>
                    console.error(`planroom: could not delete the snapshots of ${this.changeId}`, error)
                );
            const handoff = outcome.handoff === undefined ? undefined : await this.writeHandoff(outcome.handoff);
            return { ...(event ? { seq: event.seq } : {}), ...(handoff ? { handoff } : {}) };
        });
    }

    /**
     * The pull request a review of a local branch switches to: the one `pr` names by link or number, or with `pr` blank,
     * the open PR from the branch. Refused unless it is from the reviewed branch, so comments never land on another
     * change, and refused when the PR already has a review of its own, which reopening by the PR would open instead.
     */
    private async pullRequestFor(pr: string): Promise<ResolvedTarget> {
        const refuse = (message: string, status: 404 | 409): never => {
            throw new RejectedError([{ path: 'pr', message }], status);
        };
        const target = (this.state.review ?? this.state.annotate)?.target;
        if (!this.host || target?.kind !== 'branch')
            return refuse('Only a review or annotation of a local branch can switch to a pull request', 409);
        if (!this.host.access.ready) return refuse(this.host.access.problem ?? 'The pull request host is not set up', 409);
        const resolved = await resolveTarget(this.repoRoot, pr || target.branch, this.host.access);
        if (resolved.target.kind !== 'pr')
            return refuse(`No open pull request from ${target.branch} was found: give its link or number`, 404);
        const { number } = resolved.target;
        if (resolved.source !== target.branch)
            return refuse(`Pull request ${number} is from ${resolved.source}, not from ${target.branch}`, 409);
        const annotating = this.state.kind === 'annotate';
        if (existsSync(join((annotating ? annotateDir : reviewDir)(this.repoRoot, resolved.id), 'state.json')))
            return refuse(
                annotating
                    ? `Pull request ${number} already has its own annotation in .planroom/annotations/${resolved.id}: open that one instead`
                    : `Pull request ${number} already has its own review in .planroom/reviews/${resolved.id}: open that one instead`,
                409
            );
        return resolved;
    }

    /** Write an ask's transcript to its `output`, when it has one, and say how that went for the `ask.done` event. */
    private async writeOutput(output: string | undefined, context: string): Promise<{ file?: string; fileError?: string }> {
        if (output === undefined) return {};
        const file = join(this.repoRoot, output);
        try {
            await fs.mkdir(dirname(file), { recursive: true });
            await writeAtomic(file, context);
            return { file: output };
        } catch (error) {
            return { fileError: `${output} could not be written: ${error instanceof Error ? error.message : String(error)}` };
        }
    }

    /** Give a new event the next seq and its timestamp. */
    private stamp(event: NewLoggedEvent, at: string): LoggedEvent {
        // The spread keeps the event's own discriminant; only seq and at are added.
        return { ...event, seq: this.delivery.lastSeq + 1, at } as LoggedEvent;
    }

    /** Append a server-originated event (a validation result) the same way as a page event. */
    private async appendServerEvent(draft: Draft, event: NewLoggedEvent): Promise<LoggedEvent> {
        const logged = this.stamp(event, draft.now);
        draft.state.lastEvent = logged;
        await this.store.saveState(draft.state);
        await this.store.appendEvent(logged);
        this.commit(draft);
        this.delivery.publish(logged);
        return logged;
    }

    /** Apply a server-side change through a draft, persisted before it resolves, logging the event it returns. */
    private change(fn: (draft: Draft) => NewLoggedEvent | undefined): Promise<void> {
        return this.exclusive(async () => {
            if (this.closed) return;
            const draft = new Draft(this.state, this.nowIso());
            const event = fn(draft);
            if (event) {
                await this.appendServerEvent(draft, event);
                return;
            }
            await this.store.saveState(draft.state);
            this.commit(draft);
        });
    }

    /** Post the review's comments outside the queue, each outcome recorded inside it as it lands. */
    private startPosting(choices: Record<string, PostChoice>): void {
        const host = this.host;
        if (!host) return;
        const context = {
            repoRoot: this.repoRoot,
            client: host.access.client,
            state: () => this.state,
            change: (fn: Parameters<Session['change']>[0]) => this.change(fn),
            closed: () => this.closed
        };
        this.posting = (this.state.kind === 'annotate' ? postAnnotations(context, choices) : postRound(context, choices)).catch(
            (error: unknown) => console.error(`planroom: posting ${this.changeId} failed`, error)
        );
    }

    /** Check an annotation's PR head against its last snapshot outside the queue, storing where it stands. */
    private startHeadCheck(): void {
        const host = this.host;
        if (!host?.access.ready || this.state.annotate?.target.kind !== 'pr') return;
        const previous = this.checking ?? Promise.resolve();
        this.checking = previous.then(() =>
            this.closed
                ? undefined
                : checkHead({
                      repoRoot: this.repoRoot,
                      client: host.access.client,
                      state: () => this.state,
                      change: (fn) => this.change(fn),
                      closed: () => this.closed
                  })
        );
    }

    // ---------------------------------------------------------------- OpenSpec

    /**
     * Run validation outside the queue, strict unless the submission turned it off, then store and log the result
     * inside it. A Markdown plan is checked for its plan file instead. The result is dropped when the session has
     * closed (its lock may already be released) or the user submitted again while it ran (it describes files the new
     * submission has not written yet).
     */
    private startValidation(trigger: ValidationRecord['trigger']): void {
        const { changeId, format } = this.state;
        const { submission } = this.state.phases;
        const strict = submission?.validate ?? true;
        const markdown = format === 'markdown';
        const command = checkCommand(this.state);
        this.validations += 1;
        this.broadcast([{ field: 'validating', value: true }]);
        void (markdown ? checkMarkdownPlan(this.changeDir, changeId) : this.cli.validate(changeId, strict))
            .catch((error: unknown) => ({
                passed: false,
                issues: [
                    {
                        level: 'ERROR',
                        path: '',
                        message: `${command} could not run: ${error instanceof Error ? error.message : String(error)}`
                    }
                ]
            }))
            .then((outcome) =>
                this.exclusive(async () => {
                    // A new phase.submit replaces the submission record; every other write keeps it.
                    if (this.closed || this.state.phases.submission !== submission) return;
                    const draft = new Draft(this.state, this.nowIso());
                    const record: ValidationRecord = { ...outcome, trigger, at: draft.now };
                    draft.setValidation(record);
                    // A validation after a change request checks the revised change, so accepting is no longer held.
                    const phases = omit(draft.state.phases, 'changesRequestedAt');
                    draft.setPhases(outcome.passed ? { ...phases, proposalUnlocked: true } : phases);
                    draft.note({ title: outcome.passed ? 'Validation passed' : 'Validation failed', detail: command });
                    await this.appendServerEvent(draft, { type: 'validation.result', ...outcome, trigger });
                })
            )
            .catch((error: unknown) => console.error(`planroom: could not store the validation result for ${changeId}`, error))
            .finally(() => {
                this.validations -= 1;
                this.broadcast([{ field: 'validating', value: this.validations > 0 }]);
            });
    }

    /** Wait for any validation in flight and the activity log; tests use this to observe the result. */
    async settled(): Promise<void> {
        await this.posting;
        await this.queue;
        while (this.validations > 0) {
            await new Promise((resolve) => setTimeout(resolve, 10));
            await this.queue;
        }
        await this.activityLog;
    }

    /** Scan the change folder now and rescan whenever it changes. */
    private async startWatching(): Promise<void> {
        await this.rescan();
        this.stopWatching = watchChangeFolder(this.changeDir, () => void this.rescan());
    }

    /** Rescan the change folder and send the page the new Proposal view. */
    async rescan(): Promise<void> {
        this.proposal = await scanChangeFolder(this.changeDir, this.nowIso());
        this.broadcast([{ field: 'proposal', value: this.proposal }]);
    }

    // ---------------------------------------------------------------- page stream

    /**
     * After a page request is committed, keep the comment a `note.delete` took out of `before`, and forget one that
     * `note.restore` brought back.
     */
    private keepDeletedNote(request: PageRequest, before: SessionState): void {
        if (request.type === 'note.restore') this.deletedNotes.delete(request.id);
        const note = request.type === 'note.delete' ? before.notes[request.id] : undefined;
        if (note) this.deletedNotes.set(note.id, note);
    }

    /**
     * Swap in a draft's state and broadcast its patches, with the revision list and activity feed when they grew. The
     * feed's new entries are logged in the background.
     */
    private commit(draft: Draft, revision?: Revision): void {
        this.state = draft.state;
        const patches = draft.listPatches();
        if (revision) {
            this.revisions = [...this.revisions, revision];
            patches.push({ field: 'revisions', value: revisionMeta(this.revisions) });
        }
        if (draft.activity.length) {
            const entries = draft.activity.map((entry) => ({ ...entry, id: (this.activityId += 1) }));
            this.logActivity(entries);
            this.activity = [...entries.toReversed(), ...this.activity].slice(0, ACTIVITY_LIMIT);
            patches.push({ field: 'activity', value: this.activity });
        }
        this.broadcast(patches);
    }

    /** Append entries to the activity log after the earlier ones. A failed write costs only the feed, so it is reported, not thrown. */
    private logActivity(entries: readonly ActivityEntry[]): void {
        this.activityLog = this.activityLog
            .then(() => this.store.appendActivity(entries))
            .catch((error: unknown) => console.error(`planroom: could not log activity for ${this.changeId}`, error));
    }

    /** Show "Agent editing <label>" in the top bar for a few seconds after a write. */
    private markEditing(label: string): void {
        this.editing = { label, until: this.clock().getTime() + EDITING_MS };
        clearTimeout(this.editingTimer);
        this.editingTimer = setTimeout(() => {
            this.editing = undefined;
            this.agentChanged();
        }, EDITING_MS);
        this.editingTimer.unref();
        this.agentChanged();
    }

    /** Send the page the agent's current status. */
    private agentChanged(): void {
        this.broadcast([{ field: 'agent', value: this.agentStatus() }]);
    }

    /** The agent's status for the top bar: how it is reached, what is queued for it, and what it is editing or working on. */
    agentStatus(): AgentStatus {
        const { mode, queued, working } = this.delivery.status();
        const editing = this.editing && this.editing.until > this.clock().getTime() ? this.editing.label : undefined;
        const running = this.subagents.length;
        // A parked wait answers the user at once, but the agent is still busy while its subagents run.
        const busy = working || (running > 0 && this.delivery.waiting);
        return {
            mode: mode === 'offline' && working ? 'waiting' : mode,
            queued,
            ...(editing ? { editing } : {}),
            ...(busy ? { working: true, ...this.currentWork() } : {}),
            ...(running ? { subagents: this.subagents } : {})
        };
    }

    /** What a busy agent is on: what it received or said, else its subagents, else what the phase is about. */
    private currentWork(): Work {
        if (this.work) return this.work;
        const running = this.subagents.length;
        if (running) return { doing: `waiting on ${running === 1 ? 'a subagent' : `${running} subagents`}` };
        if (this.state.kind === 'review') return { doing: REVIEW_WORK[reviewStage(this.state)] };
        return { doing: PHASE_WORK[currentPhase(this.state)] };
    }

    /** Revision `n` in full, for the history and diff views. */
    revision(n: number): Revision | undefined {
        return this.revisions.find((rev) => rev.n === n);
    }

    /** Every revision this session holds, oldest first. */
    get allRevisions(): readonly Revision[] {
        return this.revisions;
    }

    /** The whole page view: the persisted state plus the live agent status, activity, revisions and Proposal scan. */
    view(): View {
        return viewOf(this.state, {
            agent: this.agentStatus(),
            activity: this.activity,
            revisions: revisionMeta(this.revisions),
            proposal: this.proposal,
            validating: this.validations > 0,
            ...(this.preferences ? { preferences: this.preferences } : {}),
            ...(this.postable ? { postable: this.postable } : {}),
            ...(this.worktreeDir ? { worktreeDir: this.worktreeDir } : {})
        });
    }

    /** Receive every broadcast batch of patches. Returns the unsubscribe. */
    subscribe(listener: (patches: Patch[]) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** Send patches to every subscribed page, skipping an empty batch. */
    private broadcast(patches: Patch[]): void {
        if (!patches.length) return;
        for (const listener of this.listeners) listener(patches);
    }

    /** Close the session once: end delivery and watching, let queued writes finish, then release the lock. */
    async close(): Promise<void> {
        if (this.closed) return;
        this.closed = true;
        this.delivery.close();
        this.stopWatching?.();
        clearTimeout(this.editingTimer);
        clearTimeout(this.streamingTimer);
        await this.queue.catch(() => undefined);
        await this.posting;
        await this.checking;
        await this.activityLog;
        const worktree = this.worktreeDir;
        if (worktree)
            await removeWorktree(this.repoRoot, worktree).catch((error: unknown) =>
                console.error(`planroom: could not remove the worktree of ${this.changeId}`, error)
            );
        await releaseLock(this.store.lockFile);
        process.off('exit', this.exitHandler);
        this.listeners.clear();
    }
}
