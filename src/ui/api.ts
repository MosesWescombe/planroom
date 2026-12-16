import type { PageRequest } from '../shared/events';
import type { Issue } from '../shared/issues';
import type { CardPart } from '../shared/pitch';
import type { FolderListing, Handoff, SearchResult } from '../shared/review';
import type { Revision } from '../shared/revisions';
import type { OpenSession, OpenSessions, PlanListing, StreamMessage } from '../shared/view';

export type { Handoff, SearchResult };

/**
 * The page's calls to its own server. Every path is relative, so it stays under the
 * session token in the page's URL (`/<token>/api/...`).
 */

/** A request the server refused, with its reasons. */
export class RequestError extends Error {
    /** `status` is the HTTP status; `issues` are the server's reasons, empty when it gave none. */
    constructor(
        message: string,
        readonly status: number,
        readonly issues: Issue[]
    ) {
        super(message);
    }
}

/** Read a response's JSON body, throwing a `RequestError` with the server's reasons when it is not OK. */
async function json<T>(response: Response): Promise<T> {
    const body = (await response.json().catch(() => ({}))) as { error?: string; issues?: Issue[] };
    if (!response.ok)
        throw new RequestError(body.error ?? `The server answered ${response.status}`, response.status, body.issues ?? []);
    return body as T;
}

/** The input the page sends: the parsed request, before server-side defaults. */
export type PageInput = PageRequest extends infer R
    ? R extends { type: 'phase.submit' }
        ? Omit<R, 'anyway'> & { anyway?: boolean }
        : R
    : never;

/** Post a page event. Resolves with the event's `seq` once it is persisted, and for Hand to agent, what it wrote. */
export async function postEvent(request: PageInput): Promise<{ seq?: number; handoff?: Handoff }> {
    const response = await fetch('api/events', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(request)
    });
    return json(response);
}

/** Keep the write-up as the page draws it, for the plan's copy in ~/Planroom on accept. */
export async function saveWriteUp(html: string): Promise<void> {
    await json(await fetch('api/writeup', { method: 'POST', headers: { 'content-type': 'text/html' }, body: html }));
}

/** A pitch card as drawn: its version, its size in CSS pixels and the parts a pin can name. */
export interface CardDrawing {
    version: number;
    width: number;
    height: number;
    parts: CardPart[];
}

/** The pitch card's drawing, to name the part under a pin as it drops. */
export async function fetchCard(): Promise<CardDrawing> {
    return json(await fetch('api/card'));
}

/** The pitch card's PNG at `version`, as Copy and Download file it. */
export function cardPngUrl(version: number): string {
    return `api/card.png?v=${version}`;
}

/** Fetch revision `n` in full, for the history and diff views. */
export async function fetchRevision(n: number): Promise<Revision> {
    return json(await fetch(`api/revisions/${n}`));
}

export interface CodeExcerpt {
    file: string;
    start: number;
    end: number;
    lines: string[];
}

/** Fetch lines of a git-tracked file for a `code` excerpt. `lines` is a line number or a range such as "12-15". */
export async function fetchExcerpt(file: string, lines: string): Promise<CodeExcerpt> {
    return json(await fetch(`api/code?${new URLSearchParams({ file, lines }).toString()}`));
}

/** One review round's diff of `file`, cached per round and file: a round's commits never change. */
const diffs = new Map<string, Promise<string>>();

/**
 * Fetch a review round's unified diff of one file; `full` gives every line of the file as context. A failed fetch is
 * forgotten, so the next asks again.
 */
export function fetchDiff(round: number, file: string, full = false): Promise<string> {
    const key = JSON.stringify([round, file, full]);
    let patch = diffs.get(key);
    if (!patch) {
        const query = new URLSearchParams({ round: String(round), file, ...(full ? { full: '1' } : {}) });
        patch = fetch(`api/review/diff?${query.toString()}`)
            .then((response) => json<{ patch: string }>(response))
            .then((body) => body.patch);
        patch.catch(() => diffs.delete(key));
        diffs.set(key, patch);
    }
    return patch;
}

/** One review round's folder listings, cached per round and folder like its diffs. */
const folders = new Map<string, Promise<FolderListing>>();

/** Fetch what one folder of a review round's commit holds; `path` is '' for the repo root. A failed fetch is forgotten. */
export function fetchFolder(round: number, path: string): Promise<FolderListing> {
    const key = JSON.stringify([round, path]);
    let listing = folders.get(key);
    if (!listing) {
        listing = fetch(`api/review/folder?${new URLSearchParams({ round: String(round), path }).toString()}`).then((response) =>
            json<FolderListing>(response)
        );
        listing.catch(() => folders.delete(key));
        folders.set(key, listing);
    }
    return listing;
}

/** Search a review round's commit for a name: every whole-word match, or with `definition` the lines that declare it. */
export async function fetchSearch(round: number, query: string, definition = false): Promise<SearchResult> {
    const params = new URLSearchParams({ round: String(round), q: query, ...(definition ? { definition: '1' } : {}) });
    return json(await fetch(`api/review/search?${params.toString()}`));
}

/** Save a pasted image in the change's assets. Resolves with its asset name. */
export async function uploadAsset(image: Blob): Promise<string> {
    const response = await fetch('api/assets', { method: 'POST', headers: { 'content-type': image.type }, body: image });
    return (await json<{ asset: string }>(response)).asset;
}

/** Every plan in this repo and in the other repos Planroom has run in, most recently changed first, and how they open. */
export async function fetchPlans(): Promise<PlanListing> {
    return json(await fetch('api/plans'));
}

/** Every page of this repo that another Claude session has open now, most recently opened first. */
export async function fetchOpenSessions(): Promise<OpenSession[]> {
    return (await json<OpenSessions>(await fetch('api/sessions'))).sessions;
}

/**
 * Switch Planroom to another plan, or with `repoRoot` show another repo's plan read-only. Resolves with that plan's
 * page URL, for the page to load.
 */
export async function openPlan(changeId: string, repoRoot?: string): Promise<string> {
    const response = await fetch('api/plans/open', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ changeId, repoRoot })
    });
    return (await json<{ url: string }>(response)).url;
}

/** The URL an `asset:<name>` image is served at; `still` asks for an SVG with its animation taken out. */
export function assetUrl(src: string, still = false): string {
    const name = encodeURIComponent(src.replace(/^asset:/, ''));
    return still && /\.svg$/i.test(name) ? `api/assets/${name}?still=1` : `api/assets/${name}`;
}

/** The longest wait between attempts to reopen a stream the browser gave up on. */
const MAX_RETRY_MS = 10_000;

/**
 * Follow the server's event stream: a snapshot on every (re)connect, then patches. EventSource reconnects by itself
 * after a dropped connection; when the browser gives up instead (the server refused the stream or could not be
 * reached at all), the stream is opened again after a growing wait, until the server says the session is closed.
 * This reports each state change. When the page's URL starts serving another session, the page reloads onto it.
 */
export function openStream(handlers: {
    onMessage: (message: Exclude<StreamMessage, { type: 'closed' | 'reload' }>) => void;
    onState: (state: 'live' | 'reconnecting' | 'closed') => void;
}): () => void {
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let wait = 1000;
    let stopped = false;
    const connect = () => {
        source = new EventSource('api/stream');
        source.onopen = () => {
            wait = 1000;
            handlers.onState('live');
        };
        source.onerror = () => {
            handlers.onState('reconnecting');
            if (source.readyState !== EventSource.CLOSED || stopped) return;
            retry = setTimeout(connect, wait);
            wait = Math.min(wait * 2, MAX_RETRY_MS);
        };
        source.onmessage = (event: MessageEvent<string>) => {
            let message: StreamMessage;
            try {
                message = JSON.parse(event.data) as StreamMessage;
            } catch {
                // A malformed frame is skipped; the next snapshot corrects any gap.
                return;
            }
            if (message.type === 'reload') {
                source.close();
                window.location.reload();
                return;
            }
            if (message.type !== 'closed') {
                handlers.onMessage(message);
                return;
            }
            stopped = true;
            source.close();
            handlers.onState('closed');
        };
    };
    connect();
    return () => {
        stopped = true;
        clearTimeout(retry);
        source.close();
    };
}
