import { describe, expect, it } from 'vitest';
import { NOW } from '../test/fixtures.js';
import { lineIndex } from './readthrough.js';
import {
    byCreation,
    byPosition,
    commentsMarkdown,
    comparePoints,
    DEFAULT_PREFERENCES,
    deriveComments,
    findingsUnlocked,
    hasDeck,
    hasReadthrough,
    type ItemRecord,
    inNoteOrder,
    itemContent,
    placeComment,
    placement,
    type ReviewParts,
    type RoundRecord,
    reviewPreferences,
    roundStage,
    SIGN_OFF_MARKDOWN,
    startingStrength,
    yoursShare
} from './review.js';

const DRAFT = 'one two three four five six seven eight nine ten';

/** A finding of round 1 with the given fields. */
function item(id: string, fields: Partial<ItemRecord> = {}): ItemRecord {
    return {
        id,
        kind: 'question',
        title: `Finding ${id}`,
        body: 'Why?',
        confidence: 0.7,
        anchor: { file: 'src/retry.ts', side: 'new', start: 10 },
        draft: DRAFT,
        round: 1,
        version: 1,
        updatedAt: NOW,
        ...fields
    };
}

function round(fields: Partial<RoundRecord> = {}): RoundRecord {
    return { n: 1, base: 'a', head: 'b', files: [], startedAt: NOW, summary: {}, posts: {}, earlier: {}, ...fields };
}

function parts(fields: Partial<ReviewParts> = {}, roundFields: Partial<RoundRecord> = {}): ReviewParts {
    return {
        review: {
            target: { kind: 'branch', branch: 'feature', base: 'main' },
            title: 'Feature',
            description: '',
            worktree: '.planroom/reviews/branch-feature/worktree',
            rounds: [round(roundFields)]
        },
        slides: {},
        items: {},
        reactions: {},
        takes: {},
        notes: {},
        ...fields
    };
}

describe('how much of a comment is yours', () => {
    it('counts the words a word diff finds new, ignoring punctuation and spacing', () => {
        expect(yoursShare(DRAFT, DRAFT)).toBe(0);
        expect(yoursShare(DRAFT, 'one two three four five alpha beta gamma delta epsilon')).toBe(50);
        expect(yoursShare(DRAFT, 'one two three four five alpha beta gamma delta epsilon zeta eta theta')).toBe(62);
        expect(yoursShare(DRAFT, `${DRAFT.replace(/ /g, '\n\n')}.`)).toBe(0);
        expect(yoursShare(DRAFT, 'something else entirely')).toBe(100);
    });
});

describe('the comments a round posts', () => {
    it('escapes the sign-off, so Markdown reads it as text rather than a bullet', () => {
        expect(SIGN_OFF_MARKDOWN).toBe('\\- Claude');
    });

    it('takes Agree as the draft signed and locked, Reword as your text, and Reject as nothing', () => {
        const comments = deriveComments(
            parts({
                items: {
                    'I-1': item('I-1'),
                    'I-2': item('I-2', { anchor: { file: 'src/a.ts', side: 'new', start: 3 } }),
                    'I-3': item('I-3')
                },
                reactions: {
                    'I-1': { verdict: 'agree', itemVersion: 1, at: NOW },
                    'I-2': {
                        verdict: 'reword',
                        text: 'one two three four five alpha beta gamma delta epsilon',
                        itemVersion: 1,
                        at: NOW
                    },
                    'I-3': { verdict: 'reject', reason: 'handled', itemVersion: 1, at: NOW }
                }
            }),
            1
        );
        expect(comments.map(({ key, source, yours, signed, locked }) => ({ key, source, yours, signed, locked }))).toEqual([
            { key: 'item:I-2', source: 'reword', yours: 50, signed: true, locked: true },
            { key: 'item:I-1', source: 'agree', yours: 0, signed: true, locked: true }
        ]);
        expect(comments[1]?.body).toBe(`${DRAFT}\n\n${SIGN_OFF_MARKDOWN}`);
    });

    it('lets the sign-off come off above 50%, and never signs a comment you wrote', () => {
        const rewording = 'one two three four five alpha beta gamma delta epsilon zeta eta theta';
        const state = parts({
            items: { 'I-1': item('I-1') },
            reactions: { 'I-1': { verdict: 'reword', text: rewording, unsigned: true, itemVersion: 1, at: NOW } },
            notes: {
                'N-1': { id: 'N-1', round: 1, anchor: { file: 'src/retry.ts', side: 'new', start: 12 }, text: 'Mine', at: NOW }
            }
        });
        const [reworded, note] = deriveComments(state, 1);
        expect(reworded).toMatchObject({ yours: 62, locked: false, signed: false, body: rewording });
        expect(note).toMatchObject({ key: 'note:N-1', yours: null, signed: false, body: 'Mine' });
    });

    it('makes a blocker a task by default, and puts the summary last unless it was deleted', () => {
        const state = parts(
            {
                items: { 'I-1': item('I-1', { kind: 'issue', severity: 'blocker' }) },
                reactions: { 'I-1': { verdict: 'agree', itemVersion: 1, at: NOW } }
            },
            { summary: { draft: 'Looks good.', task: false } }
        );
        const comments = deriveComments(state, 1);
        expect(comments.map(({ key, task }) => ({ key, task }))).toEqual([
            { key: 'item:I-1', task: true },
            { key: 'summary', task: false }
        ]);
        expect(comments[1]).toMatchObject({ body: `Looks good.\n\n${SIGN_OFF_MARKDOWN}`, locked: true });
        expect(comments[1]?.anchor).toBeUndefined();
        const deleted = parts(
            { items: state.items, reactions: state.reactions },
            { summary: { draft: 'Looks good.', deleted: true } }
        );
        expect(deriveComments(deleted, 1).map((comment) => comment.key)).toEqual(['item:I-1']);
    });

    it('posts an agreed manual test card on the pull request as a whole, after the line comments and before the summary', () => {
        const state = parts(
            {
                items: {
                    'I-1': item('I-1'),
                    'I-2': item('I-2', { kind: 'manual', dimension: 'tests', anchor: undefined, draft: '1. Open the page.' })
                },
                reactions: {
                    'I-1': { verdict: 'agree', itemVersion: 1, at: NOW },
                    'I-2': { verdict: 'agree', itemVersion: 1, at: NOW }
                }
            },
            { summary: { draft: 'Looks good.' } }
        );
        const comments = deriveComments(state, 1);
        expect(comments.map((comment) => comment.key)).toEqual(['item:I-1', 'item:I-2', 'summary']);
        expect(comments[1]).toMatchObject({ source: 'agree', body: `1. Open the page.\n\n${SIGN_OFF_MARKDOWN}` });
        expect(comments[1]?.anchor).toBeUndefined();
        expect(comments[1]?.placed).toBeUndefined();
    });

    it("places a range on Bitbucket's last line and a line off its diff on the file, and leaves both as they are where any line takes a comment", () => {
        const hunk = { oldStart: 9, oldCount: 3, newStart: 9, newCount: 3 };
        const index = lineIndex.parse({
            files: [
                { path: 'src/retry.ts', hunks: [hunk], shown: [{ ...hunk, oldStart: 6, oldCount: 9, newStart: 6, newCount: 9 }] }
            ],
            repeats: [],
            moves: []
        });
        const range = { file: 'src/retry.ts', side: 'new' as const, start: 9, end: 11 };
        const off = { file: 'src/retry.ts', side: 'new' as const, start: 40 };
        expect(placement(index, range, undefined)).toEqual({ placed: range, opening: 'Lines 9-11:\n\n' });
        expect(placement(index, off, ['x'])).toEqual({
            placed: { file: 'src/retry.ts', side: 'new' },
            opening: 'On line 40:\n\n```\nx\n```\n\n'
        });
        expect(placement(index, range, undefined, true)).toEqual({ placed: range, opening: '' });
        expect(placement(index, off, ['x'], true)).toEqual({ placed: off, opening: '' });
    });

    it('places a comment and builds its body the way Review posts it, signed or not', () => {
        const hunk = { oldStart: 9, oldCount: 3, newStart: 9, newCount: 3 };
        const index = lineIndex.parse({
            files: [{ path: 'src/retry.ts', hunks: [hunk], shown: [hunk] }],
            repeats: [],
            moves: []
        });
        const range = { file: 'src/retry.ts', side: 'new' as const, start: 9, end: 11 };
        expect(placeComment(index, range, undefined, 'Why.', { signed: true })).toEqual({
            placed: range,
            body: `Lines 9-11:\n\nWhy.\n\n${SIGN_OFF_MARKDOWN}`
        });
        expect(placeComment(index, range, undefined, 'Why.', { signed: false, anyLine: true })).toEqual({
            placed: range,
            body: 'Why.'
        });
        expect(placeComment(index, undefined, undefined, 'On the PR.', { signed: false })).toEqual({ body: 'On the PR.' });
    });

    it('orders comments by file, then line, then key, with one on no lines last', () => {
        const at = (key: string, file?: string, start?: number) => ({
            key,
            ...(file ? { anchor: { file, side: 'new' as const, ...(start ? { start } : {}) } } : {})
        });
        const sorted = [at('z'), at('b', 'src/b.ts', 2), at('a2', 'src/a.ts', 9), at('a1', 'src/a.ts', 9), at('f', 'src/a.ts')]
            .sort(byPosition)
            .map((comment) => comment.key);
        expect(sorted).toEqual(['f', 'a1', 'a2', 'b', 'z']);
    });

    it('copies as Markdown under where each comment sits', () => {
        const state = parts({
            items: { 'I-1': item('I-1') },
            reactions: { 'I-1': { verdict: 'agree', itemVersion: 1, at: NOW } }
        });
        expect(commentsMarkdown('Feature', deriveComments(state, 1))).toBe(
            `## Review: Feature\n\n### src/retry.ts:10\n\n${DRAFT}\n\n${SIGN_OFF_MARKDOWN}\n`
        );
    });
});

describe('a finding as the agent sends it', () => {
    const manual = {
        id: 'I-9',
        kind: 'manual',
        title: 'Manual tests to check',
        body: 'Checks worth doing once.',
        dimension: 'tests',
        confidence: 0.7,
        draft: '1. Open the page.'
    };

    it('takes a manual test card with no anchor and refuses one with an anchor or another dimension', () => {
        expect(itemContent.safeParse(manual).success).toBe(true);
        const anchored = itemContent.safeParse({ ...manual, anchor: { file: 'src/retry.ts', side: 'new', start: 1 } });
        expect(anchored.error?.issues).toEqual([
            expect.objectContaining({
                path: ['anchor'],
                message: 'a manual test card is about the whole change, so it has no anchor'
            })
        ]);
        const other = itemContent.safeParse({ ...manual, dimension: 'correctness' });
        expect(other.error?.issues).toEqual([expect.objectContaining({ path: ['dimension'] })]);
    });
});

describe('creation order', () => {
    it('sorts oldest first, ties by key in number order, and anything with no time last', () => {
        const records = [
            { key: 'summary' },
            { key: 'item:I-10', createdAt: '2026-12-02T10:00:00.000Z' },
            { key: 'item:I-2', createdAt: '2026-12-02T10:00:00.000Z' },
            { key: 'note:N-1', createdAt: '2026-12-01T09:00:00.000Z' }
        ];
        expect(records.sort(byCreation).map((record) => record.key)).toEqual(['note:N-1', 'item:I-2', 'item:I-10', 'summary']);
    });
});

describe('note order', () => {
    it('puts comments of your own in the order they were first written, by id in number order', () => {
        const note = (id: string) => ({ id, round: 1, text: id, at: NOW });
        expect(inNoteOrder([note('N-10'), note('N-2'), note('N-1')]).map((each) => each.id)).toEqual(['N-1', 'N-2', 'N-10']);
    });
});

describe('where a round stands', () => {
    it('moves from building through the walkthrough and triage to the preview and posted', () => {
        expect(roundStage({ slides: {} }, round())).toBe('building');
        expect(roundStage({ slides: {} }, round({ publishedAt: NOW }))).toBe('walkthrough');
        expect(roundStage({ slides: {} }, round({ publishedAt: NOW, walkthrough: { how: 'skipped', at: NOW } }))).toBe('triage');
        expect(
            roundStage({ slides: {} }, round({ publishedAt: NOW, walkthrough: { how: 'finished', at: NOW }, previewing: true }))
        ).toBe('preview');
        expect(roundStage({ slides: {} }, round({ postedAt: NOW }))).toBe('posted');
        expect(roundStage({ slides: {} }, round({ n: 2 }))).toBe('next-round');
    });

    it('triages agent review only once the round starts, with no deck or read-through to wait for', () => {
        const started: Partial<RoundRecord> = {
            technique: 'agent',
            reviewers: {
                strength: 'single',
                model: 'sonnet',
                effort: 'high',
                plans: DEFAULT_PREFERENCES.reviewers.plans,
                at: NOW
            }
        };
        expect(roundStage({ slides: {} }, round({ technique: 'agent' }))).toBe('building');
        expect(roundStage({ slides: {} }, round(started))).toBe('triage');
        expect(roundStage({ slides: {} }, round({ ...started, n: 2 }))).toBe('triage');
        expect(findingsUnlocked(round(started))).toBe(true);
        expect(hasDeck('agent')).toBe(false);
        expect(hasReadthrough('agent')).toBe(false);
    });
});

describe('pros and cons', () => {
    it('marks the points both lists share and the ones only one has', () => {
        expect(comparePoints(['adds a retry', 'faster'], ['Adds a retry on timeout', 'more code'])).toEqual({
            mine: [true, false],
            agents: [true, false]
        });
    });
});

describe('preferences', () => {
    it('defaults every take and view on at a normal density, the deck, no strength chosen yet and the read-through settings, and fills what an older file lacks', () => {
        expect(DEFAULT_PREFERENCES).toEqual({
            takes: { predict: true, prosCons: true, risk: true, check: true },
            density: 'normal',
            reviewers: { model: 'sonnet', effort: 'high', plans: { strength: 'standard', model: 'sonnet', effort: 'high' } },
            views: { pins: true, diff: true, charts: true, heatmap: true, matrix: true, context: true },
            technique: 'deck',
            readthrough: { view: 'auto', tests: 'pseudo', autoTick: true, markdown: true, files: 'step', folders: true }
        });
        expect(reviewPreferences.parse({ takes: { risk: false } }).takes).toEqual({
            predict: true,
            prosCons: true,
            risk: false,
            check: true
        });
        expect(reviewPreferences.parse({ reviewers: { strength: 'single' } }).reviewers).toEqual({
            strength: 'single',
            model: 'sonnet',
            effort: 'high',
            plans: { strength: 'standard', model: 'sonnet', effort: 'high' }
        });
        expect(reviewPreferences.parse({ readthrough: { autoTick: false } }).readthrough).toEqual({
            view: 'auto',
            tests: 'pseudo',
            autoTick: false,
            markdown: true,
            files: 'step',
            folders: true
        });
    });

    it('starts the strength at none with a read-through and standard for the deck alone, until the reviewer picks one', () => {
        expect(startingStrength({}, 'deck')).toBe('standard');
        expect(startingStrength({}, 'readthrough')).toBe('none');
        expect(startingStrength({}, 'both')).toBe('none');
        expect(startingStrength({ strength: 'thorough' }, 'readthrough')).toBe('thorough');
    });

    it('starts agent review only at standard over a last choice of none, since it needs a review', () => {
        expect(startingStrength({}, 'agent')).toBe('standard');
        expect(startingStrength({ strength: 'none' }, 'agent')).toBe('standard');
        expect(startingStrength({ strength: 'thorough' }, 'agent')).toBe('thorough');
    });
});
