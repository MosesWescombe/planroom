import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LineIndex, PageRecord, TickRecord } from '../../shared/readthrough';
import type { ThreadRecord } from '../../shared/records';
import { DEFAULT_PREFERENCES as DEFAULTS, type ItemRecord, type ReviewPreferences, type RoundRecord } from '../../shared/review';
import { commentThread, NOW } from '../../test/fixtures';
import { defined, makeView, posted, storeWith, typeInto } from '../../test/harness';
import { App } from '../App';
import { CodeViewer, type LineSelection } from '../code/CodeViewer';
import { rangeFromOffsets } from '../comments/selection';
import { writeSetting } from '../local';
import { editorLink, UNDO_MS } from './Readthrough';
import { forgetPlaces } from './readScroll';

const SEND_PATCH = `diff --git a/src/send.ts b/src/send.ts
--- a/src/send.ts
+++ b/src/send.ts
@@ -1,12 +1,11 @@
 import { deliver } from './deliver';

-export function send(job) {
+export function send(job, policy: RetryPolicy) {
     for (let attempt = 1; ; attempt += 1) {
         try {
             return deliver(job);
         } catch (error) {
-            if (attempt >= 3) throw error;
+            if (attempt >= policy.maxAttempts) throw error;
         }
-        log.warn('retrying');
     }
 }
`;

const job = (name: string, call: string) => `diff --git a/src/jobs/${name}.ts b/src/jobs/${name}.ts
--- a/src/jobs/${name}.ts
+++ b/src/jobs/${name}.ts
@@ -1,5 +1,5 @@
 import { send } from '../send';

 export function ${name}(job) {
-    return send(job, { retries: 3 });
+    return send(job, ${call});
 }
`;

/** `src/deliver.ts` from line 3, as the dialog fetches a declaration: its block, then the next statement. */
const DELIVER = ['export function deliver(job: Job) {', '    return send(job);', '}', 'export const retries = 3;'];

/** What each folder of the reviewed commit holds, as the server lists it. */
const FOLDERS: Record<string, { name: string; folder: boolean }[]> = {
    '': [
        { name: 'src', folder: true },
        { name: 'pnpm-lock.yaml', folder: false },
        { name: 'README.md', folder: false }
    ],
    src: [
        { name: 'jobs', folder: true },
        { name: 'util', folder: true },
        { name: 'a.ts', folder: false },
        { name: 'policy.ts', folder: false },
        { name: 'send.ts', folder: false }
    ],
    'src/jobs': ['email.ts', 'push.ts', 'sms.ts'].map((name) => ({ name, folder: false }))
};

const PATCHES: Record<string, string> = {
    'src/send.ts': SEND_PATCH,
    'src/jobs/email.ts': job('email', 'policy'),
    'src/jobs/push.ts': job('push', 'policy, 10'),
    'src/jobs/sms.ts': job('sms', 'policy'),
    'src/a.ts': `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,6 +1,2 @@
 export const a = 1;

-export function helper(x) {
-    const y = x * 2;
-    return y + 1;
-}
`,
    'src/b.ts': `diff --git a/src/b.ts b/src/b.ts
--- /dev/null
+++ b/src/b.ts
@@ -0,0 +1,4 @@
+export function helper(x) {
+    const y = x * 3;
+    return y + 1;
+}
`,
    'docs/retries.md': `diff --git a/docs/retries.md b/docs/retries.md
--- a/docs/retries.md
+++ b/docs/retries.md
@@ -1,3 +1,3 @@
 # Retries

-Jobs retry **three** times.
+Jobs retry up to **the policy** limit.
`,
    'src/send.test.ts': `diff --git a/src/send.test.ts b/src/send.test.ts
--- /dev/null
+++ b/src/send.test.ts
@@ -0,0 +1,6 @@
+it('retries up to the policy', () => {
+    expect(send).toBeDefined();
+});
+it('gives up', () => {
+    expect(true).toBe(true);
+});
`
};

const hunk = (oldStart: number, oldCount: number, newStart: number, newCount: number) => ({
    oldStart,
    oldCount,
    newStart,
    newCount
});

const INDEX: LineIndex = {
    files: [
        { path: 'pnpm-lock.yaml', hunks: [hunk(1, 1, 1, 1)], shown: [hunk(1, 1, 1, 1)], housekeeping: 'lock' },
        { path: 'src/a.ts', hunks: [hunk(3, 4, 2, 0)], shown: [hunk(1, 6, 1, 2)] },
        { path: 'src/b.ts', hunks: [hunk(0, 0, 1, 4)], shown: [hunk(0, 0, 1, 4)] },
        ...['email', 'push', 'sms'].map((name) => ({
            path: `src/jobs/${name}.ts`,
            hunks: [hunk(4, 1, 4, 1)],
            shown: [hunk(1, 5, 1, 5)]
        })),
        { path: 'src/send.test.ts', hunks: [hunk(0, 0, 1, 6)], shown: [hunk(0, 0, 1, 6)], test: true },
        { path: 'src/send.ts', hunks: [hunk(3, 1, 3, 1), hunk(8, 1, 8, 1), hunk(10, 1, 9, 0)], shown: [hunk(1, 12, 1, 11)] }
    ],
    repeats: [
        {
            key: 'R1',
            change: '`{ retries: 3 }` to `policy`',
            places: [
                { file: 'src/jobs/email.ts', new: [4, 4], old: [4, 4] },
                { file: 'src/jobs/push.ts', new: [4, 4], old: [4, 4], differs: 'also changes `policy` to `policy, 10`' },
                { file: 'src/jobs/sms.ts', new: [4, 4], old: [4, 4] }
            ]
        }
    ],
    moves: [{ from: { file: 'src/a.ts', lines: [3, 6] }, to: { file: 'src/b.ts', lines: [1, 4] } }]
};

function page(fields: Partial<PageRecord> & Pick<PageRecord, 'id' | 'pieces'>): PageRecord {
    return { kind: 'concept', title: `Page ${fields.id}`, order: 1, round: 1, added: [], version: 1, updatedAt: NOW, ...fields };
}

const RETRY = page({
    id: 'retry-limit',
    title: 'The retry limit is a setting',
    pieces: [
        { id: 'send', file: 'src/send.ts', lines: '1-11', view: 'now' },
        { id: 'callers', file: 'src/jobs/email.ts', lines: '4', repeat: 'R1', view: 'diff' }
    ],
    content: {
        summary: 'Retries stop at **the policy** limit now.',
        pieces: [
            {
                id: 'send',
                note: 'The send loop reads the limit.',
                blocks: [{ type: 'callout', config: { tone: 'note', body: 'It stops at the last attempt.' } }],
                related: [{ file: 'src/policy.ts', lines: '1-2', note: 'The policy' }]
            },
            { id: 'callers', note: 'Every job passes the policy.' }
        ]
    }
});
const MOVED = page({
    id: 'helper-moved',
    title: 'The helper moved',
    order: 2,
    pieces: [{ id: 'helper', file: 'src/b.ts', lines: '1-4', from: { file: 'src/a.ts', oldLines: '3-6' } }]
});
const TESTS = page({
    id: 'send-tests',
    kind: 'tests',
    title: 'Tests of the send loop',
    pieces: [
        { id: 'test-retries', file: 'src/send.test.ts', lines: '1-3', title: 'retries up to the policy' },
        { id: 'test-gives-up', file: 'src/send.test.ts', lines: '4-6', title: 'gives up' }
    ],
    content: {
        summary: 'Two cases.',
        pieces: [],
        tests: [
            {
                piece: 'test-retries',
                title: 'retries up to the policy',
                pseudo: 'send fails twice, then works: one call returns'
            },
            { piece: 'test-gives-up', title: 'gives up', pseudo: 'send always fails: it throws after the limit' }
        ]
    }
});

const tick: TickRecord = { how: 'manual', at: NOW };

/** The preferences these tests read with: every file of a page down it, unless a test steps through them. */
const DEFAULT_PREFERENCES: ReviewPreferences = {
    ...DEFAULTS,
    readthrough: { ...DEFAULTS.readthrough, files: 'all' }
};
/** The preferences as the reviewer starts with them: a page's files one at a time. */
const STEPPED: ReviewPreferences = DEFAULTS;

/** A branch review read through alone, with its pages laid out and the given round, pages, ticks and preferences. */
function readView(
    options: {
        round?: Partial<RoundRecord>;
        pages?: PageRecord[];
        ticks?: Record<string, TickRecord>;
        items?: ItemRecord[];
        threads?: ThreadRecord[];
        preferences?: ReviewPreferences;
        worktreeDir?: string;
    } = {}
) {
    const pages = options.pages ?? [RETRY, { ...MOVED, content: { summary: 'Moved.', pieces: [] } }, TESTS];
    return makeView(
        {
            threads: options.threads ?? [],
            patch: {
                kind: 'review',
                changeId: 'branch-feature',
                review: {
                    target: { kind: 'branch', branch: 'feature/retry', base: 'main' },
                    title: 'The retry limit is a setting',
                    description: '',
                    worktree: '.planroom/reviews/branch-feature/worktree',
                    rounds: [
                        {
                            n: 1,
                            base: 'aaaa',
                            head: 'bbbb',
                            files: INDEX.files.map((file) => ({
                                path: file.path,
                                status: 'modified',
                                additions: 1,
                                deletions: 1
                            })),
                            startedAt: NOW,
                            summary: {},
                            posts: {},
                            earlier: {},
                            technique: 'readthrough',
                            reviewers: {
                                strength: 'none',
                                model: 'sonnet',
                                effort: 'high',
                                plans: { ...DEFAULTS.reviewers.plans, strength: 'none' },
                                at: NOW
                            },
                            index: INDEX,
                            readthrough: { openedAt: NOW },
                            ...options.round
                        }
                    ]
                },
                pages: Object.fromEntries(pages.map((record) => [`1:${record.id}`, record])),
                ticks: options.ticks ?? {},
                items: Object.fromEntries((options.items ?? []).map((item) => [item.id, item]))
            }
        },
        {
            preferences: options.preferences ?? DEFAULT_PREFERENCES,
            postable: { ready: true },
            ...(options.worktreeDir ? { worktreeDir: options.worktreeDir } : {})
        }
    );
}

/** Answer the page's calls: events are recorded in `posted`, diffs, searches and code come from the fixtures. */
function stubServer(search?: (q: string, definition: boolean) => unknown) {
    let seq = 0;
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
            const query = new URLSearchParams(url.split('?')[1] ?? '');
            if (url === 'api/events') {
                const body: Record<string, unknown> = JSON.parse(String(init?.body));
                posted.push(body);
                seq += 1;
                if (body.type === 'comments.handoff')
                    return Response.json({
                        handoff: { file: '/repo/.planroom/reviews/branch-feature/handoff-round-1.md', prompt: 'Read it' }
                    });
                return Response.json({ seq });
            }
            if (url.startsWith('api/review/diff'))
                return Response.json({ round: 1, patch: PATCHES[query.get('file') ?? ''] ?? '' });
            if (url.startsWith('api/review/folder'))
                return Response.json({ round: 1, path: query.get('path'), entries: FOLDERS[query.get('path') ?? ''] ?? [] });
            if (url.startsWith('api/review/search'))
                return Response.json(search?.(query.get('q') ?? '', query.get('definition') === '1'));
            if (url.startsWith('api/code'))
                return Response.json(
                    query.get('file') === 'src/deliver.ts'
                        ? { file: 'src/deliver.ts', start: 3, end: 6, lines: DELIVER }
                        : { file: query.get('file'), start: 1, end: 2, lines: ['export const policy = 1;', ''] }
                );
            return Response.json({ error: 'not found' }, { status: 404 });
        })
    );
}

/** An IntersectionObserver stand-in whose elements the test puts on screen. */
class FakeObserver {
    static all: FakeObserver[] = [];
    element: Element | undefined;
    constructor(readonly callback: (entries: unknown[]) => void) {
        FakeObserver.all.push(this);
    }
    observe(element: Element) {
        this.element = element;
    }
    disconnect() {
        this.element = undefined;
    }
    unobserve() {}
    /** Put `element` fully on screen. */
    static show(element: Element) {
        for (const observer of FakeObserver.all)
            if (observer.element === element)
                observer.callback([
                    {
                        isIntersecting: true,
                        intersectionRect: { height: 200 },
                        boundingClientRect: { height: 200 },
                        rootBounds: { height: 800 }
                    }
                ]);
    }
    /** Take `element` off screen. */
    static hide(element: Element) {
        for (const observer of FakeObserver.all)
            if (observer.element === element)
                observer.callback([
                    {
                        isIntersecting: false,
                        intersectionRect: { height: 0 },
                        boundingClientRect: { height: 200 },
                        rootBounds: { height: 800 }
                    }
                ]);
    }
}

beforeEach(() => {
    window.localStorage.clear();
    forgetPlaces();
    stubServer();
    FakeObserver.all = [];
    vi.stubGlobal('IntersectionObserver', FakeObserver);
});

afterEach(() => vi.useRealTimers());

/** The rail's buttons by their text, leaving out its List by switch. */
const railButtons = (rail: { getAllByRole: (role: 'button') => HTMLElement[] }) =>
    rail
        .getAllByRole('button')
        .filter((button) => !button.closest('.rail-switch'))
        .map((button) => button.textContent);

/** The piece card for `where`. */
const piece = (where: string) => screen.getByRole('article', { name: where });

/** The block of a page's pieces of `path`. */
const file = (path: string) => screen.getByRole('region', { name: path });

/** The code line in `container` holding `text`, once its file's diff has loaded; highlighting splits a line into spans. */
async function line(container: HTMLElement, text: string): Promise<HTMLElement> {
    let found: HTMLElement | undefined;
    await waitFor(() => {
        found = [...container.querySelectorAll<HTMLElement>('.code-line')].find((row) => row.textContent?.includes(text));
        expect(found).toBeDefined();
    });
    return found!;
}

/** Select code as a drag would, from the start of `from` in `first` to the end of `to` in `last`, then let go. */
function selectCode(first: HTMLElement, from: string, last = first, to = from): void {
    const point = (row: HTMLElement, at: (code: string) => number) => {
        const code = defined(row.querySelector('.line-code'));
        const offset = at(code.textContent ?? '');
        return defined(rangeFromOffsets(code, offset, offset));
    };
    const start = point(first, (code) => code.indexOf(from));
    const end = point(last, (code) => code.indexOf(to) + to.length);
    defined(window.getSelection()).setBaseAndExtent(start.startContainer, start.startOffset, end.startContainer, end.startOffset);
    fireEvent.mouseUp(window);
}

describe('the read-through tab', () => {
    it('reads a laid-out change end to end: concept pages, test pages, then Housekeeping, which reads once opened', async () => {
        render(<App store={storeWith(readView())} />);
        const tabs = within(screen.getByRole('navigation', { name: 'Review' }));
        expect(tabs.getAllByRole('button').map((tab) => tab.textContent)).toEqual([
            expect.stringContaining('Read-through'),
            expect.stringContaining('Review'),
            expect.stringContaining('Comments')
        ]);
        expect(tabs.getByRole('button', { name: /Review/ })).toBeEnabled();
        expect(tabs.getByRole('button', { name: /Comments/ })).toBeEnabled();
        const rail = within(screen.getByRole('navigation', { name: 'Read-through' }));
        expect(railButtons(rail)).toEqual([
            '1The retry limit is a setting0/2',
            '2The helper moved0/1',
            'Mark all read',
            '3Tests of the send loop0/2',
            '4Housekeeping'
        ]);
        expect(screen.getByRole('heading', { level: 1, name: 'The retry limit is a setting' })).toBeInTheDocument();
        expect(screen.getByText('the policy')).toBeInTheDocument();
        expect(await screen.findByText('The send loop reads the limit.')).toBeInTheDocument();
        expect(screen.getByText('0 of 27 changed lines read')).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
        expect(screen.getByRole('heading', { level: 1, name: 'The helper moved' })).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
        expect(screen.getByRole('heading', { level: 1, name: 'Tests of the send loop' })).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
        expect(screen.getByRole('heading', { level: 1, name: 'What needs no line-by-line read' })).toBeInTheDocument();
        expect(screen.getByText('pnpm-lock.yaml')).toBeInTheDocument();
        expect(posted).toEqual([{ type: 'read.tick', piece: 'housekeeping', read: true, how: 'auto' }]);
    });

    it('offers each page a code walk: asks the agent for one, shows it coming, then shows it to step through and ask about', async () => {
        const moved = { ...MOVED, content: { summary: 'Moved.', pieces: [] } };
        const walk = {
            title: 'A send, to its retry',
            steps: [
                { title: 'Deliver the job', fn: 'send()', depth: 0, pseudo: 'deliver(job)' },
                { title: 'Give up at the limit', fn: 'send()', depth: 0, note: 'Throws at `policy.maxAttempts`.' }
            ]
        };
        const store = storeWith(readView());
        render(<App store={store} />);
        await userEvent.click(screen.getByRole('button', { name: 'Walk me through the code' }));
        expect(posted).toContainEqual({ type: 'read.walk', page: 'retry-limit' });

        act(() => store.snapshot(readView({ pages: [{ ...RETRY, walkAsked: NOW }, moved, TESTS] })));
        expect(screen.getByRole('progressbar', { name: 'Writing the code walk' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Walk me through the code' })).toBeNull();

        act(() => store.snapshot(readView({ pages: [{ ...RETRY, walk }, moved, TESTS] })));
        const shown = within(screen.getByRole('group', { name: 'Code walk: A send, to its retry' }));
        await userEvent.click(shown.getByRole('button', { name: 'Next step' }));
        expect(shown.getByRole('heading', { name: 'Give up at the limit' })).toBeInTheDocument();
        // A question on a step is a question on the page, quoting the step.
        await userEvent.click(shown.getByRole('button', { name: 'Ask about this step' }));
        const composer = screen.getByRole('dialog', { name: 'Comment' });
        typeInto(within(composer).getByLabelText('Comment'), 'Is the limit inclusive?');
        await userEvent.click(within(composer).getByRole('button', { name: 'Send to agent' }));
        await waitFor(() =>
            expect(posted).toContainEqual(
                expect.objectContaining({
                    type: 'comment.create',
                    anchor: expect.objectContaining({
                        target: 'page:retry-limit',
                        quote: expect.objectContaining({ exact: 'Give up at the limit' })
                    })
                })
            )
        );
    });

    it('stays in place when the agent restructures away the page on show, a new page there coming', async () => {
        const store = storeWith(readView());
        render(<App store={store} />);
        await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
        expect(screen.getByRole('heading', { level: 1, name: 'The helper moved' })).toBeInTheDocument();
        const split = page({ id: 'split', title: 'Split off', order: 2, pieces: MOVED.pieces });
        act(() => store.snapshot(readView({ pages: [RETRY, split, TESTS] })));
        expect(screen.getByRole('heading', { level: 1, name: 'Split off' })).toBeInTheDocument();
        expect(screen.getByText(/This page is coming/)).toBeInTheDocument();
    });

    it('keeps the place on show in the address: a link opens it, and Back returns to the place before', async () => {
        const activation = { isActive: false };
        Object.defineProperty(navigator, 'userActivation', { value: activation, configurable: true });
        try {
            // A link to the walkthrough of a round read through alone: the page puts it right, leaving no step to go Back to.
            window.history.replaceState(null, '', '/#tab=walkthrough&page=helper-moved');
            const steps = window.history.length;
            render(<App store={storeWith(readView())} />);
            expect(screen.getByRole('heading', { level: 1, name: 'The helper moved' })).toBeInTheDocument();
            expect(window.location.hash).toBe('#tab=readthrough&page=helper-moved');
            expect(window.history.length).toBe(steps);

            activation.isActive = true;
            await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
            expect(window.location.hash).toBe('#tab=readthrough&page=send-tests');
            expect(window.history.length).toBe(steps + 1);
            act(() => window.history.back());
            expect(await screen.findByRole('heading', { level: 1, name: 'The helper moved' })).toBeInTheDocument();
        } finally {
            Reflect.deleteProperty(navigator, 'userActivation');
        }
    });

    it('lists concept pages under their groups, in reading order, then the tests and Housekeeping apart', async () => {
        const pages = [
            { ...RETRY, group: 'Retry policy' },
            { ...MOVED, group: 'Helpers', content: { summary: 'Moved.', pieces: [] } },
            page({ id: 'policy-default', title: 'The default policy', group: 'Retry policy', order: 3, pieces: RETRY.pieces }),
            TESTS
        ];
        const { container } = render(<App store={storeWith(readView({ pages }))} />);
        const rail = within(screen.getByRole('navigation', { name: 'Read-through' }));
        expect([...container.querySelectorAll('.contents .nav-heading')].map((heading) => heading.textContent)).toEqual([
            'Retry policy',
            'Helpers',
            'TESTSMark all read'
        ]);
        expect(railButtons(rail)).toEqual([
            expect.stringContaining('The retry limit is a setting'),
            expect.stringContaining('The default policy'),
            expect.stringContaining('The helper moved'),
            'Mark all read',
            expect.stringContaining('Tests of the send loop'),
            expect.stringContaining('Housekeeping')
        ]);
        expect(
            rail.getAllByRole('list').map((list) =>
                within(list)
                    .getAllByRole('button')
                    .map((button) => button.textContent)
            )
        ).toEqual([
            [
                expect.stringContaining('The retry limit is a setting'),
                expect.stringContaining('The default policy'),
                expect.stringContaining('The helper moved')
            ],
            ['Mark all read', expect.stringContaining('Tests of the send loop')],
            ['5Housekeeping']
        ]);
        expect(screen.getByText('Retry policy', { selector: '.eyebrow' })).toBeInTheDocument();
    });

    it('shows a page that is not written yet as coming, while the ones before it read', async () => {
        render(<App store={storeWith(readView({ pages: [RETRY, MOVED, TESTS] }))} />);
        await userEvent.click(
            within(screen.getByRole('navigation', { name: 'Read-through' })).getByRole('button', { name: /The helper moved/ })
        );
        expect(screen.getByText(/This page is coming/)).toBeInTheDocument();
        expect(
            within(screen.getByRole('navigation', { name: 'Read-through' })).getByRole('img', { name: 'coming' })
        ).toBeInTheDocument();
    });

    it('lists, by file, a folder tree with the numbers of the pages each changed file is on', async () => {
        render(<App store={storeWith(readView())} />);
        await userEvent.click(screen.getByRole('button', { name: 'By file' }));
        const rail = within(screen.getByRole('navigation', { name: 'Read-through' }));
        const send = within(rail.getByTitle('src/send.ts').closest('li')!);
        expect(send.getAllByRole('button').map((button) => button.textContent)).toEqual(['1']);
        expect(send.getByRole('button', { name: 'Page 1: The retry limit is a setting' })).toHaveAttribute(
            'aria-current',
            'step'
        );
        const lock = within(rail.getByTitle('pnpm-lock.yaml').closest('li')!);
        expect(lock.getByRole('button', { name: 'Page 4: Housekeeping' })).toBeInTheDocument();
        const jobs = rail.getByText('jobs').closest('details')!;
        expect(jobs).toHaveAttribute('open');
        const push = within(within(jobs).getByTitle('src/jobs/push.ts').closest('li')!);
        await userEvent.click(push.getByRole('button', { name: 'Page 1: The retry limit is a setting' }));
        await userEvent.click(within(rail.getByTitle('src/b.ts').closest('li')!).getByRole('button', { name: /^Page 2/ }));
        expect(screen.getByRole('heading', { level: 1, name: 'The helper moved' })).toBeInTheDocument();
    });

    it('marks what is read: each piece, the page, its heading in the rail, and its number by file', async () => {
        const all = { '1:send': tick, '1:callers': tick, '1:callers#1': tick, '1:helper': tick };
        const { rerender } = render(<App store={storeWith(readView({ ticks: { '1:send': tick, '1:callers': tick } }))} />);
        const rail = () => within(screen.getByRole('navigation', { name: 'Read-through' }));
        // The callers piece is ticked, but its differing place is not opened yet.
        expect(piece('src/send.ts:1-11')).toHaveClass('is-read');
        expect(within(piece('src/send.ts:1-11')).getByRole('img', { name: 'read' })).toBeInTheDocument();
        expect(piece('src/jobs/email.ts:4')).not.toHaveClass('is-read');
        expect(screen.queryByText('Page read')).not.toBeInTheDocument();
        expect(rail().getByRole('button', { name: /The retry limit/ })).toHaveTextContent('1/2');

        rerender(<App store={storeWith(readView({ ticks: all }))} />);
        expect(piece('src/jobs/email.ts:4')).toHaveClass('is-read');
        expect(screen.getByText('Page read')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Mark the page read' })).not.toBeInTheDocument();
        const count = within(rail().getByRole('button', { name: /The retry limit/ })).getByLabelText('2 of 2 read');
        expect(count).toHaveClass('is-read');
        // A tick as well as the colour, and none on a page not read yet.
        expect(count.querySelector('svg')).toBeInTheDocument();
        expect(
            within(rail().getByRole('button', { name: /Tests of the send loop/ }))
                .getByLabelText('0 of 2 read')
                .querySelector('svg')
        ).toBeNull();
        expect(rail().getByText('CONCEPTS')).toHaveClass('is-read');
        expect(rail().getByText('TESTS')).not.toHaveClass('is-read');

        await userEvent.click(screen.getByRole('button', { name: 'By file' }));
        // The moved helper's page is on both the file it left and the one it moved to.
        for (const pill of rail().getAllByRole('button', { name: 'Page 2: The helper moved, read' }))
            expect(pill).toHaveClass('is-read');
        expect(rail().getByRole('button', { name: 'Page 3: Tests of the send loop' })).not.toHaveClass('is-read');
    });

    it('collapsed rail: counts the pages read and marks each one, going to the page picked', async () => {
        writeSetting('planroom:rail-collapsed', '1');
        const { container } = render(<App store={storeWith(readView({ ticks: { '1:helper': tick } }))} />);
        const strip = within(screen.getByRole('navigation', { name: 'Read-through progress' }));
        expect(screen.getByRole('navigation', { name: 'Read-through progress' })).toHaveTextContent(/^1\/4/);
        expect(strip.getByRole('button', { name: 'Page 1: The retry limit is a setting, 0 of 2 read' })).toHaveAttribute(
            'aria-current',
            'step'
        );
        expect(strip.getByRole('button', { name: 'Page 2: The helper moved, read' })).toBeInTheDocument();
        expect(
            [...container.querySelectorAll<HTMLElement>('.rail-strip-group')].map((group) =>
                within(group)
                    .getAllByRole('button')
                    .map((button) => button.textContent)
            )
        ).toEqual([['1', '2'], ['3'], ['4']]);
        await userEvent.click(strip.getByRole('button', { name: /^Page 3: Tests of the send loop/ }));
        expect(screen.getByRole('heading', { level: 1, name: 'Tests of the send loop' })).toBeInTheDocument();
    });

    it('keeps the page, its title and the lines read in a bar pinned to the top of the view', async () => {
        const { container } = render(<App store={storeWith(readView())} />);
        const bar = defined(container.querySelector<HTMLElement>('.read-bar'));
        expect(bar).toHaveTextContent('Page 1/4·The retry limit is a setting·0/27 lines');
        const scrolled: Element[] = [];
        Element.prototype.scrollIntoView = function (this: Element) {
            scrolled.push(this);
        };
        try {
            await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
            expect(bar).toHaveTextContent('Page 2/4·The helper moved·0/27 lines');
            // The side list scrolls the page on show into view.
            expect(scrolled.at(-1)).toHaveTextContent('2The helper moved');
        } finally {
            Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
        }
    });

    it('puts the view back where it was on a page after a switch to another tab and back', async () => {
        render(<App store={storeWith(readView())} />);
        await screen.findByText('The send loop reads the limit.');
        const main = defined(document.getElementById('main'));
        main.scrollTop = 640;
        fireEvent.scroll(main);
        await act(() => new Promise((resolve) => requestAnimationFrame(resolve)));
        const tabs = within(screen.getByRole('navigation', { name: 'Review' }));
        await userEvent.click(tabs.getByRole('button', { name: /Comments/ }));
        await userEvent.click(tabs.getByRole('button', { name: /Read-through/ }));
        expect(defined(document.getElementById('main')).scrollTop).toBe(640);
    });

    it('goes to the page whose number is typed at the foot, held within the first and the last', async () => {
        render(<App store={storeWith(readView())} />);
        const box = screen.getByRole('textbox', { name: 'Page number, of 4' });
        expect(box).toHaveValue('1');
        await userEvent.clear(box);
        await userEvent.type(box, '3{Enter}');
        expect(screen.getByRole('heading', { level: 1, name: 'Tests of the send loop' })).toBeInTheDocument();
        expect(box).toHaveValue('3');
        await userEvent.clear(box);
        await userEvent.type(box, '99{Enter}');
        expect(screen.getByRole('heading', { level: 1, name: 'What needs no line-by-line read' })).toBeInTheDocument();
        expect(box).toHaveValue('4');
        await userEvent.clear(box);
        await userEvent.type(box, '2');
        await userEvent.tab();
        expect(box).toHaveValue('4');
    });

    it('waits for the deck when both are chosen, saying the read-through follows it', () => {
        render(<App store={storeWith(readView({ round: { technique: 'both', readthrough: undefined } }))} />);
        const tabs = within(screen.getByRole('navigation', { name: 'Review' }));
        expect(tabs.getAllByRole('button').map((tab) => tab.textContent)).toEqual([
            expect.stringContaining('Walkthrough'),
            expect.stringContaining('Read-through'),
            expect.stringContaining('Review'),
            expect.stringContaining('Comments')
        ]);
        expect(tabs.getByRole('button', { name: /Review/ })).toBeDisabled();
    });
});

describe('one file at a time', () => {
    const steps = () => within(screen.getByRole('navigation', { name: 'Files on this page' }));

    it("shows a page's files one at a time, stepped through by name or on to the next", async () => {
        render(<App store={storeWith(readView({ preferences: STEPPED }))} />);
        expect(steps().getByText('File 1 of 2')).toBeInTheDocument();
        expect(steps().getByRole('button', { name: 'send.ts' })).toHaveAttribute('aria-current', 'step');
        expect(file('src/send.ts')).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'src/jobs/email.ts' })).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'Next file: email.ts' }));
        expect(file('src/jobs/email.ts')).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'src/send.ts' })).not.toBeInTheDocument();
        expect(steps().getByRole('button', { name: 'email.ts' })).toHaveAttribute('aria-current', 'step');
        expect(screen.queryByRole('button', { name: /^Next file/ })).not.toBeInTheDocument();

        await userEvent.click(steps().getByRole('button', { name: 'send.ts' }));
        expect(file('src/send.ts')).toBeInTheDocument();
    });

    it("marks a file's step once all its pieces are read", () => {
        render(<App store={storeWith(readView({ preferences: STEPPED, ticks: { '1:send': tick } }))} />);
        const step = (name: RegExp) => within(steps().getByRole('button', { name }));
        expect(step(/send\.ts/).getByRole('img', { name: 'read' })).toBeInTheDocument();
        expect(step(/email\.ts/).queryByRole('img', { name: 'read' })).not.toBeInTheDocument();
    });

    it("opens a page at the file picked in the rail's list by file", async () => {
        render(<App store={storeWith(readView({ preferences: STEPPED }))} />);
        await userEvent.click(screen.getByRole('button', { name: 'By file' }));
        const row = defined(document.querySelector<HTMLElement>('li.rail-file[title="src/jobs/email.ts"]'));
        await userEvent.click(within(row).getByRole('button', { name: /^Page 1:/ }));
        expect(file('src/jobs/email.ts')).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'src/send.ts' })).not.toBeInTheDocument();
    });

    it('goes on with Page Down past the last piece of a file to the next file, then the next page, and back to the last file', () => {
        render(<App store={storeWith(readView({ preferences: STEPPED }))} />);
        const main = defined(document.getElementById('main'));
        for (const [element, sizes] of [
            [main, { clientHeight: 800, scrollHeight: 2400 }],
            [piece('src/send.ts:1-11'), { offsetTop: 100, offsetHeight: 1000 }]
        ] as const)
            for (const [name, value] of Object.entries(sizes))
                Object.defineProperty(element, name, { value, configurable: true });
        Object.defineProperty(piece('src/send.ts:1-11'), 'offsetParent', { value: main, configurable: true });
        main.scrollTo = vi.fn();
        const press = (key: string) => fireEvent.keyDown(document.body, { key });
        press('PageDown');
        expect(main.scrollTo).toHaveBeenLastCalledWith({ top: 84, behavior: 'smooth' });
        press('PageDown');
        expect(file('src/jobs/email.ts')).toBeInTheDocument();
        press('PageDown');
        expect(screen.getByRole('heading', { level: 1, name: 'The helper moved' })).toBeInTheDocument();
        press('PageUp');
        expect(screen.getByRole('heading', { level: 1, name: 'The retry limit is a setting' })).toBeInTheDocument();
        expect(file('src/jobs/email.ts')).toBeInTheDocument();
        expect(screen.queryByRole('region', { name: 'src/send.ts' })).not.toBeInTheDocument();
    });
});

describe('pieces of code', () => {
    it('opens a file in VS Code at its first piece, from the worktree, while the round is the live one', async () => {
        const { unmount } = render(<App store={storeWith(readView({ worktreeDir: '/repo/.planroom/wt' }))} />);
        expect(within(file('src/send.ts')).getByRole('link', { name: 'Open in VS Code: src/send.ts' })).toHaveAttribute(
            'href',
            'vscode://file/repo/.planroom/wt/src/send.ts:1:1'
        );
        expect(within(file('src/jobs/email.ts')).getByRole('link', { name: /Open in VS Code/ })).toHaveAttribute(
            'href',
            'vscode://file/repo/.planroom/wt/src/jobs/email.ts:4:1'
        );
        unmount();
        render(<App store={storeWith(readView())} />);
        expect(within(file('src/send.ts')).queryByRole('link', { name: /Open in VS Code/ })).not.toBeInTheDocument();
        expect(editorLink('C:\\work\\my repo', 'src/a#b.ts', 7)).toBe('vscode://file/C:/work/my%20repo/src/a%23b.ts:7:1');
    });

    it("shows each file in its folders from the repo root, marking the changed files and the page's", async () => {
        const store = storeWith(readView());
        render(<App store={store} />);
        const columns = within(screen.getByRole('group', { name: 'Folders down to src/send.ts' }));
        const root = within(await columns.findByRole('list', { name: 'Repo root' }));
        expect(root.getByRole('button', { name: 'src, changed' })).toHaveAttribute('aria-current', 'true');
        const src = within(await columns.findByRole('list', { name: 'src/' }));
        expect(src.getByText('send.ts').parentElement).toHaveAttribute('aria-current', 'location');
        expect(src.getByRole('button', { name: 'jobs, changed' })).toBeInTheDocument();
        expect(src.getByRole('button', { name: 'util' })).toHaveClass('muted');
        expect(src.getByText('policy.ts').parentElement).toHaveClass('muted');
        expect(src.getByText('a.ts').parentElement).not.toHaveClass('muted');

        // Opening a folder lists it next, with the page's other file marked.
        await userEvent.click(src.getByRole('button', { name: 'jobs, changed' }));
        const jobs = within(await columns.findByRole('list', { name: 'jobs/' }));
        expect(jobs.getByText('email.ts').parentElement).toHaveClass('is-on-page');
        expect(src.getByText('send.ts').parentElement).toHaveAttribute('aria-current', 'location');

        // Each file shows its own folders, down to itself, and its folder button hides them for that file alone.
        const email = within(screen.getByRole('group', { name: 'Folders down to src/jobs/email.ts' }));
        expect(within(await email.findByRole('list', { name: 'jobs/' })).getByText('email.ts').parentElement).toHaveAttribute(
            'aria-current',
            'location'
        );
        const hide = within(file('src/jobs/email.ts')).getByRole('button', {
            name: 'Show the folders down to src/jobs/email.ts'
        });
        expect(hide).toHaveAttribute('aria-pressed', 'true');
        await userEvent.click(hide);
        expect(screen.queryByRole('group', { name: 'Folders down to src/jobs/email.ts' })).not.toBeInTheDocument();
        expect(screen.getByRole('group', { name: 'Folders down to src/send.ts' })).toBeInTheDocument();

        // With Show the folders off, every file starts with them hidden.
        const off = { ...DEFAULT_PREFERENCES, readthrough: { ...DEFAULT_PREFERENCES.readthrough, folders: false } };
        act(() => store.apply([{ field: 'preferences', value: off }]));
        expect(screen.queryByRole('group', { name: /^Folders down to/ })).not.toBeInTheDocument();
    });

    it("groups a file's pieces under one header where the file first shows, each a section in line order", async () => {
        const split = page({
            id: 'split',
            title: 'The send loop in parts',
            pieces: [
                { id: 'loop', file: 'src/send.ts', lines: '4-11' },
                { id: 'helper', file: 'src/b.ts', lines: '1-4' },
                { id: 'imports', file: 'src/send.ts', lines: '1-2' }
            ],
            content: {
                summary: 'Split.',
                pieces: [
                    { id: 'loop', note: 'The loop reads the limit.' },
                    { id: 'imports', note: 'It imports the sender.' }
                ]
            }
        });
        const { rerender } = render(<App store={storeWith(readView({ pages: [split] }))} />);
        expect(screen.getAllByRole('region', { name: /^src\// }).map((region) => region.getAttribute('aria-label'))).toEqual([
            'src/send.ts',
            'src/b.ts'
        ]);
        const send = within(file('src/send.ts'));
        expect(send.getAllByRole('article').map((article) => article.getAttribute('aria-label'))).toEqual([
            'src/send.ts:1-2',
            'src/send.ts:4-11'
        ]);
        expect(within(piece('src/send.ts:1-2')).getByText('It imports the sender.')).toBeInTheDocument();
        expect(within(piece('src/send.ts:4-11')).getByText('The loop reads the limit.')).toBeInTheDocument();
        expect(within(piece('src/send.ts:4-11')).getByText('lines 4-11')).toHaveAttribute('title', 'src/send.ts:4-11');
        const head = () => within(defined(file('src/send.ts').querySelector<HTMLElement>('.piece-file-head')));
        expect(head().queryByRole('img', { name: 'read' })).not.toBeInTheDocument();

        rerender(<App store={storeWith(readView({ pages: [split], ticks: { '1:loop': tick } }))} />);
        expect(head().queryByRole('img', { name: 'read' })).not.toBeInTheDocument();
        rerender(<App store={storeWith(readView({ pages: [split], ticks: { '1:loop': tick, '1:imports': tick } }))} />);
        expect(head().getByRole('img', { name: 'read' })).toBeInTheDocument();
    });

    it('shows a piece as it is now with its changed lines marked, and switches only that piece to a diff', async () => {
        render(<App store={storeWith(readView())} />);
        const send = piece('src/send.ts:1-11');
        await line(send, 'policy.maxAttempts');
        expect(send.querySelectorAll('.code-line.is-add .line-number')).toHaveLength(2);
        expect(within(send).getByRole('button', { name: /1 line removed/ })).toBeInTheDocument();
        expect(within(send).queryByRole('button', { name: 'Rendered' })).not.toBeInTheDocument();
        const callers = piece('src/jobs/email.ts:4');
        expect(within(callers).getByRole('button', { name: 'As a diff' })).toHaveAttribute('aria-pressed', 'true');
        await userEvent.click(within(send).getByRole('button', { name: 'As a diff' }));
        expect(send.querySelectorAll('.code-line.is-remove')).toHaveLength(3);
        expect(within(callers).getByRole('button', { name: 'As a diff' })).toHaveAttribute('aria-pressed', 'true');
    });

    it('shows more of the file above and below a piece, from the diff already loaded', async () => {
        render(<App store={storeWith(readView())} />);
        const callers = within(piece('src/jobs/email.ts:4'));
        await line(piece('src/jobs/email.ts:4'), 'send(job, policy)');
        expect(piece('src/jobs/email.ts:4')).not.toHaveTextContent("import { send } from '../send';");
        await userEvent.click(callers.getByRole('button', { name: 'Show 3 more lines above' }));
        expect(piece('src/jobs/email.ts:4')).toHaveTextContent("import { send } from '../send';");
        expect(callers.queryByRole('button', { name: /more lines? above/ })).not.toBeInTheDocument();
        await userEvent.click(callers.getByRole('button', { name: 'Show 1 more line below' }));
        expect(callers.queryByRole('button', { name: /more lines? below/ })).not.toBeInTheDocument();
        expect(within(piece('src/send.ts:1-11')).queryByRole('button', { name: /more line/ })).not.toBeInTheDocument();
    });

    it('explains a piece before its code: its note, then its blocks, then the code', async () => {
        render(<App store={storeWith(readView())} />);
        const send = piece('src/send.ts:1-11');
        const code = await line(send, 'policy.maxAttempts');
        const note = within(send).getByText('The send loop reads the limit.');
        const block = within(send).getByText('It stops at the last attempt.');
        expect(note.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(block.compareDocumentPosition(code) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('starts every piece as a diff when the setting fixes it, and changes pieces not switched at once', async () => {
        const preferences = {
            ...DEFAULT_PREFERENCES,
            readthrough: { ...DEFAULT_PREFERENCES.readthrough, view: 'diff' as const }
        };
        const store = storeWith(readView({ preferences }));
        render(<App store={store} />);
        const send = piece('src/send.ts:1-11');
        expect(within(send).getByRole('button', { name: 'As a diff' })).toHaveAttribute('aria-pressed', 'true');
        act(() =>
            store.apply([
                { field: 'preferences', value: { ...preferences, readthrough: { ...preferences.readthrough, view: 'now' } } }
            ])
        );
        expect(within(send).getByRole('button', { name: 'As it is now' })).toHaveAttribute('aria-pressed', 'true');
        expect(within(piece('src/jobs/email.ts:4')).getByRole('button', { name: 'As it is now' })).toHaveAttribute(
            'aria-pressed',
            'true'
        );
    });

    it('starts a Markdown piece rendered, its changed blocks marked, once the setting turns it on', async () => {
        const docs = page({
            id: 'docs',
            title: 'The docs',
            pieces: [{ id: 'guide', file: 'docs/retries.md', lines: '1-3' }],
            content: { summary: 'The guide follows.', pieces: [] }
        });
        const index = {
            ...INDEX,
            files: [...INDEX.files, { path: 'docs/retries.md', hunks: [hunk(3, 1, 3, 1)], shown: [hunk(1, 3, 1, 3)] }]
        };
        const off = { ...DEFAULT_PREFERENCES, readthrough: { ...DEFAULT_PREFERENCES.readthrough, markdown: false } };
        const store = storeWith(readView({ round: { index }, pages: [docs], preferences: off }));
        render(<App store={store} />);
        const guide = piece('docs/retries.md:1-3');
        expect(within(guide).getByRole('button', { name: 'As it is now' })).toHaveAttribute('aria-pressed', 'true');
        expect(await line(guide, 'the policy')).toHaveClass('is-add');

        act(() => store.apply([{ field: 'preferences', value: DEFAULT_PREFERENCES }]));
        expect(within(guide).getByRole('button', { name: 'Rendered' })).toHaveAttribute('aria-pressed', 'true');
        expect(within(guide).getByRole('heading', { name: 'Retries' })).toBeInTheDocument();
        expect(within(guide).getByText('the policy').closest('.markdown-block')).toHaveClass('is-add');
        expect(within(guide).getByText('three').closest('.markdown-block')).toHaveClass('is-remove');
        await userEvent.click(within(guide).getByRole('button', { name: 'As a diff' }));
        expect(guide.querySelectorAll('.code-line.is-remove')).toHaveLength(1);
    });

    it('lists the other places of a repeat, flags the one that differs, and opening it counts', async () => {
        render(<App store={storeWith(readView())} />);
        const callers = within(piece('src/jobs/email.ts:4'));
        expect(callers.getByText(/in 3 places/)).toBeInTheDocument();
        const places = callers.getAllByRole('listitem');
        expect(places.map((place) => place.textContent)).toEqual([
            expect.stringMatching(/src\/jobs\/push\.ts line 4Differs: also changes/),
            expect.stringMatching(/src\/jobs\/sms\.ts line 4identical/)
        ]);
        await userEvent.click(within(places[0]!).getByRole('button', { name: 'Open' }));
        expect(posted).toEqual([{ type: 'read.tick', piece: 'callers', read: true, how: 'manual', place: 1 }]);
        expect(await line(places[0]!, 'policy, 10')).toBeInTheDocument();
    });

    it('needs the differing place opened before the repeat counts as read', () => {
        const { rerender } = render(<App store={storeWith(readView({ ticks: { '1:callers': tick } }))} />);
        const entry = () =>
            within(screen.getByRole('navigation', { name: 'Read-through' })).getByRole('button', { name: /The retry limit/ });
        expect(entry()).toHaveTextContent('0/2');
        rerender(<App store={storeWith(readView({ ticks: { '1:callers': tick, '1:callers#1': tick } }))} />);
        expect(entry()).toHaveTextContent('1/2');
    });

    it('shows moved code once, from where to where, with only the changed line marked', async () => {
        render(<App store={storeWith(readView())} />);
        await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
        const helper = piece('src/b.ts:1-4');
        expect(within(helper).getByText(/Moved from/).textContent).toBe(
            'Moved from src/a.ts removed lines 3-6 to src/b.ts lines 1-4; only what changed on the way is marked.'
        );
        await line(helper, 'x * 3');
        expect(helper.querySelectorAll('.code-line.is-add')).toHaveLength(1);
        expect(helper.querySelector('.code-line.is-add')?.textContent).toContain('x * 3');
    });

    it('shows where a clicked name is defined with its code, and every use on Ctrl-click or from the dialog', async () => {
        stubServer((q, definition) => ({
            round: 1,
            query: q,
            matches: definition
                ? [{ file: 'src/deliver.ts', line: 3, text: 'export function deliver(job: Job) {' }]
                : Array.from({ length: 200 }, (_, at) => ({ file: 'src/many.ts', line: at + 1, text: `deliver(${at});` })),
            truncated: !definition
        }));
        render(<App store={storeWith(readView())} />);
        const name = (await within(piece('src/send.ts:1-11')).findAllByText('deliver'))[0]!;
        await userEvent.click(name);
        let dialog = within(await screen.findByRole('dialog', { name: 'Where deliver is defined' }));
        expect(await dialog.findByText('1 declaration')).toBeInTheDocument();
        await userEvent.click(dialog.getByText('export function deliver(job: Job) {'));
        const code = await dialog.findByRole('group', { name: 'src/deliver.ts from line 3' });
        expect(code).toHaveTextContent('return send(job);');
        expect(code).not.toHaveTextContent('retries');
        await userEvent.click(dialog.getByRole('button', { name: 'Show every use' }));
        expect(await dialog.findByText('The first 200 matches; there are more, so the list was cut short.')).toBeInTheDocument();
        expect(dialog.getAllByRole('listitem')).toHaveLength(200);
        expect(dialog.getByRole('group', { name: 'src/many.ts line 1' })).toHaveTextContent('deliver(0);');
        await userEvent.keyboard('{Escape}');

        fireEvent.click(name, { ctrlKey: true });
        dialog = within(await screen.findByRole('dialog', { name: 'Where deliver appears' }));
        expect(await dialog.findByText('The first 200 matches; there are more, so the list was cut short.')).toBeInTheDocument();
    });
});

describe('reading and commenting', () => {
    it('ticks a piece by hand, which folds it, and counts it in the page and the whole change', async () => {
        const { rerender } = render(<App store={storeWith(readView())} />);
        await userEvent.click(within(piece('src/send.ts:1-11')).getByRole('button', { name: 'src/send.ts:1-11 read' }));
        expect(posted).toEqual([{ type: 'read.tick', piece: 'send', read: true, how: 'manual' }]);
        expect(within(piece('src/send.ts:1-11')).getByRole('button', { name: 'Collapse src/send.ts:1-11' })).toHaveAttribute(
            'aria-expanded',
            'false'
        );
        // As the server sends it back, and as a reload restores it.
        rerender(<App store={storeWith(readView({ ticks: { '1:send': tick } }))} />);
        expect(within(piece('src/send.ts:1-11')).getByRole('button', { name: 'src/send.ts:1-11 read' })).toHaveAttribute(
            'aria-pressed',
            'true'
        );
        expect(screen.getByText('5 of 27 changed lines read')).toBeInTheDocument();
        expect(
            within(screen.getByRole('navigation', { name: 'Read-through' })).getByRole('button', { name: /The retry limit/ })
        ).toHaveTextContent('1/2');
    });

    it('shows code on two pages read on both once one is ticked, and unticks it from either', async () => {
        const check = page({
            id: 'limit-check',
            title: 'Where the limit is checked',
            order: 0,
            pieces: [{ id: 'limit', file: 'src/send.ts', lines: '8', view: 'diff' }],
            content: { summary: 'The check.', pieces: [{ id: 'limit', note: 'The check reads the policy.' }] }
        });
        render(<App store={storeWith(readView({ pages: [check, RETRY, TESTS], ticks: { '1:send': tick } }))} />);
        const rail = within(screen.getByRole('navigation', { name: 'Read-through' }));
        expect(within(rail.getByRole('button', { name: /Where the limit/ })).getByLabelText('1 of 1 read')).toHaveClass(
            'is-read'
        );
        const toggle = within(piece('src/send.ts:8')).getByRole('button', { name: 'src/send.ts:8 read' });
        expect(toggle).toHaveAttribute('aria-pressed', 'true');
        await userEvent.click(toggle);
        expect(posted).toEqual([{ type: 'read.tick', piece: 'limit', read: false, how: 'manual' }]);
    });

    it('auto-ticks a piece after ten seconds on screen once its end has been on screen too', async () => {
        render(<App store={storeWith(readView())} />);
        vi.useFakeTimers();
        const send = piece('src/send.ts:1-11');
        act(() => FakeObserver.show(send));
        act(() => vi.advanceTimersByTime(9_000));
        expect(posted).toEqual([]);
        act(() => vi.advanceTimersByTime(1_000));
        // Ten seconds of its top is not enough for a piece whose end was never on screen.
        expect(posted).toEqual([]);
        act(() => FakeObserver.show(defined(send.querySelector('.piece-end'))));
        expect(posted).toEqual([{ type: 'read.tick', piece: 'send', read: true, how: 'auto' }]);
    });

    it('auto-ticks a piece read to its end once it has been on screen ten seconds', async () => {
        render(<App store={storeWith(readView())} />);
        vi.useFakeTimers();
        const send = piece('src/send.ts:1-11');
        act(() => {
            FakeObserver.show(send);
            FakeObserver.show(defined(send.querySelector('.piece-end')));
        });
        act(() => vi.advanceTimersByTime(9_999));
        expect(posted).toEqual([]);
        act(() => vi.advanceTimersByTime(1));
        expect(posted).toEqual([{ type: 'read.tick', piece: 'send', read: true, how: 'auto' }]);
    });

    it('collapses a piece to its header and note and opens it again, and never auto-ticks it collapsed', async () => {
        render(<App store={storeWith(readView())} />);
        const send = piece('src/send.ts:1-11');
        const code = await line(send, 'policy.maxAttempts');
        const fold = within(send).getByRole('button', { name: 'Collapse src/send.ts:1-11' });
        await userEvent.click(fold);
        expect(fold).toHaveAttribute('aria-expanded', 'false');
        expect(code).not.toBeVisible();
        expect(within(send).getByText('It stops at the last attempt.')).not.toBeVisible();
        expect(within(send).getByText('The send loop reads the limit.')).toBeVisible();
        expect(within(send).getByRole('button', { name: 'src/send.ts:1-11 read' })).toBeVisible();
        vi.useFakeTimers();
        act(() => {
            FakeObserver.show(send);
            FakeObserver.show(defined(send.querySelector('.piece-end')));
        });
        act(() => vi.advanceTimersByTime(60_000));
        expect(posted).toEqual([]);
        fireEvent.click(fold);
        expect(fold).toHaveAttribute('aria-expanded', 'true');
        expect(code).toBeVisible();
    });

    it('folds a read piece once it leaves the screen, holding still what is on screen', () => {
        const rect = (top: number, height: number) => DOMRect.fromRect({ y: top, height, width: 100 });
        render(<App store={storeWith(readView({ ticks: { '1:send': tick } }))} />);
        const send = piece('src/send.ts:1-11');
        const main = send.closest('#main');
        if (!(main instanceof HTMLElement)) throw new Error('No scroller');
        main.getBoundingClientRect = () => rect(0, 800);
        main.scrollTop = 1000;
        // Scrolled past, above the screen: 600px open, 40px folded.
        send.getBoundingClientRect = () => rect(-700, send.querySelector('.piece-body[hidden]') ? 40 : 600);
        act(() => FakeObserver.hide(send));
        expect(within(send).getByRole('button', { name: 'Collapse src/send.ts:1-11' })).toHaveAttribute('aria-expanded', 'false');
        expect(main.scrollTop).toBe(440);
    });

    it('leaves a piece unticked a minute on screen with auto-tick off', () => {
        const preferences = { ...DEFAULT_PREFERENCES, readthrough: { ...DEFAULT_PREFERENCES.readthrough, autoTick: false } };
        render(<App store={storeWith(readView({ preferences }))} />);
        vi.useFakeTimers();
        act(() => {
            FakeObserver.show(piece('src/send.ts:1-11'));
            FakeObserver.show(defined(piece('src/send.ts:1-11').querySelector('.piece-end')));
        });
        act(() => vi.advanceTimersByTime(60_000));
        expect(posted).toEqual([]);
    });

    it('comments on the whole line part of it is selected on, and auto-ticks the piece commented on', async () => {
        render(<App store={storeWith(readView())} />);
        const send = within(piece('src/send.ts:1-11'));
        selectCode(await line(piece('src/send.ts:1-11'), 'policy.maxAttempts'), 'policy.maxAttempts');
        expect(send.getByRole('toolbar', { name: 'Line 8 selected' })).toBeInTheDocument();
        await userEvent.click(send.getByRole('button', { name: 'Comment' }));
        typeInto(send.getByRole('textbox', { name: 'Your comment on line 8' }), 'Clamp it to at least one');
        await userEvent.click(send.getByRole('button', { name: 'Add comment' }));
        // The tick follows the saved comment, a promise later.
        await waitFor(() =>
            expect(posted).toEqual([
                {
                    type: 'note.save',
                    anchor: { file: 'src/send.ts', side: 'new', start: 8 },
                    text: 'Clamp it to at least one',
                    page: 'retry-limit'
                },
                { type: 'read.tick', piece: 'send', read: true, how: 'auto' }
            ])
        );
    });

    it("shows the reviewer's earlier-round comments under their lines, with how each stands and the replies", async () => {
        const earlier = {
            '1/note:N-1': {
                round: 1,
                key: 'note:N-1',
                post: { body: 'Clamp the attempts', anchor: { file: 'src/send.ts', side: 'new' as const, start: 8 }, at: NOW },
                label: 'partly' as const,
                replies: [{ author: 'Sam', text: 'Clamped at the policy', at: NOW }]
            },
            '1/note:N-2': {
                round: 1,
                key: 'note:N-2',
                post: { body: 'Split this file', anchor: { file: 'src/send.ts', side: 'new' as const }, at: NOW },
                replies: []
            }
        };
        render(<App store={storeWith(readView({ round: { earlier } }))} />);
        const card = within(await within(piece('src/send.ts:1-11')).findByRole('article', { name: 'Your comment from round 1' }));
        expect(card.getByText('Partly addressed')).toHaveClass('label-partly');
        expect(card.getByText('Clamp the attempts')).toBeInTheDocument();
        expect(card.getByText('Clamped at the policy')).toBeInTheDocument();
        expect(card.getByText('Clamp the attempts').closest('.code-note')).toBeInTheDocument();
        const whole = within(file('src/send.ts')).getByText('Split this file');
        expect(whole.closest('.piece-file-notes')).toBeInTheDocument();
        expect(within(whole.closest('article')!).getByText('Not labelled yet')).toBeInTheDocument();
    });

    it('picks a line for a comment from its line number, and a range with Shift-click', async () => {
        render(<App store={storeWith(readView())} />);
        const send = within(piece('src/send.ts:1-11'));
        const number = async (text: string) =>
            defined((await line(piece('src/send.ts:1-11'), text)).querySelector('.line-number'));
        fireEvent.click(await number('policy.maxAttempts'));
        expect(send.getByRole('toolbar', { name: 'Line 8 selected' })).toBeInTheDocument();
        fireEvent.click(await number('policy: RetryPolicy'), { shiftKey: true });
        expect(send.getByRole('toolbar', { name: 'Lines 3-8 selected' })).toBeInTheDocument();
        await userEvent.click(send.getByRole('button', { name: 'Comment' }));
        typeInto(send.getByRole('textbox', { name: 'Your comment on lines 3-8' }), 'One loop');
        await userEvent.click(send.getByRole('button', { name: 'Add comment' }));
        expect(posted[0]).toMatchObject({ anchor: { file: 'src/send.ts', side: 'new', start: 3, end: 8 } });
    });

    it('comments on a whole file from its header, and shows the comment under it', async () => {
        const { rerender } = render(<App store={storeWith(readView())} />);
        const send = within(file('src/send.ts'));
        await userEvent.click(send.getByRole('button', { name: 'Comment on src/send.ts' }));
        const box = send.getByRole('dialog', { name: 'Comment on src/send.ts' });
        expect(box).toHaveClass('composer');
        const text = within(box).getByRole('textbox', { name: 'Your comment on src/send.ts' });
        expect(text).toHaveFocus();
        typeInto(text, 'Split this file');
        await userEvent.click(within(box).getByRole('button', { name: 'Add comment' }));
        expect(posted).toEqual([
            { type: 'note.save', anchor: { file: 'src/send.ts', side: 'new' }, text: 'Split this file', page: 'retry-limit' }
        ]);
        await waitFor(() => expect(send.queryByRole('dialog')).not.toBeInTheDocument());

        const note = { id: 'N-1', round: 1, anchor: { file: 'src/send.ts', side: 'new' as const }, text: 'Split it', at: NOW };
        rerender(<App store={storeWith({ ...readView(), notes: { 'N-1': note } })} />);
        const shown = within(file('src/send.ts')).getByText('Split it');
        expect(shown.closest('.piece-file-notes')).toBeInTheDocument();
        expect(shown.closest('article')).toBeNull();
        expect(within(file('src/jobs/email.ts')).queryByText('Split it')).not.toBeInTheDocument();
    });

    it("edits and deletes the reviewer's own comment under its line", async () => {
        const note = { id: 'N-1', round: 1, anchor: { file: 'src/send.ts', side: 'new' as const }, text: 'Split it', at: NOW };
        render(<App store={storeWith({ ...readView(), notes: { 'N-1': note } })} />);
        const shown = within(file('src/send.ts'));
        await userEvent.click(shown.getByRole('button', { name: 'Edit' }));
        typeInto(shown.getByRole('textbox', { name: 'Edit the comment' }), 'Split it in two');
        await userEvent.click(shown.getByRole('button', { name: 'Save' }));
        expect(posted).toEqual([
            { type: 'note.save', id: 'N-1', anchor: { file: 'src/send.ts', side: 'new' }, text: 'Split it in two' }
        ]);
        vi.useFakeTimers();
        // Delete waits a few seconds, in which Undo brings the comment back and nothing is sent.
        fireEvent.click(shown.getByRole('button', { name: 'Delete' }));
        expect(shown.getByRole('status')).toHaveTextContent('Comment deleted.');
        fireEvent.click(shown.getByRole('button', { name: 'Undo' }));
        act(() => vi.advanceTimersByTime(UNDO_MS));
        expect(shown.getByText('Split it')).toBeInTheDocument();
        expect(posted).toHaveLength(1);
        fireEvent.click(shown.getByRole('button', { name: 'Delete' }));
        act(() => vi.advanceTimersByTime(UNDO_MS - 1));
        expect(posted).toHaveLength(1);
        act(() => vi.advanceTimersByTime(1));
        expect(posted.at(-1)).toEqual({ type: 'note.delete', id: 'N-1' });
    });

    it('comments on every line a selection spans, and on a repeat example for every place unless only here', async () => {
        render(<App store={storeWith(readView())} />);
        const send = within(piece('src/send.ts:1-11'));
        selectCode(
            await line(piece('src/send.ts:1-11'), 'policy: RetryPolicy'),
            'RetryPolicy',
            await line(piece('src/send.ts:1-11'), 'policy.maxAttempts'),
            'attempt'
        );
        expect(send.getByRole('toolbar', { name: 'Lines 3-8 selected' })).toBeInTheDocument();
        await userEvent.click(send.getByRole('button', { name: 'Comment' }));
        typeInto(send.getByRole('textbox', { name: 'Your comment on lines 3-8' }), 'One loop');
        await userEvent.click(send.getByRole('button', { name: 'Add comment' }));
        expect(posted[0]).toMatchObject({ anchor: { file: 'src/send.ts', side: 'new', start: 3, end: 8 } });

        const callers = within(piece('src/jobs/email.ts:4'));
        selectCode(await line(piece('src/jobs/email.ts:4'), 'send(job, policy)'), 'policy');
        await userEvent.click(await callers.findByRole('button', { name: 'Comment' }));
        await userEvent.click(callers.getByRole('checkbox', { name: 'Only here, not every place of the repeat' }));
        typeInto(callers.getByRole('textbox', { name: 'Your comment on line 4' }), 'Email only');
        await userEvent.click(callers.getByRole('button', { name: 'Add comment' }));
        expect(posted.find((event) => event.text === 'Email only')).toMatchObject({
            anchor: { file: 'src/jobs/email.ts', side: 'new', start: 4 },
            repeat: { key: 'R1', onlyHere: true }
        });
    });

    it('floats the toolbar over selected code until the selection goes, and the comment box by it until Escape', async () => {
        render(<App store={storeWith(readView())} />);
        const send = within(piece('src/send.ts:1-11'));
        const code = await line(piece('src/send.ts:1-11'), 'policy.maxAttempts');
        selectCode(code, 'policy.maxAttempts');
        expect(send.getByRole('toolbar', { name: 'Line 8 selected' })).toHaveClass('selection-toolbar');
        expect(code.closest('.code-viewer')?.querySelector('[role="toolbar"]')).toBeNull();
        act(() => {
            defined(window.getSelection()).removeAllRanges();
            fireEvent(document, new Event('selectionchange'));
        });
        expect(send.queryByRole('toolbar')).not.toBeInTheDocument();
        expect(code).not.toHaveClass('is-selected');

        selectCode(code, 'policy.maxAttempts');
        await userEvent.click(await send.findByRole('button', { name: 'Comment' }));
        const box = send.getByRole('dialog', { name: 'Comment on line 8' });
        expect(box).toHaveClass('composer');
        expect(within(box).getByRole('textbox', { name: 'Your comment on line 8' })).toHaveFocus();
        fireEvent.keyDown(box, { key: 'Escape' });
        expect(send.queryByRole('dialog')).not.toBeInTheDocument();
        expect(code).not.toHaveClass('is-selected');
        expect(posted).toEqual([]);
    });

    it('keeps a comment being written on its lines, and asks before Escape throws it away', async () => {
        const { unmount } = render(<App store={storeWith(readView())} />);
        let send = within(piece('src/send.ts:1-11'));
        selectCode(await line(piece('src/send.ts:1-11'), 'policy.maxAttempts'), 'policy.maxAttempts');
        await userEvent.click(send.getByRole('button', { name: 'Comment' }));
        typeInto(send.getByRole('textbox', { name: 'Your comment on line 8' }), 'Clamp it');
        unmount();

        // A reload, then the same line: the text is back.
        render(<App store={storeWith(readView())} />);
        send = within(piece('src/send.ts:1-11'));
        selectCode(await line(piece('src/send.ts:1-11'), 'policy.maxAttempts'), 'policy.maxAttempts');
        await userEvent.click(send.getByRole('button', { name: 'Comment' }));
        expect(send.getByRole('textbox', { name: 'Your comment on line 8' })).toHaveTextContent('Clamp it');
        const confirm = vi.fn(() => false);
        vi.stubGlobal('confirm', confirm);
        fireEvent.keyDown(send.getByRole('dialog', { name: 'Comment on line 8' }), { key: 'Escape' });
        expect(confirm).toHaveBeenCalledWith('Discard what you typed? It has not been sent.');
        expect(send.getByRole('dialog', { name: 'Comment on line 8' })).toBeInTheDocument();
        confirm.mockReturnValue(true);
        fireEvent.keyDown(send.getByRole('dialog', { name: 'Comment on line 8' }), { key: 'Escape' });
        expect(send.queryByRole('dialog')).not.toBeInTheDocument();
        expect(Object.keys(window.localStorage).filter((key) => key.includes(':text:note:'))).toEqual([]);
    });

    it('asks the agent about just the code selected, on the lines it spans', async () => {
        render(<App store={storeWith(readView())} />);
        const send = within(piece('src/send.ts:1-11'));
        selectCode(await line(piece('src/send.ts:1-11'), 'policy.maxAttempts'), 'policy.maxAttempts');
        await userEvent.click(await send.findByRole('button', { name: 'Ask the agent' }));
        const composer = within(screen.getByRole('dialog', { name: 'Comment' }));
        expect(composer.getByText('policy.maxAttempts')).toHaveClass('is-code');
        typeInto(composer.getByRole('textbox', { name: 'Comment' }), 'Can it be zero?');
        await userEvent.click(composer.getByRole('button', { name: 'Send to agent' }));
        expect(posted).toContainEqual(
            expect.objectContaining({
                type: 'comment.create',
                anchor: {
                    target: 'page:retry-limit',
                    lines: { file: 'src/send.ts', side: 'new', start: 8, end: 8, text: 'policy.maxAttempts' }
                },
                text: 'Can it be zero?'
            })
        );
    });

    it('asks the agent about the words around the code, quoting the passage selected', async () => {
        render(<App store={storeWith(readView())} />);
        const note = within(piece('src/send.ts:1-11')).getByText('The send loop reads the limit.');
        const selection = defined(window.getSelection());
        selection.removeAllRanges();
        selection.addRange(defined(rangeFromOffsets(note, 14, 29)));
        fireEvent(document, new Event('selectionchange'));
        const toolbar = await screen.findByRole('toolbar', { name: 'Selection actions' });
        await userEvent.click(within(toolbar).getByRole('button', { name: 'Comment' }));
        const composer = within(screen.getByRole('dialog', { name: 'Comment' }));
        typeInto(composer.getByRole('textbox', { name: 'Comment' }), 'Which limit?');
        await userEvent.click(composer.getByRole('button', { name: 'Send to agent' }));
        expect(posted).toContainEqual(
            expect.objectContaining({
                type: 'comment.create',
                anchor: expect.objectContaining({
                    target: 'page:retry-limit',
                    quote: expect.objectContaining({ exact: 'reads the limit', prefix: 'The send loop ' })
                }),
                intent: 'question',
                text: 'Which limit?'
            })
        );
    });

    it('asks the agent about any words on the page, such as a file name, as a question on the page', async () => {
        render(<App store={storeWith(readView())} />);
        const where = defined(screen.getByRole('region', { name: 'src/send.ts' }).querySelector('.piece-file-path'));
        const selection = defined(window.getSelection());
        selection.removeAllRanges();
        selection.addRange(defined(rangeFromOffsets(where, 0, 11)));
        fireEvent(document, new Event('selectionchange'));
        const toolbar = await screen.findByRole('toolbar', { name: 'Selection actions' });
        await userEvent.click(within(toolbar).getByRole('button', { name: 'Comment' }));
        const composer = within(screen.getByRole('dialog', { name: 'Comment' }));
        typeInto(composer.getByRole('textbox', { name: 'Comment' }), 'Why this file?');
        await userEvent.click(composer.getByRole('button', { name: 'Send to agent' }));
        expect(posted).toContainEqual(
            expect.objectContaining({
                type: 'comment.create',
                anchor: expect.objectContaining({
                    target: 'page:retry-limit',
                    quote: expect.objectContaining({ exact: 'src/send.ts' })
                }),
                text: 'Why this file?'
            })
        );
    });

    it('shows only the line toolbar over selected code, never the page one as well', async () => {
        render(<App store={storeWith(readView())} />);
        selectCode(await line(piece('src/send.ts:1-11'), 'policy.maxAttempts'), 'policy.maxAttempts');
        fireEvent(document, new Event('selectionchange'));
        expect(await screen.findByRole('toolbar', { name: 'Line 8 selected' })).toBeInTheDocument();
        // The page's toolbar would show a frame after the selection changed.
        await act(() => new Promise((resolve) => window.requestAnimationFrame(resolve)));
        expect(screen.queryByRole('toolbar', { name: 'Selection actions' })).toBeNull();
    });

    it('lists a question on the words by its quote, attached to whichever passage holds it', async () => {
        const quoting = (id: string, exact: string, suffix: string) =>
            commentThread(id, 'page:retry-limit', {
                anchor: {
                    target: 'page:retry-limit',
                    position: { start: 0, end: exact.length },
                    quote: { exact, prefix: '', suffix }
                },
                messages: [{ id: `${id}.1`, author: 'user', text: `About ${exact}`, at: NOW }]
            });
        const threads = [quoting('T-2', 'Every job', ' passes the policy.'), quoting('T-3', 'A sentence', ' cut since.')];
        render(<App store={storeWith(readView({ threads }))} />);
        const asked = within(screen.getByRole('region', { name: 'Questions on this page' }));
        const row = (exact: string) => asked.getByRole('button', { name: new RegExp(`About ${exact}`) });
        await waitFor(() => expect(row('A sentence')).toHaveTextContent('Detached'));
        expect(row('Every job')).toHaveTextContent('"Every job"');
        expect(row('Every job')).not.toHaveTextContent('Detached');
    });

    it('shows a question folded under the last line it asks about, waiting, then the answer new until opened in a dialog', async () => {
        const asked = commentThread('T-1', 'page:retry-limit', {
            anchor: { target: 'page:retry-limit', lines: { file: 'src/send.ts', side: 'new', start: 7, end: 8 } },
            intent: 'question',
            messages: [{ id: 'T-1.1', author: 'user', text: 'Why stop here?', at: NOW }]
        });
        const { rerender } = render(<App store={storeWith(readView({ threads: [asked] }))} />);
        const send = piece('src/send.ts:1-11');
        const question = await within(send).findByText('Why stop here?');
        const below = question.closest('.code-note');
        expect(below?.previousElementSibling?.textContent).toContain('policy.maxAttempts');
        expect(below).toHaveTextContent('Waiting for the agent');

        const answer = { id: 'T-1.2', author: 'agent' as const, text: 'The policy says when.', at: '2026-09-29T00:05:00.000Z' };
        rerender(<App store={storeWith(readView({ threads: [{ ...asked, messages: [...asked.messages, answer] }] }))} />);
        const inline = await within(send).findByRole('button', { name: /Why stop here.*New reply from the agent/ });
        expect(inline).toHaveClass('is-unread');
        expect(within(send).queryByText('The policy says when.')).not.toBeInTheDocument();
        const row = within(screen.getByRole('region', { name: 'Questions on this page' })).getByRole('button', {
            name: /Why stop here/
        });
        expect(row).toHaveClass('is-unread');

        await userEvent.click(inline);
        const dialog = screen.getByRole('dialog', { name: 'Question on src/send.ts:7-8' });
        expect(within(dialog).getByText('The policy says when.')).toBeInTheDocument();
        await waitFor(() => expect(row).not.toHaveClass('is-unread'));
        expect(inline).not.toHaveClass('is-unread');
    });
});

describe('test pages', () => {
    async function openTests(preferences = DEFAULT_PREFERENCES) {
        render(<App store={storeWith(readView({ preferences }))} />);
        await userEvent.click(
            within(screen.getByRole('navigation', { name: 'Read-through' })).getByRole('button', {
                name: /Tests of the send loop/
            })
        );
    }

    it('shows each case as pseudo code at once, by default', async () => {
        await openTests();
        expect(screen.getByLabelText('Pseudo code of retries up to the policy')).toHaveTextContent('send fails twice');
        await userEvent.click(within(piece('gives up')).getByRole('button', { name: 'Title' }));
        expect(screen.queryByLabelText('Pseudo code of gives up')).not.toBeInTheDocument();
        await userEvent.click(within(piece('gives up')).getByRole('button', { name: 'Pseudo code' }));
        expect(screen.getByLabelText('Pseudo code of gives up')).toBeInTheDocument();
    });

    it('starts from the tests setting, switches one entry to real code, and ticks a title alone', async () => {
        await openTests({ ...DEFAULT_PREFERENCES, readthrough: { ...DEFAULT_PREFERENCES.readthrough, tests: 'title' } });
        expect(screen.queryByLabelText(/Pseudo code of/)).not.toBeInTheDocument();
        await userEvent.click(within(piece('gives up')).getByRole('button', { name: 'Real code' }));
        expect(await line(piece('gives up'), 'expect(true)')).toBeInTheDocument();
        expect(piece('retries up to the policy').querySelector('.code-line')).toBeNull();
        await userEvent.click(
            within(piece('retries up to the policy')).getByRole('button', { name: 'retries up to the policy read' })
        );
        expect(posted).toEqual([{ type: 'read.tick', piece: 'test-retries', read: true, how: 'manual' }]);
    });

    it('marks every unread case on the written test pages read from the tests heading, then hides', async () => {
        const policy = page({
            id: 'policy-tests',
            kind: 'tests',
            order: 2,
            pieces: [{ id: 'test-policy', file: 'src/send.test.ts', lines: '1-3' }],
            content: { summary: 'One case.', pieces: [] }
        });
        const coming = page({
            id: 'later-tests',
            kind: 'tests',
            order: 3,
            pieces: [{ id: 'test-later', file: 'src/send.test.ts', lines: '4-6' }]
        });
        const pages = [RETRY, TESTS, policy, coming];
        const { rerender } = render(<App store={storeWith(readView({ pages, ticks: { '1:test-gives-up': tick } }))} />);
        const heading = () => within(within(screen.getByRole('navigation', { name: 'Read-through' })).getByText('TESTS'));
        await userEvent.click(heading().getByRole('button', { name: 'Mark all read' }));
        expect(posted).toEqual([{ type: 'read.mark', pieces: ['test-retries', 'test-policy'] }]);
        const ticks = { '1:test-retries': tick, '1:test-gives-up': tick, '1:test-policy': tick };
        rerender(<App store={storeWith(readView({ pages, ticks }))} />);
        expect(heading().queryByRole('button', { name: 'Mark all read' })).not.toBeInTheDocument();
    });
});

describe('findings under their lines', () => {
    const finding: ItemRecord = {
        id: 'I-1',
        kind: 'issue',
        title: 'A limit of zero retries forever',
        body: 'b',
        confidence: 0.8,
        anchor: { file: 'src/send.ts', side: 'new', start: 8 },
        severity: 'blocker',
        evidence: 'e',
        suggestion: 's',
        likelihood: 2,
        impact: 3,
        draft: 'd',
        round: 1,
        version: 1,
        updatedAt: NOW
    };
    const standard = {
        strength: 'standard' as const,
        model: 'sonnet' as const,
        effort: 'high' as const,
        plans: DEFAULTS.reviewers.plans,
        at: NOW
    };

    it('shows a finding as a card under its line when the Review tab is open', async () => {
        render(<App store={storeWith(readView({ items: [finding], round: { reviewers: standard } }))} />);
        const send = piece('src/send.ts:1-11');
        const card = await within(send).findByRole('button', { name: /A limit of zero retries forever/ });
        expect(card.closest('.code-note')?.previousElementSibling?.textContent).toContain('policy.maxAttempts');
    });

    it('offers the way on to the review on the last page, in place of a Next page that goes nowhere', async () => {
        render(<App store={storeWith(readView({ items: [finding], round: { reviewers: standard } }))} />);
        await userEvent.click(
            within(screen.getByRole('navigation', { name: 'Read-through' })).getByRole('button', { name: /Housekeeping/ })
        );
        expect(screen.queryByRole('button', { name: 'Next page' })).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'On to the review' }));
        expect(
            within(screen.getByRole('navigation', { name: 'Review' })).getByRole('button', { name: /Review/ })
        ).toHaveAttribute('aria-current', 'page');
    });

    it("shows a finding on a whole file under its file's header", async () => {
        const whole = { ...finding, id: 'I-2', title: 'Split the sender', anchor: { file: 'src/send.ts', side: 'new' as const } };
        render(<App store={storeWith(readView({ items: [finding, whole], round: { reviewers: standard } }))} />);
        const card = await within(file('src/send.ts')).findByRole('button', { name: /Split the sender/ });
        expect(card.closest('.piece-file-notes')).toBeInTheDocument();
        expect(card.closest('article')).toBeNull();
    });

    it('opens a finding over the read-through instead of going to the Review tab', async () => {
        render(<App store={storeWith(readView({ items: [finding], round: { reviewers: standard } }))} />);
        await userEvent.click(
            await within(piece('src/send.ts:1-11')).findByRole('button', { name: /A limit of zero retries forever/ })
        );
        const dialog = screen.getByRole('dialog', { name: 'A limit of zero retries forever' });
        expect(within(dialog).getByRole('button', { name: 'Agree' })).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
        expect(piece('src/send.ts:1-11')).toBeInTheDocument();
    });

    it('shows none while the deck of both is unfinished', async () => {
        render(
            <App
                store={storeWith(
                    readView({ items: [finding], round: { reviewers: standard, technique: 'both', publishedAt: NOW } })
                )}
            />
        );
        await userEvent.click(
            within(screen.getByRole('navigation', { name: 'Review' })).getByRole('button', { name: /Read-through/ })
        );
        await line(piece('src/send.ts:1-11'), 'policy.maxAttempts');
        expect(screen.queryByRole('button', { name: /A limit of zero retries forever/ })).not.toBeInTheDocument();
    });

    it('says no AI review was run at none', async () => {
        render(<App store={storeWith(readView())} />);
        await userEvent.click(within(screen.getByRole('navigation', { name: 'Review' })).getByRole('button', { name: /Review/ }));
        expect(screen.getByText(/No AI review was run for this round/)).toBeInTheDocument();
    });
});

describe('starting a round', () => {
    const fresh = { technique: undefined, reviewers: undefined, readthrough: undefined, index: undefined };

    it('offers the deck the first time, and starts the strength at none once the read-through is picked', async () => {
        render(<App store={storeWith(readView({ round: fresh, pages: [] }))} />);
        const card = within(screen.getByRole('region', { name: 'Start the review' }));
        expect(card.getByRole('radio', { name: /Overview deck/ })).toBeChecked();
        expect(card.getByRole('combobox', { name: /Strength/ })).toHaveValue('standard');
        await userEvent.click(card.getByRole('radio', { name: /Line-by-line read-through/ }));
        expect(card.getByRole('combobox', { name: /Strength/ })).toHaveValue('none');
        await userEvent.click(card.getByRole('button', { name: 'Start review' }));
        expect(posted).toEqual([
            {
                type: 'reviewers.start',
                technique: 'readthrough',
                reviewers: { strength: 'none', model: 'sonnet', effort: 'high', plans: DEFAULTS.reviewers.plans }
            }
        ]);
    });

    it('selects the technique chosen last time', () => {
        render(
            <App
                store={storeWith(
                    readView({ round: fresh, pages: [], preferences: { ...DEFAULT_PREFERENCES, technique: 'readthrough' } })
                )}
            />
        );
        const card = within(screen.getByRole('region', { name: 'Start the review' }));
        expect(card.getByRole('radio', { name: /Line-by-line read-through/ })).toBeChecked();
        expect(card.getByRole('combobox', { name: /Strength/ })).toHaveValue('none');
    });

    it('starts agent review only with a review, and keeps Start off while there is none at all', async () => {
        render(<App store={storeWith(readView({ round: fresh, pages: [] }))} />);
        const card = within(screen.getByRole('region', { name: 'Start the review' }));
        await userEvent.click(card.getByRole('radio', { name: /Agent review only/ }));
        expect(card.getByRole('combobox', { name: /Strength/ })).toHaveValue('standard');
        await userEvent.selectOptions(card.getByRole('combobox', { name: /Strength/ }), 'none');
        expect(card.getByRole('button', { name: 'Start review' })).toBeEnabled();
        await userEvent.selectOptions(card.getByRole('combobox', { name: /Plan strength/ }), 'none');
        expect(card.getByRole('button', { name: 'Start review' })).toBeDisabled();
        expect(card.getByText(/Agent review only needs an AI review/)).toBeInTheDocument();
        await userEvent.selectOptions(card.getByRole('combobox', { name: /Strength/ }), 'single');
        await userEvent.click(card.getByRole('button', { name: 'Start review' }));
        expect(posted).toEqual([
            {
                type: 'reviewers.start',
                technique: 'agent',
                reviewers: {
                    strength: 'single',
                    model: 'sonnet',
                    effort: 'high',
                    plans: { ...DEFAULTS.reviewers.plans, strength: 'none' }
                }
            }
        ]);
    });

    it('shows only the Review and Comments tabs for agent review only, opening on the running review', () => {
        const round: Partial<RoundRecord> = {
            ...fresh,
            technique: 'agent',
            reviewers: { strength: 'single', model: 'sonnet', effort: 'high', plans: DEFAULTS.reviewers.plans, at: NOW }
        };
        render(<App store={storeWith(readView({ round, pages: [] }))} />);
        const tabs = within(screen.getByRole('navigation', { name: 'Review' }));
        expect(tabs.getAllByRole('button').map((tab) => tab.textContent)).toEqual([
            expect.stringContaining('Review'),
            expect.stringContaining('Comments')
        ]);
        expect(tabs.getByRole('button', { name: /Review/ })).toHaveAttribute('aria-current', 'page');
        expect(screen.getByText(/The agent's review is still running/)).toBeInTheDocument();
    });
});

describe('handing the comments to an agent', () => {
    it('writes the task file and copies the prompt', async () => {
        const writeText = vi.fn(async () => undefined);
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
        const view = readView();
        render(
            <App
                store={storeWith({
                    ...view,
                    notes: {
                        'N-1': {
                            id: 'N-1',
                            round: 1,
                            anchor: { file: 'src/send.ts', side: 'new', start: 8 },
                            text: 'Clamp it',
                            at: NOW
                        }
                    }
                })}
            />
        );
        await userEvent.click(
            within(screen.getByRole('navigation', { name: 'Review' })).getByRole('button', { name: /Comments/ })
        );
        await userEvent.click(screen.getByRole('button', { name: 'Hand to agent' }));
        expect(posted.at(-1)).toEqual({ type: 'comments.handoff' });
        expect(writeText).toHaveBeenCalledWith('Read it');
        expect(await screen.findByText(/Prompt copied/)).toBeInTheDocument();
    });
});

describe('the code viewer', () => {
    /** The lines of the code window in `box`: each line's number and its code. */
    const windowLines = (box: HTMLElement) =>
        [...box.querySelectorAll('.code-line')].map((row) => [
            row.querySelector('.line-number')?.textContent,
            row.querySelector('.line-code')?.textContent
        ]);

    it('shows what a change replaced on click only, as highlighted code numbered as it was, until Escape', async () => {
        render(<CodeViewer source={SEND_PATCH} format="now" language="typescript" label="send" />);
        fireEvent.mouseEnter(await line(document.body, 'policy.maxAttempts'));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        const dot = screen.getByRole('button', { name: 'What the change at line 8 replaced' });
        await userEvent.click(dot);
        const box = screen.getByRole('dialog', { name: 'Before the change at line 8' });
        expect(box).toHaveFocus();
        expect(windowLines(box)).toEqual([['8', '            if (attempt >= 3) throw error;']]);
        expect(within(box).getByText('throw')).toHaveClass('hljs-keyword');
        // Its code is a window of its own, not in a line of the code it floats over, so selecting it picks none of those.
        expect(box.closest('.code-line')).toBeNull();
        await userEvent.click(dot);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        await userEvent.click(dot);
        await userEvent.keyboard('{Escape}');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(dot).toHaveFocus();
    });

    it('opens a removed-lines marker to the lines removed, highlighted and numbered as they were, until a press outside', async () => {
        render(<CodeViewer source={SEND_PATCH} format="now" language="typescript" label="send" />);
        expect(screen.queryByText(/log\.warn/)).not.toBeInTheDocument();
        const marker = screen.getByRole('button', { name: /1 line removed/ });
        await userEvent.click(marker);
        const box = screen.getByRole('dialog', { name: 'The 1 line removed' });
        expect(marker).toHaveAttribute('aria-expanded', 'true');
        expect(windowLines(box)).toEqual([['10', "        log.warn('retrying');"]]);
        expect(within(box).getByText("'retrying'")).toHaveClass('hljs-string');
        await userEvent.click(box);
        expect(box).toBeInTheDocument();
        await userEvent.click(await line(document.body, 'policy.maxAttempts'));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('marks each change with one dot, on its first line, holding every line the change replaced', async () => {
        const patch = '@@ -1,5 +1,5 @@\n keep\n-one\n-two\n+One\n+Two\n-three\n+Three\n';
        render(<CodeViewer source={patch} format="now" label="change" />);
        expect(
            screen.getAllByRole('button', { name: /What the change at line/ }).map((dot) => dot.getAttribute('aria-label'))
        ).toEqual(['What the change at line 2 replaced', 'What the change at line 4 replaced']);
        await userEvent.click(screen.getByRole('button', { name: 'What the change at line 2 replaced' }));
        expect(windowLines(screen.getByRole('dialog', { name: 'Before the change at line 2' }))).toEqual([
            ['2', 'one'],
            ['3', 'two']
        ]);
    });

    it('picks the whole lines a selection touches with the code selected, leaving a line it only touches the edge of', async () => {
        const picked: LineSelection[] = [];
        const named: string[] = [];
        const { rerender } = render(
            <CodeViewer
                source={SEND_PATCH}
                format="diff"
                label="send"
                onSelect={(selection) => picked.push(selection)}
                onName={(name, modified) => named.push(modified ? `${name}+` : name)}
            />
        );
        const loop = await line(document.body, 'for (let');
        const call = await line(document.body, 'return deliver');
        selectCode(loop, 'for', call, 'deliver(job);');
        selectCode(loop, 'for', await line(document.body, 'try {'), '');
        expect(picked).toEqual([
            {
                side: 'new',
                start: 4,
                end: 6,
                text: 'for (let attempt = 1; ; attempt += 1) {\n        try {\n            return deliver(job);'
            },
            { side: 'new', start: 4, end: 4, text: 'for (let attempt = 1; ; attempt += 1) {' }
        ]);
        // Letting go of a drag over a name selected it rather than searching for it.
        const name = defined([...call.querySelectorAll('.code-name')].find((span) => span.textContent === 'deliver'));
        selectCode(call, 'deliver');
        fireEvent.click(name);
        expect(named).toEqual([]);
        defined(window.getSelection()).removeAllRanges();
        fireEvent.click(name);
        fireEvent.click(name, { metaKey: true });
        expect(named).toEqual(['deliver', 'deliver+']);

        rerender(<CodeViewer source={SEND_PATCH} format="diff" label="send" selection={picked[0]} onSelect={() => undefined} />);
        expect(document.querySelectorAll('.code-line.is-selected')).toHaveLength(3);
    });

    it('moves a drawn caret with the arrow keys and extends the selection with Shift, staying inside the code', () => {
        const picked: LineSelection[] = [];
        render(<CodeViewer source={SEND_PATCH} format="diff" label="send" onSelect={(selection) => picked.push(selection)} />);
        const selection = defined(window.getSelection());
        selection.removeAllRanges();
        const first = defined(document.querySelector('[data-row]'));
        const steps: string[][] = [];
        // jsdom has no `Selection.modify`: stand in for the browser on the first line, and step above it on Up.
        Object.defineProperty(selection, 'modify', {
            configurable: true,
            value: (alter: string, direction: string, granularity: string) => {
                steps.push([alter, direction, granularity]);
                if (granularity === 'line' && direction === 'backward') selection.collapse(document.body, 0);
                else if (alter === 'move') selection.collapse(first, first.childNodes.length);
                else selection.setBaseAndExtent(first, 0, first, first.childNodes.length);
            }
        });
        try {
            const code = screen.getByRole('group', { name: 'send' });
            const caret = defined(document.querySelector('.code-caret'));
            act(() => code.focus());
            expect(caret).not.toBeVisible();
            // The first key puts the caret at the start of the code without moving it.
            fireEvent.keyDown(code, { key: 'ArrowDown' });
            expect(steps).toEqual([]);
            expect(caret).toBeVisible();
            fireEvent.keyDown(code, { key: 'ArrowDown' });
            fireEvent.keyDown(code, { key: 'ArrowUp' });
            expect(first.contains(selection.focusNode)).toBe(true);
            fireEvent.keyDown(code, { key: 'ArrowRight', shiftKey: true, ctrlKey: true });
            fireEvent.keyDown(code, { key: 'Home', shiftKey: true });
            expect(steps).toEqual([
                ['move', 'forward', 'line'],
                ['move', 'backward', 'line'],
                ['extend', 'forward', 'word'],
                ['extend', 'backward', 'lineboundary']
            ]);
            expect(picked[0]).toEqual({ side: 'new', start: 1, end: 1, text: "import { deliver } from './deliver';" });
            act(() => code.blur());
            expect(caret).not.toBeVisible();
        } finally {
            Reflect.deleteProperty(selection, 'modify');
        }
    });
});

describe('the keys', () => {
    /** Lay the first page out as a browser would: its two pieces down an 800px view, the page scrolled to `top`. */
    function layOut(top: number) {
        const main = defined(document.getElementById('main'));
        const set = (element: HTMLElement, sizes: Record<string, number>) => {
            for (const [name, value] of Object.entries(sizes))
                Object.defineProperty(element, name, { value, configurable: true });
        };
        set(main, { clientHeight: 800, scrollHeight: 2400 });
        main.scrollTop = top;
        // As in a browser, the page is its pieces' offset parent while the pull shifts it, and the main area's otherwise.
        const shown = defined(document.querySelector<HTMLElement>('.read-page'));
        const shifted = () => Boolean(shown.style.transform);
        set(shown, { offsetTop: 160 });
        Object.defineProperty(shown, 'offsetParent', { value: main, configurable: true });
        for (const [where, offsetTop, offsetHeight] of [
            ['src/send.ts:1-11', 100, 1000],
            ['src/jobs/email.ts:4', 1116, 300]
        ] as const) {
            set(piece(where), { offsetHeight });
            Object.defineProperties(piece(where), {
                offsetTop: { get: () => offsetTop - (shifted() ? 160 : 0), configurable: true },
                offsetParent: { get: () => (shifted() ? shown : main), configurable: true }
            });
        }
        const scrolled = vi.fn();
        main.scrollTo = scrolled;
        /** Settle the page at `top`, as a smooth scroll ends. */
        return {
            scrolled,
            settle: (at: number) => {
                main.scrollTop = at;
                main.dispatchEvent(new Event('scrollend'));
            }
        };
    }
    const press = (key: string) => fireEvent.keyDown(document.body, { key });
    const fold = (where: string) => within(piece(where)).getByRole('button', { name: `Collapse ${where}` });

    it('turns to the next and previous page with the right and left arrows, as the deck does', () => {
        render(<App store={storeWith(readView())} />);
        press('ArrowRight');
        expect(screen.getByRole('heading', { level: 1, name: 'The helper moved' })).toBeInTheDocument();
        press('ArrowLeft');
        expect(screen.getByRole('heading', { level: 1, name: 'The retry limit is a setting' })).toBeInTheDocument();
        press('ArrowLeft');
        expect(screen.getByRole('heading', { level: 1, name: 'The retry limit is a setting' })).toBeInTheDocument();
        expect(screen.getByText(/page to page/)).toBeInTheDocument();
    });

    it('ticks the piece being read with Space and folds it', () => {
        render(<App store={storeWith(readView())} />);
        layOut(0);
        press(' ');
        expect(posted).toEqual([{ type: 'read.tick', piece: 'send', read: true, how: 'manual' }]);
        expect(fold('src/send.ts:1-11')).toHaveAttribute('aria-expanded', 'false');
        expect(piece('src/send.ts:1-11')).toHaveFocus();
    });

    it('ticks the piece across the middle of the view with Space, though another piece in view has focus', () => {
        render(<App store={storeWith(readView())} />);
        layOut(400);
        act(() => piece('src/jobs/email.ts:4').focus());
        press(' ');
        expect(posted).toEqual([{ type: 'read.tick', piece: 'send', read: true, how: 'manual' }]);
        expect(piece('src/send.ts:1-11')).toHaveFocus();
    });

    it('folds a read piece with Space and opens it again, ticking nothing', () => {
        render(<App store={storeWith(readView({ ticks: { '1:send': tick } }))} />);
        layOut(0);
        press(' ');
        expect(fold('src/send.ts:1-11')).toHaveAttribute('aria-expanded', 'false');
        press(' ');
        expect(fold('src/send.ts:1-11')).toHaveAttribute('aria-expanded', 'true');
        expect(posted).toEqual([]);
    });

    it('leaves Space to a button that has focus', () => {
        render(<App store={storeWith(readView())} />);
        layOut(0);
        fireEvent.keyDown(fold('src/send.ts:1-11'), { key: ' ' });
        expect(posted).toEqual([]);
        expect(fold('src/send.ts:1-11')).toHaveAttribute('aria-expanded', 'true');
    });

    it('goes piece to piece with Page Down, then on to the next page, and back with Page Up', () => {
        render(<App store={storeWith(readView())} />);
        const { scrolled } = layOut(0);
        press('PageDown');
        expect(scrolled).toHaveBeenLastCalledWith({ top: 84, behavior: 'smooth' });
        press('PageDown');
        expect(scrolled).toHaveBeenLastCalledWith({ top: 1100, behavior: 'smooth' });
        expect(piece('src/jobs/email.ts:4')).toHaveFocus();
        press('PageUp');
        expect(scrolled).toHaveBeenLastCalledWith({ top: 84, behavior: 'smooth' });
        expect(piece('src/send.ts:1-11')).toHaveFocus();
        press('PageDown');
        press('PageDown');
        expect(screen.getByRole('heading', { level: 1, name: 'The helper moved' })).toBeInTheDocument();
    });

    it("brings a piece to the top under its file's header, which stays pinned there", () => {
        render(<App store={storeWith(readView())} />);
        const { scrolled } = layOut(0);
        Object.defineProperty(defined(file('src/send.ts').querySelector('.piece-file-head')), 'offsetHeight', { value: 44 });
        press('PageDown');
        expect(scrolled).toHaveBeenLastCalledWith({ top: 40, behavior: 'smooth' });
    });

    it('scrolls a step with the arrow keys, stops at the end of a piece, then pulls through to the next one', () => {
        render(<App store={storeWith(readView())} />);
        const { scrolled, settle } = layOut(0);
        vi.useFakeTimers();
        press('ArrowDown');
        expect(scrolled).toHaveBeenLastCalledWith({ top: 40, behavior: 'smooth' });
        settle(300);
        press('ArrowDown');
        expect(scrolled).toHaveBeenLastCalledWith({ top: 316, behavior: 'smooth' });
        settle(316);
        const shown = defined(document.querySelector<HTMLElement>('.read-page'));
        for (const shift of ['translateY(-12px)', 'translateY(-24px)', 'translateY(-36px)']) {
            press('ArrowDown');
            expect(shown.style.transform).toBe(shift);
            act(() => vi.advanceTimersByTime(150));
        }
        expect(scrolled).toHaveBeenCalledTimes(2);
        press('ArrowDown');
        expect(shown.style.transform).toBe('');
        expect(scrolled).toHaveBeenLastCalledWith({ top: 1100, behavior: 'smooth' });
        expect(piece('src/jobs/email.ts:4')).toHaveFocus();
    });

    it('stops the arrow keys at the start of a piece going up, then pulls back to the end of the one before', () => {
        render(<App store={storeWith(readView())} />);
        const { scrolled, settle } = layOut(1180);
        vi.useFakeTimers();
        press('ArrowUp');
        expect(scrolled).toHaveBeenLastCalledWith({ top: 1140, behavior: 'smooth' });
        settle(1120);
        press('ArrowUp');
        expect(scrolled).toHaveBeenLastCalledWith({ top: 1100, behavior: 'smooth' });
        settle(1100);
        const shown = defined(document.querySelector<HTMLElement>('.read-page'));
        for (const shift of ['translateY(12px)', 'translateY(24px)', 'translateY(36px)']) {
            press('ArrowUp');
            expect(shown.style.transform).toBe(shift);
            act(() => vi.advanceTimersByTime(150));
        }
        expect(scrolled).toHaveBeenCalledTimes(2);
        press('ArrowUp');
        expect(shown.style.transform).toBe('');
        expect(scrolled).toHaveBeenLastCalledWith({ top: 316, behavior: 'smooth' });
        expect(piece('src/send.ts:1-11')).toHaveFocus();
    });

    it('lets go of a pull that stops short a moment after the key is up', () => {
        render(<App store={storeWith(readView())} />);
        layOut(316);
        vi.useFakeTimers();
        const shown = defined(document.querySelector<HTMLElement>('.read-page'));
        press('ArrowDown');
        fireEvent.keyUp(document.body, { key: 'ArrowDown' });
        expect(shown.style.transform).toBe('translateY(-12px)');
        act(() => vi.advanceTimersByTime(400));
        expect(shown.style.transform).toBe('');
    });
});
