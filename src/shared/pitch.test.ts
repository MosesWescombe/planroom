import { describe, expect, it } from 'vitest';
import { toIssues } from './issues.js';
import {
    type CardBlock,
    LAYOUTS,
    type Layout,
    layoutBlocks,
    layoutFit,
    layoutFits,
    type PitchCardInput,
    pitchCard
} from './pitch.js';

const stats: CardBlock = { type: 'stats', items: [{ value: '8,506', label: 'lines in one global stylesheet' }] };
const unknowns: CardBlock = { type: 'unknowns', items: ['Do any tests depend on global class names?'] };
const beforeAfter: CardBlock = {
    type: 'beforeAfter',
    before: { label: 'Today · by hand', points: ['SSH to the swarm manager'], outcome: { value: '~20 min', note: 'No record' } },
    after: { points: ['Pick bespoke in the pipeline'] }
};

/** A card with the whole frame and the given blocks, in the default layout unless one is given. */
function card(blocks: CardBlock[], extra: Partial<PitchCardInput> = {}): PitchCardInput {
    return {
        kind: 'refactor',
        title: 'Split the 8,500-line app.css into per-component styles',
        pitch: 'Moving each component’s rules next to it makes UI changes safer.',
        blocks,
        assessment: {
            impact: { level: 'medium', note: 'Faster, safer UI work' },
            effort: { level: 'medium', note: 'About 6 small PRs' },
            risk: { level: 'low', note: 'One folder at a time' }
        },
        ask: { type: 'spike', text: 'Approve a 1-day spike that moves the review/ folder.' },
        ...extra
    };
}

/** The problems a card is refused with, as `path: message`. */
function problems(input: unknown): string[] {
    const parsed = pitchCard.safeParse(input);
    return parsed.success ? [] : toIssues(parsed.error).map((issue) => `${issue.path}: ${issue.message}`);
}

describe('the card frame', () => {
    it('accepts a card with a kind, title, pitch, assessment and ask, in the brief layout by default', () => {
        const parsed = pitchCard.parse(card([stats, unknowns]));
        expect(parsed.layout).toBe('brief');
        expect(parsed.kind).toBe('refactor');
    });

    it('refuses a card with no ask, naming the missing ask', () => {
        const { ask: _ask, ...noAsk } = card([stats, unknowns]);
        expect(problems(noAsk)).toEqual(['ask: a card needs an ask, the one decision it asks for']);
    });

    it('names each missing part of the frame', () => {
        expect(problems({ blocks: [] })).toEqual(
            expect.arrayContaining([
                'kind: a card needs a kind: feature, refactor, tooling, fix or process',
                'title: required',
                'pitch: required',
                'assessment: a card needs an assessment of impact, effort and risk'
            ])
        );
    });

    it('lets the agent pick the layout whatever the kind', () => {
        expect(problems(card([stats, unknowns], { layout: 'brief' }))).toEqual([]);
        expect(problems(card([beforeAfter], { layout: 'beforeAfter' }))).toEqual([]);
    });
});

describe('the limits on text', () => {
    it('refuses a title over 70 characters, naming the title and its limit', () => {
        expect(problems(card([stats, unknowns], { title: 'x'.repeat(71) }))).toEqual([
            'title: is 71 characters, over its limit of 70: shorten it'
        ]);
    });

    it('takes every field at its limit', () => {
        expect(problems(card([stats, unknowns], { title: 'x'.repeat(70), pitch: 'y'.repeat(200) }))).toEqual([]);
    });

    it('names the limit of a field inside a block', () => {
        const long: CardBlock = { type: 'unknowns', items: ['?'.repeat(81)] };
        expect(problems(card([stats, long]))).toEqual(['blocks[1].items[0]: is 81 characters, over its limit of 80: shorten it']);
    });
});

describe('the card blocks', () => {
    it('accepts blocks from the card set', () => {
        expect(problems(card([stats, unknowns]))).toEqual([]);
    });

    it('refuses a write-up block, naming its type', () => {
        const riskMatrix = { type: 'riskMatrix', risks: [] };
        expect(problems({ ...card([]), blocks: [stats, riskMatrix] })).toEqual([
            'blocks[1].type: riskMatrix is not a card block; a card takes stats, beforeAfter, delta, flow, code, options, affects, unknowns, phases'
        ]);
    });

    it('refuses more than four blocks', () => {
        expect(problems(card([stats, unknowns, stats, unknowns, stats]))).toEqual(['blocks: holds at most 4 blocks']);
    });

    it('refuses options with two recommended', () => {
        const options: CardBlock = {
            type: 'options',
            items: [
                { title: 'Token bucket in Redis', note: 'Shared across instances', recommended: true },
                { title: 'Gateway plugin', note: 'No code', recommended: true }
            ]
        };
        expect(problems(card([stats, options]))).toEqual(['blocks[1].items: recommend at most one option']);
    });
});

describe('the layouts', () => {
    const evidence = { value: '3', label: 'incidents this year traced to one caller' };

    it.each<[Layout, CardBlock[], string]>([
        ['brief', [], 'needs two to four blocks'],
        ['brief', [stats], 'needs one more block'],
        ['beforeAfter', [stats], 'needs a before and after']
    ])('refuses a %s card that cannot fill it', (layout, blocks, needs) => {
        expect(problems(card(blocks, { layout }))).toEqual([`blocks: the ${layout} layout ${needs}`]);
    });

    it.each<[Layout, CardBlock[]]>([
        ['brief', [stats, unknowns]],
        ['brief', [stats, unknowns, beforeAfter, stats]],
        ['beforeAfter', [beforeAfter]],
        ['beforeAfter', [beforeAfter, unknowns]],
        ['beforeAfter', [stats, beforeAfter, unknowns, beforeAfter]],
        ['banner', []],
        ['banner', [stats, beforeAfter]]
    ])('accepts a %s card that fills it', (layout, blocks) => {
        expect(problems(card(blocks, { layout }))).toEqual([]);
    });

    it('needs one evidence number and a block for a scorecard, and takes more blocks than it shows', () => {
        expect(problems(card([stats], { layout: 'scorecard' }))).toEqual([
            'blocks: the scorecard layout needs one evidence number'
        ]);
        expect(problems(card([], { layout: 'scorecard', evidence }))).toEqual([
            'blocks: the scorecard layout needs at least one block'
        ]);
        expect(problems(card([stats, unknowns, stats], { layout: 'scorecard', evidence }))).toEqual([]);
    });

    it('reports every layout a card can and cannot fill', () => {
        const parsed = pitchCard.parse(card([stats, unknowns]));
        expect(layoutFits(parsed)).toEqual({
            brief: { ok: true },
            beforeAfter: { ok: false, needs: 'needs a before and after' },
            scorecard: { ok: false, needs: 'needs one evidence number' },
            banner: { ok: true }
        });
        expect(Object.keys(layoutFits(parsed))).toEqual([...LAYOUTS]);
    });

    it('lets a card written for every layout fill all four', () => {
        const parsed = pitchCard.parse(card([stats, beforeAfter, unknowns], { evidence }));
        expect(Object.values(layoutFits(parsed)).every((fit) => fit.ok)).toBe(true);
    });

    it('picks the blocks each layout shows from the one list, keeping their places', () => {
        const blocks = { blocks: [stats, unknowns, beforeAfter, stats] };
        const shown = (layout: Layout) => layoutBlocks(blocks, layout).map(({ index }) => index);
        expect(shown('brief')).toEqual([0, 1, 2, 3]);
        expect(shown('beforeAfter')).toEqual([2, 0]);
        expect(shown('scorecard')).toEqual([0, 1]);
        expect(shown('banner')).toEqual([]);
        expect(layoutBlocks({ blocks: [beforeAfter] }, 'beforeAfter').map(({ index }) => index)).toEqual([0]);
    });

    it('passes a brief card with three blocks', () => {
        expect(layoutFit({ blocks: [stats, unknowns, beforeAfter] }, 'brief')).toEqual({ ok: true });
    });
});
