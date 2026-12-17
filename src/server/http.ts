import { execFile } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import type { Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { htmlConfig, repoPath } from '../shared/blocks.js';
import { FRAME_CSP, frameDocument } from '../shared/review.js';
import type { Revision } from '../shared/revisions.js';
import type { OpenSessions, Patch, PlanListing, StreamMessage, View } from '../shared/view.js';
import { RejectedError } from './draft.js';
import { isErrno } from './fsutil.js';
import { ChangeLockedError } from './lock.js';
import { listOpenSessions } from './openSessions.js';
import type { DrawnCard } from './pitch/draw.js';
import { listPlans, listPlansElsewhere, otherRepos } from './plans.js';
import { plansDirOf } from './registry.js';
import { PlanViewer } from './viewer.js';

/** The most lines one code excerpt returns. */
const MAX_EXCERPT_LINES = 400;
const HEARTBEAT_MS = 15_000;
const ASSET_NAME = /^[\w.-]+\.(png|jpe?g|gif|webp|svg)$/i;
/** The image types the page can paste, by the extension each is saved under. SVG is left out: it can carry script. */
const PASTE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };

/** A code excerpt for a `code` block, read from a git-tracked file. */
export interface CodeExcerpt {
    file: string;
    start: number;
    end: number;
    lines: string[];
}

/** What a plan's page shows and acts on: a live `Session`, or a `PlanViewer` that refuses every write. */
export interface ServedPlan {
    view(): View;
    subscribe(listener: (patches: Patch[]) => void): () => void;
    handlePage(input: unknown): Promise<{ seq?: number; handoff?: { file: string; prompt: string } }>;
    revision(n: number): Revision | undefined;
    readonly store: { readonly assetsDir: string };
    /** Where code excerpts are read from, when not the repo: a review's worktree. */
    readonly codeRoot?: string;
    /** A review round's diff, of one file or all of them, with every line as context when `full`. */
    reviewDiff?(round: number | undefined, file?: string, full?: boolean): Promise<{ round: number; patch: string }>;
    /** Every whole-word match of a name in a review round's commit. */
    reviewSearch?(round: number | undefined, query: string, definition?: boolean): Promise<unknown>;
    /** What one folder of a review round's commit holds. */
    reviewFolder?(round: number | undefined, folder: string): Promise<unknown>;
    /** Keep a plan's write-up as the page drew it on submit, for its copy in ~/Planroom. */
    saveWriteUp?(html: string): Promise<void>;
    /** A pitch's card as it stands, drawn: the PNG the page previews and its marked parts. */
    drawCard?(): Promise<{ version: number; drawn: DrawnCard }>;
}

export interface PageServer {
    readonly port: number;
    readonly origin: string;
    /** The plan browser's page URL, which shows no plan: it lists them, and opens one through `openPlan`. */
    readonly browseUrl: string;
    /** Serve a plan under a fresh token and return its page URL. */
    add(plan: ServedPlan): string;
    /** Stop serving a plan: its token stops working and its open streams end. */
    remove(plan: ServedPlan): void;
    /**
     * Serve `next` on the page serving `previous`, under the same token, and reload its open tabs onto it. Returns
     * whether a tab had the page open.
     */
    swap(previous: ServedPlan, next: ServedPlan): boolean;
    close(): Promise<void>;
}

export interface PageServerOptions {
    /** The built SPA (`dist/ui`). */
    uiDir: string;
    /** Code excerpts are read from git-tracked files under this root, and plans from its plan folders. */
    repoRoot: string;
    /** Switch the page to another plan by change id, resolving with its page URL. */
    openPlan: (changeId: string) => Promise<string>;
    /** The list of repos Planroom has run in, whose plans the switcher also shows and opens read-only. Unset: this repo's only. */
    registryFile?: string;
    /** Whether `openPlan` shows plans read-only, as the standalone browser does; the plan list says so. */
    readOnly?: boolean;
    /** Planroom's version, sent with each snapshot so a page built from another version can say so. */
    version?: string;
}

/** One token's page: a plan, or the plan browser when `plan` is unset. */
interface Served {
    token: Buffer;
    plan?: ServedPlan;
    streams: Set<Response>;
}

/** The plan a request's page shows; the routes that need one are behind `needsPlan`. */
function planOf(res: Response): ServedPlan {
    const { plan } = res.locals.served as Served;
    if (!plan) throw new Error('planOf outside needsPlan');
    return plan;
}

/** Refuse a plan's API on the plan browser's page, which shows none. */
function needsPlan<P>(_req: Request<P>, res: Response, next: NextFunction): void {
    if ((res.locals.served as Served).plan) next();
    else res.status(404).json({ error: 'the plan browser shows no plan' });
}

/** Compare a request's token with the session's in constant time. */
function sameToken(given: string, expected: Buffer): boolean {
    const buffer = Buffer.from(given);
    return buffer.length === expected.length && timingSafeEqual(buffer, expected);
}

/** Whether git tracks `file` under `repoRoot`. */
function isTracked(repoRoot: string, file: string): Promise<boolean> {
    return new Promise((resolve) => {
        execFile('git', ['ls-files', '--error-unmatch', '--', file], { cwd: repoRoot }, (error) => resolve(!error));
    });
}

/** Read lines `start`-`end` (1-based, inclusive) of a git-tracked file, or reject why not. */
export async function readExcerpt(repoRoot: string, file: string, lines: string): Promise<CodeExcerpt> {
    if (!repoPath.safeParse(file).success)
        throw new RejectedError([{ path: 'file', message: 'must be a repo-relative path' }], 400);
    const range = /^(\d+)(?:-(\d+))?$/.exec(lines);
    if (!range) throw new RejectedError([{ path: 'lines', message: 'must be a line number or a range such as "12-15"' }], 400);
    const start = Math.max(1, Number(range[1]));
    const end = Math.min(Number(range[2] ?? range[1]), start + MAX_EXCERPT_LINES - 1);
    if (end < start) throw new RejectedError([{ path: 'lines', message: 'the range ends before it starts' }], 400);
    if (!(await isTracked(repoRoot, file)))
        throw new RejectedError([{ path: 'file', message: `${file} is not a file git tracks` }], 404);
    const text = await fs.readFile(join(repoRoot, file), 'utf8');
    return { file, start, end, lines: text.split('\n').slice(start - 1, end) };
}

/**
 * An SVG with its animation taken out, for a reader who asked for reduced motion: CSS animation and transitions off,
 * and SMIL animation elements removed.
 * ponytail: a regex over the markup, enough for the illustrator's SVGs; parse it if a hand-made SVG trips it.
 */
export function stillSvg(svg: string): string {
    const without = svg
        .replace(/<(animate|animateTransform|animateMotion|set)\b[^>]*\/>/gi, '')
        .replace(/<(animate|animateTransform|animateMotion|set)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
    return without.replace(
        /<svg\b[^>]*>/i,
        (tag) => `${tag}<style>*{animation:none!important;transition:none!important}</style>`
    );
}

/**
 * End a page's event stream, telling it first that the session is closed so it stops reconnecting, or with `reload`,
 * that its page now serves another session.
 */
function endStream(stream: Response, message: StreamMessage = { type: 'closed' }): void {
    stream.end(`data: ${JSON.stringify(message)}\n\n`);
}

/** Answer with a rejection's status and issues, or a 500 for anything else. */
function sendError(res: Response, error: unknown): void {
    if (error instanceof RejectedError) {
        res.status(error.status).json({ error: error.message, issues: error.issues });
        return;
    }
    res.status(500).json({ error: error instanceof Error ? error.message : String(error) });
}

/**
 * The page's web server: `127.0.0.1` on an OS-assigned port, one unguessable token
 * per session in every path, and `Host` and `Origin` checks so neither another site
 * nor a DNS-rebound name can read the page or post events into the agent session.
 */
export async function startPageServer(options: PageServerOptions): Promise<PageServer> {
    const served = new Set<Served>();
    const app = express();
    app.disable('x-powered-by');
    app.set('etag', false);
    let port = 0;
    const originOf = () => `http://127.0.0.1:${port}`;

    app.use((req: Request, res: Response, next: NextFunction) => {
        if (req.headers.host !== `127.0.0.1:${port}`) {
            res.status(403).json({ error: 'wrong Host' });
            return;
        }
        const origin = req.headers.origin;
        if (origin !== undefined && origin !== originOf()) {
            res.status(403).json({ error: 'cross-origin request refused' });
            return;
        }
        res.setHeader('X-Content-Type-Options', 'nosniff');
        // The token is in every path, so no request may carry it elsewhere as a referrer.
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Cache-Control', 'no-store');
        next();
    });

    const router = express.Router({ mergeParams: true });

    router.get('/', (_req, res) => {
        res.setHeader(
            'Content-Security-Policy',
            [
                "default-src 'self'",
                "script-src 'self'",
                "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
                'font-src https://fonts.gstatic.com',
                "img-src 'self' data: blob:",
                "connect-src 'self'",
                "object-src 'none'",
                "base-uri 'none'",
                "frame-ancestors 'none'"
            ].join('; ')
        );
        // `root`, so a dot directory above it (`~/.nvm`, `~/.npm/_npx`) is not taken for a hidden file.
        res.sendFile('index.html', { root: options.uiDir }, (error) => {
            if (error && !res.headersSent)
                res.status(503).type('text').send('The Planroom page is not built. Run pnpm build in the Planroom checkout.');
        });
    });

    router.get('/api/stream', (req, res) => {
        const entry = res.locals.served as Served;
        res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        const send = (message: StreamMessage) => res.write(`data: ${JSON.stringify(message)}\n\n`);
        res.write('retry: 1000\n\n');
        const version = options.version ? { version: options.version } : {};
        send(entry.plan ? { type: 'snapshot', view: entry.plan.view(), ...version } : { type: 'browse', ...version });
        const unsubscribe = entry.plan?.subscribe((patches) => send({ type: 'patch', patches }));
        const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
        heartbeat.unref();
        entry.streams.add(res);
        req.on('close', () => {
            clearInterval(heartbeat);
            unsubscribe?.();
            entry.streams.delete(res);
        });
    });

    // Room for a message's ten attachments, each a text snippet of up to MAX_SNIPPET characters.
    router.post('/api/events', needsPlan, express.json({ limit: '1mb' }), async (req, res) => {
        if (!req.is('application/json')) {
            res.status(415).json({ error: 'send application/json' });
            return;
        }
        try {
            res.json(await planOf(res).handlePage(req.body));
        } catch (error) {
            sendError(res, error);
        }
    });

    router.get('/api/plans', async (_req, res) => {
        try {
            const plansRoot = options.registryFile ? await plansDirOf(options.registryFile, options.repoRoot) : undefined;
            const [plans, elsewhere] = await Promise.all([
                listPlans(options.repoRoot, plansRoot),
                options.registryFile ? listPlansElsewhere(options.registryFile, options.repoRoot) : []
            ]);
            const listing: PlanListing = {
                plans,
                elsewhere,
                ...(plansRoot ? { plansRoot } : {}),
                readOnly: options.readOnly ?? false
            };
            res.json(listing);
        } catch (error) {
            sendError(res, error);
        }
    });

    router.get('/api/sessions', async (_req, res) => {
        try {
            const plansRoot = options.registryFile ? await plansDirOf(options.registryFile, options.repoRoot) : undefined;
            const sessions: OpenSessions = { sessions: await listOpenSessions(options.repoRoot, plansRoot) };
            res.json(sessions);
        } catch (error) {
            sendError(res, error);
        }
    });

    /** The page of each other repo's plan opened here, by repo and change id, so opening one again reuses its page. */
    const elsewherePages = new Map<string, { entry: Served; url: string }>();

    /**
     * Serve a plan from another repo the registry lists, read-only: this session never opens one. Opening it again
     * reads it afresh under the same page.
     */
    const openElsewhere = async (repoRoot: string, changeId: string): Promise<string> => {
        const registry = options.registryFile;
        const others = registry ? await otherRepos(registry, options.repoRoot) : [];
        if (!registry || !others.includes(repoRoot))
            throw new RejectedError([{ path: 'repoRoot', message: `${repoRoot} is not another repo Planroom has run in` }], 404);
        const viewer = await PlanViewer.open(repoRoot, changeId, true, await plansDirOf(registry, repoRoot));
        const key = JSON.stringify([repoRoot, changeId]);
        const page = elsewherePages.get(key);
        if (page) {
            page.entry.plan = viewer;
            return page.url;
        }
        const opened = serveEntry(viewer);
        elsewherePages.set(key, opened);
        return opened.url;
    };

    router.post('/api/plans/open', express.json(), async (req, res) => {
        const changeId: unknown = req.body?.changeId;
        const repoRoot: unknown = req.body?.repoRoot;
        if (typeof changeId !== 'string' || (repoRoot !== undefined && typeof repoRoot !== 'string')) {
            res.status(400).json({ error: 'send { changeId, repoRoot? }' });
            return;
        }
        try {
            res.json({
                url: repoRoot === undefined ? await options.openPlan(changeId) : await openElsewhere(repoRoot, changeId)
            });
        } catch (error) {
            sendError(
                res,
                error instanceof ChangeLockedError
                    ? new RejectedError([{ path: 'changeId', message: error.message }], 409)
                    : error
            );
        }
    });

    router.get('/api/revisions/:n', needsPlan, (req, res) => {
        const revision = planOf(res).revision(Number(req.params.n));
        if (!revision) res.status(404).json({ error: `revision ${req.params.n} does not exist` });
        else res.json(revision);
    });

    router.get('/api/review/diff', needsPlan, async (req, res) => {
        const plan = planOf(res);
        if (!plan.reviewDiff) {
            res.status(404).json({ error: 'this page is not a review' });
            return;
        }
        const round = req.query.round === undefined ? undefined : Number(req.query.round);
        const file = req.query.file === undefined ? undefined : String(req.query.file);
        try {
            res.json(await plan.reviewDiff(round, file, req.query.full === '1'));
        } catch (error) {
            sendError(res, error);
        }
    });

    /** Where a name appears in the review round's commit, a whole-word text search of tracked files, or with `definition=1` where it is declared. */
    router.get('/api/review/search', needsPlan, async (req, res) => {
        const plan = planOf(res);
        if (!plan.reviewSearch) {
            res.status(404).json({ error: 'this page is not a review' });
            return;
        }
        const round = req.query.round === undefined ? undefined : Number(req.query.round);
        try {
            res.json(await plan.reviewSearch(round, String(req.query.q ?? ''), req.query.definition === '1'));
        } catch (error) {
            sendError(res, error);
        }
    });

    /** What one folder of the review round's commit holds, `path` from the repo root ('' for the root itself). */
    router.get('/api/review/folder', needsPlan, async (req, res) => {
        const plan = planOf(res);
        if (!plan.reviewFolder) {
            res.status(404).json({ error: 'this page is not a review' });
            return;
        }
        const round = req.query.round === undefined ? undefined : Number(req.query.round);
        try {
            res.json(await plan.reviewFolder(round, String(req.query.path ?? '')));
        } catch (error) {
            sendError(res, error);
        }
    });

    /**
     * An `html` block's document, served on its own with its own policy rather than as a `srcdoc`, which would inherit
     * the page's `script-src 'self'` and so never run its script. The `sandbox` keeps it off the page's origin.
     */
    router.get('/api/frame/:blockId', needsPlan, (req, res) => {
        const block = planOf(res).view().blocks[req.params.blockId ?? ''];
        const config = block?.type === 'html' ? htmlConfig.safeParse(block.config).data : undefined;
        if (!config) {
            res.status(404).json({ error: 'no such html block' });
            return;
        }
        res.setHeader('Content-Security-Policy', `${FRAME_CSP}; sandbox allow-scripts`);
        res.type('html').send(frameDocument(config.html));
    });

    router.get('/api/code', async (req, res) => {
        const { plan } = res.locals.served as Served;
        // A plan from another repo quotes that repo's files, and a review the commit under review.
        const root = plan instanceof PlanViewer ? plan.repoRoot : (plan?.codeRoot ?? options.repoRoot);
        try {
            res.json(await readExcerpt(root, String(req.query.file ?? ''), String(req.query.lines ?? '')));
        } catch (error) {
            sendError(
                res,
                isErrno(error, 'ENOENT') ? new RejectedError([{ path: 'file', message: 'file not found' }], 404) : error
            );
        }
    });

    router.post('/api/assets', needsPlan, express.raw({ type: Object.keys(PASTE_TYPES), limit: '10mb' }), async (req, res) => {
        const plan = planOf(res);
        if (plan instanceof PlanViewer) {
            res.status(409).json({ error: 'this plan is open read-only' });
            return;
        }
        const extension = PASTE_TYPES[(req.headers['content-type'] ?? '').split(';')[0]!.trim()];
        if (!extension || !Buffer.isBuffer(req.body) || req.body.length === 0) {
            res.status(415).json({ error: `paste a ${Object.values(PASTE_TYPES).join(', ')} image` });
            return;
        }
        const { assetsDir } = plan.store;
        const name = `paste-${randomBytes(8).toString('hex')}.${extension}`;
        try {
            await fs.mkdir(assetsDir, { recursive: true });
            await fs.writeFile(join(assetsDir, name), req.body, { flag: 'wx' });
            res.json({ asset: name });
        } catch (error) {
            sendError(res, error);
        }
    });

    // The write-up as the page drew it on submit; a read-only plan has no session to keep it.
    router.post('/api/writeup', needsPlan, express.text({ type: 'text/html', limit: '50mb' }), async (req, res) => {
        const plan = planOf(res);
        if (!plan.saveWriteUp || plan instanceof PlanViewer) {
            res.status(409).json({ error: 'this plan is open read-only' });
            return;
        }
        if (typeof req.body !== 'string' || req.body.length === 0) {
            res.status(415).json({ error: 'send the write-up as text/html' });
            return;
        }
        try {
            await plan.saveWriteUp(req.body);
            res.json({ saved: true });
        } catch (error) {
            sendError(res, error);
        }
    });

    /** The pitch's card drawing, or a 404 on a page that shows no card. */
    const drawnCard = async (res: Response) => {
        const plan = planOf(res);
        if (!plan.drawCard) throw new RejectedError([{ path: '', message: 'this page shows no pitch card' }], 404);
        return plan.drawCard();
    };

    // The card's PNG, exactly as Copy and Download file it.
    router.get('/api/card.png', needsPlan, async (_req, res) => {
        try {
            const { version, drawn } = await drawnCard(res);
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-Card-Version', String(version));
            res.type('image/png').send(Buffer.from(drawn.png));
        } catch (error) {
            sendError(res, error);
        }
    });

    // The card's size and marked parts, so the page can name the part under a pin as it drops it.
    router.get('/api/card', needsPlan, async (_req, res) => {
        try {
            const { version, drawn } = await drawnCard(res);
            res.setHeader('Cache-Control', 'no-store');
            res.json({ version, width: drawn.width, height: drawn.height, parts: drawn.parts });
        } catch (error) {
            sendError(res, error);
        }
    });

    router.get('/api/assets/:name', needsPlan, async (req, res) => {
        const name = req.params.name ?? '';
        if (!ASSET_NAME.test(name)) {
            res.status(400).json({ error: 'not an asset name' });
            return;
        }
        // An SVG opened directly must not run script in the page's origin.
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
        if (req.query.still !== undefined && /\.svg$/i.test(name)) {
            try {
                const svg = await fs.readFile(join(planOf(res).store.assetsDir, name), 'utf8');
                res.type('image/svg+xml').send(stillSvg(svg));
            } catch {
                res.status(404).json({ error: `asset ${name} not found` });
            }
            return;
        }
        // `root`, as assets live under `.planroom/`, which a rootless `sendFile` refuses as a dotfile.
        res.sendFile(name, { root: planOf(res).store.assetsDir }, (error) => {
            if (error && !res.headersSent) res.status(404).json({ error: `asset ${name} not found` });
        });
    });

    router.use(
        express.static(options.uiDir, {
            index: false,
            fallthrough: true,
            setHeaders: (res) => res.setHeader('Cache-Control', 'no-store')
        })
    );

    app.use(
        '/:token',
        (req: Request<{ token: string }>, res: Response, next: NextFunction) => {
            const token = req.params.token ?? '';
            const entry = [...served].find((candidate) => sameToken(token, candidate.token));
            if (!entry) {
                res.status(404).json({ error: 'no such session' });
                return;
            }
            if (req.method === 'GET' && req.originalUrl === `/${token}`) {
                res.redirect(`/${token}/`);
                return;
            }
            res.locals.served = entry;
            next();
        },
        router
    );

    app.use((_req, res) => {
        res.status(404).json({ error: 'not found' });
    });

    const http: HttpServer = await new Promise((resolve, reject) => {
        const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
        listening.once('error', reject);
    });
    port = (http.address() as AddressInfo).port;

    /** Serve a page under a fresh token and return its entry and URL. */
    const serveEntry = (plan?: ServedPlan): { entry: Served; url: string } => {
        const token = randomBytes(32).toString('base64url');
        const entry: Served = { token: Buffer.from(token), ...(plan ? { plan } : {}), streams: new Set() };
        served.add(entry);
        return { entry, url: `${originOf()}/${token}/` };
    };
    /** Serve a page under a fresh token and return its URL. */
    const serve = (plan?: ServedPlan): string => serveEntry(plan).url;
    const browseUrl = serve();

    return {
        port,
        origin: originOf(),
        browseUrl,
        add: serve,
        remove(plan) {
            for (const entry of [...served]) {
                if (entry.plan !== plan) continue;
                served.delete(entry);
                for (const stream of entry.streams) endStream(stream);
            }
        },
        swap(previous, next) {
            let shown = false;
            for (const entry of served) {
                if (entry.plan !== previous) continue;
                entry.plan = next;
                shown ||= entry.streams.size > 0;
                for (const stream of entry.streams) endStream(stream, { type: 'reload' });
            }
            return shown;
        },
        async close() {
            for (const entry of served) for (const stream of entry.streams) endStream(stream);
            served.clear();
            await new Promise<void>((resolve) => http.close(() => resolve()));
        }
    };
}
