import { EventEmitter, once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
    CallToolRequestSchema,
    type CallToolResult,
    ListToolsRequestSchema,
    type Tool
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { annotateComments, currentSnapshot } from '../shared/annotate.js';
import { askTranscript } from '../shared/ask.js';
import {
    currentPhase,
    decisionRows,
    directionTabs,
    isReadOnly,
    outstandingItems,
    phase1Gate,
    phase1Stage
} from '../shared/derive.js';
import { emitBatch, type LoggedEvent, type LoggedEventType } from '../shared/events.js';
import { toIssues } from '../shared/issues.js';
import { layoutFits, type PitchCard, type PitchSource } from '../shared/pitch.js';
import { roundPages } from '../shared/readthrough.js';
import { currentRound, deckSlides, deriveComments, reviewStage, roundItems, slideShown } from '../shared/review.js';
import { type PlanFormat, planDir, type SessionKind, StateFileError } from '../shared/state.js';
import {
    annotateInput,
    askInput,
    DEFAULT_WAIT_SEC,
    openInput,
    pitchInput,
    reviewInput,
    stateInput,
    waitInput
} from '../shared/tools.js';
import { moveHints } from './annotate.js';
import type { ChannelNotifier } from './delivery.js';
import { RejectedError } from './draft.js';
import { HostError } from './hosts.js';
import { type PageServer, startPageServer } from './http.js';
import { itemName, Library, localDate } from './library.js';
import { ChangeLockedError } from './lock.js';
import type { BrowserOpener } from './opener.js';
import type { OpenSpecRunner } from './openspec.js';
import type { CopyImage } from './pitch/clipboard.js';
import { type CardAssets, CardDrawer } from './pitch/draw.js';
import { hasPlan } from './plans.js';
import { plansDirOf, rememberRepo } from './registry.js';
import { type ReviewHost, resolveTarget, reviewIdFor } from './review.js';
import { CHANGE_ID, plansRootFor, Session } from './session.js';
import { GitError } from './worktree.js';

export { DEFAULT_WAIT_SEC };

/** A tool's JSON Schema, generated from the shared zod schema so the contract has one source. */
function inputSchema(schema: z.ZodType): Tool['inputSchema'] {
    const { $schema: _ignored, ...json } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<
        string,
        unknown
    >;
    return { ...json, type: 'object' } as Tool['inputSchema'];
}

/** How an opener serves a session other than the open one, which every opener's description says. */
const TAKES_OVER =
    'Opening another session than the open one serves it on the page already open, at the same URL, whose tab reloads onto ' +
    'it, and opens the browser only when no tab shows it; newPage: true serves it under a new URL in a new window instead. ';

/** The planning server's opener. */
const OPEN_TOOL: Tool = {
    name: 'planroom_open',
    description:
        'Open or resume the Planroom planning page for a change. A new plan becomes an OpenSpec change in openspec/changes/<changeId>/ ' +
        '(created when it does not exist), or with format "markdown", the default in a repo with no openspec/ directory, a plan at ' +
        "<plans folder>/<changeId>/<changeId>.md, in the repo's folder for Markdown plans: the one remembered for it on this machine, else agent-plans/. " +
        'When the repo has neither, a new Markdown plan is refused at `plansDir`: ask the user where its Markdown plans should go, then call again with plansDir. ' +
        'Returns { url, resumed, phase, format, planDir, cursor, repoRoot }: print the url for the user, and pass cursor as `after` to planroom_wait. ' +
        "planDir is the plan's folder, where its files are written. " +
        'Plan paths are relative to repoRoot, the repo the server plans in, which is not your working directory when the server was started with --dir. ' +
        TAKES_OVER +
        "Without a changeId it opens the plan browser instead, where the user picks one of the repo's plans, and returns { url, browsing: true, repoRoot }: " +
        'print the url, then call planroom_wait with after 0. Once the user picks a plan it is refused naming that plan: call planroom_state to load it.',
    inputSchema: inputSchema(openInput)
};

/** The question server's opener. */
const ASK_TOOL: Tool = {
    name: 'planroom_ask',
    description:
        'Ask the user a series of questions on a live page, at any point in your work and in any repo: no phases, no write-up, ' +
        'just question and info cards, comments and messages both ways. Use it instead of asking in chat whenever you have ' +
        'more than one question for the user. Returns { url, askId, resumed, cursor, repoRoot }: print the url, then ' +
        'planroom_emit question.upsert events (any input but "directions", no `direction`), reply to comments with comment.reply, ' +
        'and planroom_wait from `cursor` for answers. When the user sends their answers, planroom_wait returns an ask.done ' +
        'event whose `context` is every question, answer and thread as Markdown, and whose `file` is the `output` path it was ' +
        'also written to. The ask is then read-only: call planroom_ask with the same askId to ask more, which reopens it once ' +
        'you have had its ask.done. Until then it returns `sent: true` and the ask stays read-only: planroom_wait from `cursor` for the ask.done first. ' +
        TAKES_OVER,
    inputSchema: inputSchema(askInput)
};

/** The review server's opener. */
const REVIEW_TOOL: Tool = {
    name: 'planroom_review',
    description:
        'Open or resume a Planroom Review of a Bitbucket Cloud or Azure DevOps PR (a link or a number of the origin repo; the origin remote ' +
        'names the host) or a branch: a branch with an ' +
        'open PR in the origin repo reviews that PR, otherwise or with local: true the local branch (nothing is posted for it until ' +
        'the reviewer switches it to its PR on the page). ' +
        TAKES_OVER +
        'The server fetches the PR, adds a temporary git worktree at its head under .planroom/reviews/<id>/worktree, ' +
        'and opens the review page. Returns { url, reviewId, resumed, stage, round, pr, files, worktree, diff, index, preferences, postable, cursor, repoRoot }: ' +
        'print the url, read the code in `worktree` (never in your working directory), and planroom_wait from `cursor`. `diff` is the ' +
        'commit range under review: run `git diff <base> <head>` in the worktree. `index` is the diff line by line, for a read-through: ' +
        "each file's hunks, its Housekeeping reason or spacing-only hunks and whether it is a test, plus repeated edits and moved blocks as hints. " +
        '`preferences` say which your-take cards to use and how many, and the read-through settings. Build nothing and start no reviewer ' +
        'subagent before the reviewer starts the round from the page: `reviewers.start` names the `technique` (deck, readthrough, both, or agent: the review alone, with no deck and no read-through) ' +
        'and how many reviewers, at what model and effort, with `reviewers.plans` for a separate plan reviewer of any planning documents, and `technique` and `reviewers` return it once they have. A posted review whose PR head has moved resumes as the next round, whose `earlier` comments you follow up.',
    inputSchema: inputSchema(reviewInput)
};

/** The pitch card server's opener. */
const PITCH_TOOL: Tool = {
    name: 'planroom_pitch',
    description:
        'Make a pitch card: one PNG that pitches one change, such as a feature request, a refactor or a tooling change, so a ' +
        'senior can decide fast whether to look into it. Make one when the user asks; offer one when you spot an idea worth ' +
        'pitching, and make nothing without their yes. Send the whole `card` (see references/card-blocks.md in the ' +
        'planroom-pitch skill): it opens on a draft page where the user drops pins to comment, compares layouts, and copies ' +
        'or downloads the card, which files it in ~/Planroom/. Returns { url, pitchId, resumed, cursor, repoRoot }: print the ' +
        'url, answer pins with comment.reply and send the changed card with card.upsert, and planroom_wait from `cursor`. ' +
        'With `quick: true` there is no page: the PNG is drawn, filed in ~/Planroom/ and copied to the clipboard, or opened in ' +
        'a browser when the clipboard cannot be filled, and the file path is returned: show the card and give the path. ' +
        '`saved` reopens a card filed in ~/Planroom/ from its source. ' +
        TAKES_OVER,
    inputSchema: inputSchema(pitchInput)
};

/** The tools every server serves after its opener, over whichever session it opened. */
const SESSION_TOOLS: Tool[] = [
    {
        name: 'planroom_emit',
        description:
            'Apply a batch of agent events to the open page, atomically: question.upsert/close/merge, understanding.update, ' +
            'doc.section.upsert, doc.block.upsert, comment.reply (markdown `text`, optionally with diagram, table or other `blocks`), comment.edit (rewrite your reply in place), suggestion.decline, proposal.trace, proposal.ready, ' +
            'quiz.add (multiple-choice questions answering a quiz.request, each `about` a ref it listed as seen); ' +
            'in a review, slide.upsert, slide.remove, deck.progress, deck.publish, item.upsert, item.withdraw, summary.draft, earlier.label, and for the read-through read.outline, read.page.upsert, read.page.add and read.page.walk. ' +
            'Slides and their blocks can change or go at any time, also once published, and read.outline can be sent again to restructure the read-through. Each session kind refuses the events of the others. ' +
            'A malformed batch applies nothing and lists every problem by path. A block whose config fails its type is still stored, ' +
            'shown as an error card, and listed in blockProblems: fix it in place by re-sending it, never by adding a new one. `summary` labels the write-up revision. `doing` tells the user what you are on next, ' +
            'e.g. "researching how alarms are indexed", until your next planroom_wait. `subagents` lists what each subagent you are waiting on is doing, ' +
            'and lasts across waits until you send a new list, [] once they have all reported back. Both can be sent with no events: ' +
            'send that emit in the same message as the tool calls it describes, since one on its own costs a whole turn. ' +
            'Block shapes: references/blocks.md in the planroom, planroom-ask or planroom-review skill.',
        inputSchema: inputSchema(emitBatch)
    },
    {
        name: 'planroom_wait',
        description:
            'Wait for page events (answers, comments, submissions, validation results) after a cursor. Returns at once when events are ' +
            'waiting, otherwise when one arrives or the timeout passes ({ events: [], timedOut: true }). Checklist ticks and assumption ' +
            'confirmations need no reply, so they never end a wait on their own: they come with the next event or at the timeout. ' +
            'Handle events in seq order, then call again with `after` set to the last seq you handled. When `more` is true, call again right away. ' +
            'Leave timeoutSec unset. While your subagents run, do not wait: end your turn, and you are woken as each one reports back.',
        inputSchema: inputSchema(waitInput)
    },
    {
        name: 'planroom_state',
        description:
            'Return the whole planning session: questions and answers, the write-up, comment threads, phases, validation and your event cursor, ' +
            'and for a plan its folder, planDir. ' +
            'For an ask, `context` is its questions, answers and threads as Markdown so far. ' +
            'Use it to rebuild context after a compaction or in a resumed session.',
        inputSchema: inputSchema(stateInput)
    }
];

const ANNOTATE_TOOL: Tool = {
    name: 'planroom_annotate',
    description:
        'Open or resume Planroom Annotate on your own PR (a Bitbucket Cloud or Azure DevOps link, or a number of the origin repo) ' +
        'or a branch: a branch with an open PR in the origin repo annotates that PR, otherwise or with local: true the local branch ' +
        '(its comments wait on the page, to copy as Markdown, until the author switches it to its PR). ' +
        TAKES_OVER +
        'With the branch checked out, the server snapshots the working copy, uncommitted edits included, without touching the ' +
        'branch, the index or any file. Returns { url, annotateId, resumed, target, pr, scope, density, snapshot, files, diff, ' +
        'moves, annotations, rework, posted, cursor, repoRoot }: print the url, read the code in your working directory (or with ' +
        '`rework.off` at `diff.head`), set the scope with scope.set, then draft comments with annotation.upsert and planroom_wait ' +
        'from `cursor`. `diff` is the snapshot: run `git diff <base> <head>`. `moves` hints at code that moved, to confirm by reading. ' +
        'After each rework, emit snapshot.take. Commit and push only when a push.request asks.',
    inputSchema: inputSchema(annotateInput)
};

/**
 * Each server's tools as `tools/list` returns them, with input schemas generated from the shared zod schemas: the
 * planning server (`plan`) opens plans, the question server (`ask`) opens asks, so a user can turn either off in `/mcp`.
 */
export const TOOLS: Record<SessionKind, Tool[]> = {
    plan: [OPEN_TOOL, ...SESSION_TOOLS],
    ask: [ASK_TOOL, ...SESSION_TOOLS],
    review: [REVIEW_TOOL, ...SESSION_TOOLS],
    pitch: [PITCH_TOOL, ...SESSION_TOOLS],
    annotate: [ANNOTATE_TOOL, ...SESSION_TOOLS]
};

/** Each server's name, which `planroom install` registers it under and channel messages carry as their source. */
export const SERVER_NAMES: Record<SessionKind, string> = {
    plan: 'planroom',
    ask: 'planroom-ask',
    review: 'planroom-review',
    pitch: 'planroom-pitch',
    annotate: 'planroom-annotate'
};

/** How page events reach the agent, from the server named `source`. */
const delivery = (source: string) =>
    [
        'Page events arrive through planroom_wait. When this Claude Code session was launched with channels, events that arrive while you',
        `are not waiting are also pushed to you as <channel source="${source}" seq="…" kind="…" change_id="…"> messages. They are the same`,
        'events planroom_wait returns: handle events strictly in seq order, skip any seq you have already handled, and pass the highest',
        'seq you handled as `after` to your next planroom_wait.'
    ].join(' ');

/**
 * The server instructions the agent session receives when it connects: load the skill, print the URL, handle events in
 * seq order.
 */
export const INSTRUCTIONS: Record<SessionKind, string> = {
    plan: [
        'Planroom is the live planning page for changes in any repo, proposed as an OpenSpec change or, in any repo and by default in one with no openspec/ directory, a Markdown plan.',
        'Load the planroom skill before calling these tools.',
        'planroom_open returns the page URL: always print it for the user.',
        delivery(SERVER_NAMES.plan)
    ].join(' '),
    ask: [
        'Planroom Ask puts a series of questions for the user on a live page of question cards, in any repo and at any point in your work,',
        'and hands the answers back as context. Load the planroom-ask skill before calling these tools.',
        'planroom_ask returns the page URL: always print it for the user.',
        delivery(SERVER_NAMES.ask)
    ].join(' '),
    review: [
        'Planroom Review walks a reviewer through a Bitbucket or Azure DevOps PR or a local branch on a live page: a deck of slides, then the review',
        'findings they agree with, reword or reject, then the comments to post. Load the planroom-review skill before calling these tools.',
        'planroom_review returns the page URL: always print it for the user.',
        delivery(SERVER_NAMES.review)
    ].join(' '),
    pitch: [
        'Planroom Pitch makes pitch cards: one picture that pitches one change for a ticket, drafted on a live page or made',
        'straight to the clipboard. Load the planroom-pitch skill before calling these tools.',
        'planroom_pitch returns the page URL: always print it for the user.',
        delivery(SERVER_NAMES.pitch)
    ].join(' '),
    annotate: [
        'Planroom Annotate helps the author of a PR explain it: short comments on changed lines saying why each change exists,',
        'which the author keeps, rewords or drops on a live page before they are posted, and pushback the agent reworks the code for.',
        'Load the planroom-annotate skill before calling these tools.',
        'planroom_annotate returns the page URL: always print it for the user.',
        delivery(SERVER_NAMES.annotate)
    ].join(' ')
};

export interface PlanroomOptions {
    /** Which server this is: `plan` serves planroom_open, `ask` planroom_ask, `review` planroom_review. */
    kind: SessionKind;
    /** For the review server: access to the origin's PR host and the preferences file, worked out on its first review. */
    reviewHost?: () => Promise<ReviewHost>;
    /** Planroom's version, which the server reports when the agent connects. */
    version: string;
    repoRoot: string;
    /** The built SPA (`dist/ui`). */
    uiDir: string;
    cli: OpenSpecRunner;
    openBrowser: BrowserOpener;
    /** The list of repos Planroom has run in, for the plan switcher. Unset: it lists this repo's plans only. */
    registryFile?: string;
    /** The home folder whose `Planroom/` keeps filed cards and copies of accepted plans. Unset: nothing is filed. */
    home?: string;
    /** The wasm and fonts pitch cards are drawn with. Unset: this server draws no cards. */
    cardAssets?: CardAssets;
    /** Puts a PNG on the clipboard, for the quick path. Unset: the quick path opens the PNG in the browser instead. */
    copyImage?: CopyImage;
    now?: () => Date;
}

export interface Planroom {
    readonly server: Server;
    /** The open session, if any. */
    readonly session: Session | undefined;
    readonly url: string | undefined;
    close(): Promise<void>;
}

/** A tool result carrying `value` as JSON text. */
function ok(value: unknown): CallToolResult {
    return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

/** A tool error result: the rejection's issues, the lock holder's URL, or the error message. */
function failed(error: unknown): CallToolResult {
    let body: Record<string, unknown>;
    if (error instanceof RejectedError) body = { error: 'Rejected; nothing was applied.', issues: error.issues };
    else if (error instanceof ChangeLockedError) body = { error: error.message, url: error.holder.url };
    else if (error instanceof StateFileError || error instanceof HostError || error instanceof GitError)
        body = { error: error.message };
    else body = { error: error instanceof Error ? error.message : String(error) };
    return { content: [{ type: 'text', text: JSON.stringify(body) }], isError: true };
}

/** Parse a tool's arguments, rejecting with every issue by path. Missing arguments parse as `{}`. */
function parseArgs<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new RejectedError(toIssues(parsed.error), 400);
    return parsed.data;
}

/** The page events after which the session is read-only and Planroom shuts down once the agent has them. */
const ENDS_SESSION: ReadonlySet<LoggedEventType> = new Set<LoggedEventType>(['proposal.accept', 'session.end', 'ask.done']);

/** The channel message for one event: a readable first line, then the event itself. */
export function channelContent(event: LoggedEvent): string {
    return `Planroom page event ${event.seq} (${event.type}):\n${JSON.stringify(event)}`;
}

/**
 * A Planroom MCP server: the planning server or the question server, each with its four tools over one session at a
 * time, the `claude/channel` capability for push delivery, and the page's web server, started on the first open.
 */
export function createPlanroom(options: PlanroomOptions): Planroom {
    const { kind } = options;
    const opener = { plan: OPEN_TOOL, ask: ASK_TOOL, review: REVIEW_TOOL, pitch: PITCH_TOOL, annotate: ANNOTATE_TOOL }[kind].name;
    const server = new Server(
        { name: SERVER_NAMES[kind], version: options.version },
        { capabilities: { tools: {}, experimental: { 'claude/channel': {} } }, instructions: INSTRUCTIONS[kind] }
    );
    let session: Session | undefined;
    let url: string | undefined;
    let pages: PageServer | undefined;
    let opening: Promise<unknown> = Promise.resolve();
    /** Set when the page switched plans under the agent, until it reads the new one with planroom_state or planroom_open. */
    let switchedTo: string | undefined;
    /** Set once the agent opened the plan browser, until the page server stops. With no plan open, waits park on it. */
    let browsing = false;
    /** Emits `picked` when the user opens a plan from a page, waking waits parked on the plan browser. */
    const picks = new EventEmitter();

    const notifierFor =
        (changeId: string): ChannelNotifier =>
        (event) =>
            server.notification({
                method: 'notifications/claude/channel',
                params: {
                    content: channelContent(event),
                    meta: { seq: String(event.seq), kind: event.type, change_id: changeId }
                }
            });

    const current = (): Session => {
        if (!session || session.closed)
            throw new RejectedError([{ path: '', message: `No Planroom session is open. Call ${opener} first.` }], 409);
        return session;
    };

    /** The open session for a tool that acts on the plan the agent knows: refused once the page switched plans under it. */
    const known = (): Session => {
        const live = current();
        if (switchedTo)
            throw new RejectedError(
                [
                    {
                        path: '',
                        message: `The user switched the page to the plan for ${switchedTo}; nothing was applied. Call planroom_state to load that plan, then wait from its cursor.`
                    }
                ],
                409
            );
        return live;
    };

    /** Run opens one at a time, in call order, whether the agent or the page asked. */
    const serially = <T>(fn: () => Promise<T>): Promise<T> => {
        const run = opening.then(fn);
        opening = run.catch(() => undefined);
        return run;
    };

    const closeSession = async () => {
        if (!session) return;
        pages?.remove(session);
        await session.close();
        session = undefined;
        url = undefined;
    };

    /**
     * Once the agent has the accept or end, event `seq`, close the session and stop the page server. The agent waits on
     * it no more, so the event counts as read and a resume carries on past it. The MCP connection stays up, so a later
     * open serves the page again. A reopen in the meantime keeps it up.
     */
    const shutDown = async (ended: Session, seq: number) => {
        if (session !== ended || !isReadOnly(ended.current)) return;
        await ended.acknowledge(seq);
        await closeSession();
        await pages?.close();
        pages = undefined;
        browsing = false;
    };

    /** The page server, started on first use. */
    const pageServer = async (): Promise<PageServer> =>
        (pages ??= await startPageServer({
            uiDir: options.uiDir,
            repoRoot: options.repoRoot,
            version: options.version,
            openPlan: (id) => serially(() => switchPlan(id)),
            ...(options.registryFile ? { registryFile: options.registryFile } : {})
        }));

    /** ~/Planroom, where pitches file their cards and plans their copies on accept. */
    const library = options.home ? new Library(options.home) : undefined;
    let loading: Promise<CardDrawer> | undefined;
    /** The card drawer, loaded on first use and kept; a failed load is tried again next time. */
    const drawer = (): Promise<CardDrawer> => {
        if (!options.cardAssets) return Promise.reject(new Error('This Planroom has no fonts or wasm to draw cards with'));
        if (!loading) {
            const load = CardDrawer.load(options.cardAssets);
            load.catch(() => {
                if (loading === load) loading = undefined;
            });
            loading = load;
        }
        return loading;
    };
    /** The library, or a refusal when this server has none to file cards in. */
    const libraryOrRefuse = (): Library => {
        if (!library) throw new Error('This Planroom has no ~/Planroom folder to file cards in');
        return library;
    };

    /** What every session opens with besides its own id and title. */
    const base = { repoRoot: options.repoRoot, cli: options.cli, ...(options.now ? { now: options.now } : {}) };

    /** The repo's Markdown plans folder, as remembered on this machine. */
    const rememberedPlansRoot = async () =>
        options.registryFile ? await plansDirOf(options.registryFile, options.repoRoot) : undefined;

    /** Open a change's plan, its Markdown one under `plansRoot`, for `serve`. */
    const openPlan = async (changeId: string, plansRoot: string | undefined, title?: string, format?: PlanFormat) => {
        const opened = await Session.open({
            ...base,
            changeId,
            ...(plansRoot ? { plansRoot } : {}),
            ...(title ? { title } : {}),
            ...(format ? { format } : {})
        });
        // An accepted plan is copied there.
        opened.session.library = library;
        return opened;
    };

    /**
     * Open a session and serve it in place of the open one: on the open one's page, whose tabs reload onto it, or with
     * `newPage` under a new URL. The new session is opened (id checked, lock taken) and served before the previous one
     * closes, so a failed open leaves the previous session as it was. `shown` says a tab had the page it took over open.
     */
    const serve = async (
        opening: () => Promise<{ session: Session; resumed: boolean }>,
        newPage: boolean
    ): Promise<{ live: Session; url: string; resumed: boolean; shown: boolean }> => {
        const opened = await opening();
        const { changeId } = opened.session;
        const taken = !newPage && session && url ? { previous: session, url } : undefined;
        let openedUrl: string;
        let shown = false;
        try {
            const page = await pageServer();
            openedUrl = taken?.url ?? page.add(opened.session);
            await opened.session.publishUrl(openedUrl);
            if (taken) shown = page.swap(taken.previous, opened.session);
            await closeSession();
        } catch (error) {
            pages?.remove(opened.session);
            await opened.session.close();
            throw error;
        }
        session = opened.session;
        url = openedUrl;
        session.setNotifier(notifierFor(changeId));
        return { live: opened.session, url: openedUrl, resumed: opened.resumed, shown };
    };

    /** The open session and its page URL when it is the `wanted` kind's `id`, which opening again returns as it is. */
    const openHere = (wanted: SessionKind, id: string): { live: Session; url: string } | undefined =>
        session && !session.closed && session.current.kind === wanted && session.changeId === id && url
            ? { live: session, url }
            : undefined;

    /** Open the plan browser's page in the browser. Any open plan stays open until the user picks another there. */
    const browse = async () => {
        const { browseUrl } = await pageServer();
        browsing = true;
        return {
            url: browseUrl,
            browsing: true,
            repoRoot: options.repoRoot,
            browserOpened: await options.openBrowser(browseUrl)
        };
    };

    /**
     * Open a change for the agent, or return the open one, and open its page in the browser unless a tab shows it
     * already. Without one, browse.
     */
    const open = async (input: unknown) => {
        const { changeId, title, format, plansDir, newPage } = parseArgs(openInput, input);
        if (!changeId) return browse();
        switchedTo = undefined;
        const here = openHere('plan', changeId);
        if (here && format && format !== here.live.current.format)
            throw new RejectedError(
                [
                    {
                        path: 'format',
                        message: `${changeId} is open with format "${here.live.current.format}"; open it without a format`
                    }
                ],
                409
            );
        const plansRoot = plansRootFor(options.repoRoot, changeId, format, plansDir, await rememberedPlansRoot());
        const {
            live,
            url: openedUrl,
            resumed,
            shown
        } = here
            ? { ...here, resumed: true, shown: true }
            : await serve(() => openPlan(changeId, plansRoot, title, format), Boolean(newPage));
        live.delivery.touch();
        // A repo with no openspec/ is only known once it has a plan, and its plans folder once it is chosen. A failure only
        // hides its plans elsewhere, or asks for the folder again.
        if (options.registryFile) await rememberRepo(options.registryFile, options.repoRoot, plansDir).catch(() => undefined);
        return {
            url: openedUrl,
            resumed,
            phase: currentPhase(live.current),
            format: live.current.format,
            planDir: planDir(live.current.format, live.changeId, live.current.plansRoot),
            cursor: live.current.agentCursor,
            repoRoot: options.repoRoot,
            browserOpened: shown ? false : await options.openBrowser(openedUrl)
        };
    };

    /**
     * Open an ask for the agent, or return the open one, and open its page in the browser unless a tab shows it
     * already. A sent ask reopens for more questions once the agent has had its answers; until then it stays read-only
     * and says `sent`.
     */
    const ask = async (input: unknown) => {
        const { askId, title, output, newPage } = parseArgs(askInput, input);
        switchedTo = undefined;
        const here = openHere('ask', askId);
        const {
            live,
            url: openedUrl,
            resumed,
            shown
        } = here
            ? { ...here, resumed: true, shown: true }
            : await serve(
                  () =>
                      Session.openAsk({
                          ...base,
                          askId,
                          ...(title ? { title } : {}),
                          ...(output !== undefined ? { output } : {})
                      }),
                  Boolean(newPage)
              );
        if (output !== undefined) await live.setOutput(output);
        const sent = !(await live.reopenAsk());
        live.delivery.touch();
        return {
            url: openedUrl,
            askId,
            resumed,
            ...(sent ? { sent: true } : {}),
            cursor: live.current.agentCursor,
            repoRoot: options.repoRoot,
            browserOpened: shown ? false : await options.openBrowser(openedUrl)
        };
    };

    /**
     * The quick path: draw the card, file it and its source in ~/Planroom, and put the PNG on the clipboard, with no
     * page. When the clipboard cannot be filled, open the PNG in the browser instead. Filing the same card again
     * replaces it, keeping the day it was first filed.
     */
    const quickPitch = async (pitchId: string, card: PitchCard, from: PitchSource | undefined) => {
        if (!CHANGE_ID.test(pitchId))
            throw new RejectedError(
                [
                    {
                        path: 'pitchId',
                        message: `"${pitchId}" is not kebab-case: use lowercase letters, digits and single hyphens`
                    }
                ],
                400
            );
        const shelf = libraryOrRefuse();
        const now = options.now?.() ?? new Date();
        const filedOn = (await shelf.filedOn(options.repoRoot, pitchId)) ?? localDate(now);
        const drawn = await (await drawer()).draw(card, { id: pitchId, date: filedOn });
        const { png: file } = await shelf.fileCard(itemName(filedOn, now, options.repoRoot, pitchId), drawn.png, {
            planroom: 'pitch-card',
            version: 1,
            repo: options.repoRoot,
            pitchId,
            filedOn,
            card,
            ...(from ? { from } : {})
        });
        const copied = options.copyImage
            ? await options.copyImage(file)
            : { copied: false as const, problem: 'This Planroom has no clipboard tool' };
        if (copied.copied) return { quick: true, pitchId, file, copied: true };
        return {
            quick: true,
            pitchId,
            file,
            copied: false,
            problem: copied.problem,
            browserOpened: await options.openBrowser(pathToFileURL(file).href)
        };
    };

    /**
     * Open a pitch for the agent, or return the open one, and open its page in the browser unless a tab shows it
     * already. A new pitch needs its card; one that exists reopens with its comments, and a card sent with it, or read
     * from a card filed in ~/Planroom (`saved`), replaces the one it had. `quick` skips the page.
     */
    const pitch = async (input: unknown) => {
        const { pitchId, card, quick, saved, from, newPage } = parseArgs(pitchInput, input);
        switchedTo = undefined;
        const source = saved ? await libraryOrRefuse().readCard(saved) : undefined;
        // The input's refinements give a pitch id or a saved card, and for the quick path a card or a saved one.
        const id = pitchId ?? source!.pitchId;
        const sent = card ?? source?.card;
        const cameFrom = from ?? source?.from;
        if (quick) return quickPitch(id, sent!, cameFrom);
        // A card filed from this repo keeps its day, so exporting it again replaces it; from another repo it is new here.
        const filedOn = source && source.repo === options.repoRoot ? source.filedOn : undefined;
        const here = openHere('pitch', id);
        const {
            live,
            url: openedUrl,
            resumed,
            shown
        } = here
            ? { ...here, resumed: true, shown: true }
            : await serve(
                  () =>
                      Session.openPitch({
                          ...base,
                          pitchId: id,
                          ...(sent ? { card: sent } : {}),
                          ...(cameFrom ? { from: cameFrom } : {}),
                          drawer,
                          library: libraryOrRefuse()
                      }),
                  Boolean(newPage)
              );
        const ended = !(await live.reopenPitch());
        if (sent && !ended)
            await live.setCard(sent, { ...(cameFrom ? { from: cameFrom } : {}), ...(filedOn ? { filedOn } : {}) });
        live.delivery.touch();
        const current = live.current.pitch;
        return {
            url: openedUrl,
            pitchId: id,
            resumed,
            ...(ended ? { ended: true } : {}),
            ...(current ? { layouts: layoutFits(current.card) } : {}),
            cursor: live.current.agentCursor,
            repoRoot: options.repoRoot,
            browserOpened: shown ? false : await options.openBrowser(openedUrl)
        };
    };

    /** The review server's access to its PR host and its preferences file, worked out once. */
    let host: Promise<ReviewHost> | undefined;

    /** What the agent works from in a review: where it stands, the change, the worktree and the preferences. */
    const reviewContext = (live: Session) => {
        const review = live.current.review!;
        const round = currentRound(review);
        const additions = round.files.reduce((sum, file) => sum + file.additions, 0);
        const deletions = round.files.reduce((sum, file) => sum + file.deletions, 0);
        return {
            reviewId: live.changeId,
            stage: reviewStage(live.current),
            round: round.n,
            target: review.target,
            pr: {
                title: review.title,
                description: review.description,
                ...(review.author ? { author: review.author } : {}),
                ...(review.link ? { link: review.link } : {}),
                ...(review.source ? { source: review.source } : {}),
                ...(review.destination ? { destination: review.destination } : {})
            },
            files: round.files,
            stats: { files: round.files.length, additions, deletions },
            worktree: live.worktreeDir,
            diff: { base: round.base, head: round.head },
            ...(round.n > 1 ? { earlier: round.earlier } : {}),
            ...(round.technique ? { technique: round.technique } : {}),
            ...(round.reviewers ? { reviewers: round.reviewers } : {}),
            index: round.index,
            preferences: live.reviewPreferences,
            postable: live.postable
        };
    };

    /**
     * Open a review for the agent, or return the open one, and open its page in the browser unless a tab shows it
     * already. Opening resolves the target first, so a resumed review whose PR head moved since it was posted starts its
     * next round.
     */
    const review = async (input: unknown) => {
        const { target, title, local, newPage } = parseArgs(reviewInput, input);
        switchedTo = undefined;
        const reviewHost = await (host ??= (
            options.reviewHost ?? (() => Promise.reject(new Error('This Planroom has no review host')))
        )());
        const resolved = await resolveTarget(options.repoRoot, target, reviewHost.access, local);
        if (title) resolved.title = title;
        resolved.id = await reviewIdFor(options.repoRoot, resolved);
        const here = openHere('review', resolved.id);
        const {
            live,
            url: openedUrl,
            resumed,
            shown
        } = here
            ? { ...here, resumed: true, shown: true }
            : await serve(() => Session.openReview({ ...base, resolved, host: reviewHost }), Boolean(newPage));
        // A branch review switched to its PR keeps up with the PR, even when reopened by the branch.
        const stored = live.current.review?.target;
        await live.syncReview(
            stored?.kind === 'pr' && resolved.target.kind === 'branch'
                ? await resolveTarget(options.repoRoot, String(stored.number), reviewHost.access)
                : resolved
        );
        live.delivery.touch();
        return {
            url: openedUrl,
            resumed,
            ...reviewContext(live),
            cursor: live.current.agentCursor,
            repoRoot: options.repoRoot,
            browserOpened: shown ? false : await options.openBrowser(openedUrl)
        };
    };

    /** What the agent works from in an annotation: the PR, the scope, the last snapshot, the comments and rework. */
    const annotateContext = (live: Session) => {
        const state = live.current;
        const annotate = state.annotate!;
        const snapshot = currentSnapshot(annotate);
        return {
            annotateId: live.changeId,
            target: annotate.target,
            pr: {
                title: annotate.title,
                description: annotate.description,
                ...(annotate.author ? { author: annotate.author } : {}),
                ...(annotate.link ? { link: annotate.link } : {}),
                ...(annotate.source ? { source: annotate.source } : {}),
                ...(annotate.destination ? { destination: annotate.destination } : {})
            },
            scope: annotate.scope ?? null,
            density: annotate.density,
            snapshot: snapshot.n,
            files: snapshot.files,
            diff: { base: snapshot.base, head: snapshot.commit },
            moves: moveHints(snapshot),
            annotations: Object.values(state.annotations).map((annotation) => {
                const mark = state.annotationMarks[annotation.id];
                return {
                    id: annotation.id,
                    kind: annotation.kind,
                    anchor: annotation.anchor,
                    text: annotation.text,
                    ...(annotation.opinion ? { opinion: annotation.opinion } : {}),
                    ...(annotation.flag ? { flag: annotation.flag } : {}),
                    ...(annotation.withdrawn ? { withdrawn: annotation.withdrawn } : {}),
                    ...(mark?.dropped ? { dropped: true } : {}),
                    ...(mark?.text !== undefined ? { reworded: mark.text } : {})
                };
            }),
            notes: Object.values(state.notes).map((note) => ({ id: note.id, anchor: note.anchor, text: note.text })),
            rework: annotate.reworkOff ? { off: annotate.reworkOff } : { on: true },
            ...(annotate.head ? { head: annotate.head } : {}),
            ...(annotate.posting ? { posting: annotate.posting } : {}),
            posted: Boolean(annotate.postedAt),
            postable: live.postable
        };
    };

    /**
     * Open an annotation for the agent, or return the open one, and open its page in the browser unless a tab shows it
     * already. A new one snapshots the working copy; a resumed one checks its branch and the PR's head again.
     */
    const annotate = async (input: unknown) => {
        const { target, local, newPage } = parseArgs(annotateInput, input);
        switchedTo = undefined;
        const annotateHost = await (host ??= (
            options.reviewHost ?? (() => Promise.reject(new Error('This Planroom has no PR host')))
        )());
        const resolved = await resolveTarget(options.repoRoot, target, annotateHost.access, local);
        resolved.id = await reviewIdFor(options.repoRoot, resolved, 'annotate');
        const here = openHere('annotate', resolved.id);
        const {
            live,
            url: openedUrl,
            resumed,
            shown
        } = here
            ? { ...here, resumed: true, shown: true }
            : await serve(() => Session.openAnnotate({ ...base, resolved, host: annotateHost }), Boolean(newPage));
        await live.syncAnnotate();
        live.delivery.touch();
        return {
            url: openedUrl,
            resumed,
            ...annotateContext(live),
            cursor: live.current.agentCursor,
            repoRoot: options.repoRoot,
            browserOpened: shown ? false : await options.openBrowser(openedUrl)
        };
    };

    /**
     * Switch the page to another plan in the repo, for its plan switcher, and return that plan's page URL. Only a
     * change that already has a plan opens this way, so the page cannot create one, and the page navigates itself.
     */
    const switchPlan = async (changeId: string): Promise<string> => {
        if (kind !== 'plan')
            throw new RejectedError(
                [
                    {
                        path: 'changeId',
                        message: `This Planroom ${{ ask: 'only asks questions', review: 'only reviews', pitch: 'only makes pitch cards', annotate: 'only annotates PRs', plan: 'plans' }[kind]}: it opens no plans`
                    }
                ],
                404
            );
        const plansRoot = await rememberedPlansRoot();
        if (!(await hasPlan(options.repoRoot, changeId, plansRoot)))
            throw new RejectedError([{ path: 'changeId', message: `${changeId} has no plan to open` }], 404);
        const here = openHere('plan', changeId);
        if (here) return here.url;
        const served = await serve(() => openPlan(changeId, plansRoot), true);
        switchedTo = changeId;
        picks.emit('picked');
        return served.url;
    };

    const handlers: Record<string, (input: unknown, signal: AbortSignal) => Promise<unknown>> = {
        planroom_open: (input) => serially(() => open(input)),
        planroom_ask: (input) => serially(() => ask(input)),
        planroom_review: (input) => serially(() => review(input)),
        planroom_pitch: (input) => serially(() => pitch(input)),
        planroom_annotate: (input) => serially(() => annotate(input)),
        planroom_emit: (input) => known().emit(input),
        planroom_wait: async (input, signal) => {
            const { after, timeoutSec } = parseArgs(waitInput, input);
            const timeout = timeoutSec ?? DEFAULT_WAIT_SEC;
            // With only the plan browser open, wait for the user to pick a plan there; `known` then refuses, naming it.
            if (browsing && (!session || session.closed)) {
                try {
                    await once(picks, 'picked', { signal: AbortSignal.any([signal, AbortSignal.timeout(timeout * 1000)]) });
                } catch {
                    return { events: [], timedOut: true, more: false, cursor: after };
                }
            }
            const live = known();
            const result = await live.wait(after, timeout, signal);
            const last = result.events[result.events.length - 1];
            // Only an accept or end from this run: one replayed from an earlier run is history.
            const ending = result.events.find((event) => event.seq > live.openedSeq && ENDS_SESSION.has(event.type));
            if (ending)
                serially(() => shutDown(live, ending.seq)).catch((error: unknown) =>
                    console.error('planroom: error while shutting down', error)
                );
            return { ...result, cursor: last?.seq ?? after };
        },
        planroom_state: async (input) => {
            parseArgs(stateInput, input);
            const live = current();
            switchedTo = undefined;
            live.delivery.touch();
            const { lastEvent: _lastEvent, counters: _counters, ...state } = live.current;
            const cursor = { cursor: live.delivery.agentCursor, latestSeq: live.delivery.lastSeq, repoRoot: options.repoRoot };
            if (state.kind === 'ask') return { url, ...cursor, context: askTranscript(state), state };
            if (state.kind === 'pitch')
                return {
                    url,
                    ...cursor,
                    pitchId: state.changeId,
                    card: state.pitch?.card ?? null,
                    version: state.pitch?.version ?? 0,
                    ...(state.pitch ? { layouts: layoutFits(state.pitch.card) } : {}),
                    filedOn: state.filedOn,
                    state
                };
            if (state.kind === 'annotate')
                return {
                    url,
                    ...cursor,
                    ...annotateContext(live),
                    comments: annotateComments(state).map(({ key, body, dropped }) => ({ key, body, dropped })),
                    state
                };
            if (state.kind === 'review') {
                const round = currentRound(state.review!);
                return {
                    url,
                    ...cursor,
                    ...reviewContext(live),
                    deck: deckSlides(state, round.n).map((slide) => ({
                        id: slide.id,
                        chapter: slide.chapter,
                        title: slide.title,
                        published: slideShown(slide, round)
                    })),
                    impact: round.impact ?? null,
                    findings: roundItems(state, round.n).map((item) => ({
                        id: item.id,
                        kind: item.kind,
                        title: item.title,
                        reaction: state.reactions[item.id]?.verdict ?? null
                    })),
                    comments: deriveComments(state, round.n).map(({ key, body, task }) => ({ key, body, task })),
                    readthrough: {
                        opened: Boolean(round.readthrough),
                        pages: roundPages(state, round.n).map((page) => ({
                            id: page.id,
                            kind: page.kind,
                            title: page.title,
                            ...(page.group ? { group: page.group } : {}),
                            pieces: page.pieces.length,
                            written: Boolean(page.content)
                        }))
                    },
                    state
                };
            }
            const gate = phase1Gate(state, state.phases.phase1.direction);
            return {
                url,
                phase: currentPhase(state),
                planDir: planDir(state.format, state.changeId, state.plansRoot),
                ...cursor,
                phase1: {
                    stage: phase1Stage(state),
                    directions: directionTabs(state),
                    resolved: gate.resolved,
                    total: gate.total,
                    canFinish: gate.canFinish
                },
                outstanding: outstandingItems(state),
                /** The write-up's Decisions table, which the page builds from the answers. */
                decisions: decisionRows(state),
                state
            };
        }
    };

    const served = new Set(TOOLS[kind].map((tool) => tool.name));
    server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: TOOLS[kind] }));
    server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
        const handler = served.has(request.params.name) ? handlers[request.params.name] : undefined;
        if (!handler) return failed(new Error(`Unknown tool ${request.params.name}`));
        try {
            return ok(await handler(request.params.arguments, extra.signal));
        } catch (error) {
            return failed(error);
        }
    });

    return {
        server,
        get session() {
            return session;
        },
        get url() {
            return url;
        },
        async close() {
            await closeSession();
            await pages?.close();
            pages = undefined;
            await server.close();
        }
    };
}
