import { mkdirSync, writeFileSync } from 'node:fs';
import type { SatoriNode } from 'satori';
import { beforeAll, describe, expect, it } from 'vitest';
import {
    CARD_BLOCK_TYPES,
    type CardBlock,
    type CardBlockType,
    LAYOUTS,
    type Layout,
    layoutBlocks,
    type PitchCardInput,
    pitchCard
} from '../../shared/pitch.js';
import { mockupCard, testAssets } from '../../test/pitchCards.js';
import { CARD_WIDTH, CardDrawer } from './draw.js';

const meta = { id: 'a-pitch-id-of-a-fairly-long-length-here', date: '2026-12-14' };
let drawer: CardDrawer;

beforeAll(async () => {
    drawer = await CardDrawer.load(testAssets);
});

const PROSE =
    'Measure the slowest deploy step before changing anything, then move the bespoke stack into the same Jenkins ' +
    'pipeline that app and web already use, and log every tag it ships. ';

/** Plain words exactly `length` characters long, with no space at either end. */
function words(length: number): string {
    const text = PROSE.repeat(Math.ceil(length / PROSE.length) + 1).slice(0, length);
    return `${text.slice(0, -1)}${text.endsWith(' ') ? 'x' : text.slice(-1)}`.replace(/^ /, 'x');
}

/** A number-like value exactly `length` characters long, such as `8,888,888`. */
function figure(length: number): string {
    return '8,888,888,888,888'.slice(0, length).replace(/,$/, '8');
}

/** A line of code exactly 70 characters long, indented, as a code block line may be. */
const CODE_LINE = `    app.use(rateLimit({ by: 'apiKey', window: 60_000, burst: 120 }));${'/'.repeat(70)}`.slice(0, 70);

/** Every card block filled to its limits: the most items, each field at its longest. */
const fullBlocks: { [T in CardBlockType]: Extract<CardBlock, { type: T }> } = {
    stats: { type: 'stats', items: [1, 2, 3].map(() => ({ value: figure(8), label: words(50) })) },
    beforeAfter: {
        type: 'beforeAfter',
        before: {
            label: words(30),
            points: [1, 2, 3, 4].map(() => words(80)),
            outcome: { value: figure(10), note: words(50) }
        },
        after: {
            label: words(30),
            points: [1, 2, 3, 4].map(() => words(80)),
            outcome: { value: figure(10), note: words(50) }
        }
    },
    delta: {
        type: 'delta',
        rows: [1, 2].map(() => ({
            name: words(50),
            before: { amount: 20, text: figure(10) },
            after: { amount: 3, text: figure(10) }
        }))
    },
    flow: {
        type: 'flow',
        steps: [1, 2, 3, 4, 5].map((step) => ({ label: words(20), new: step === 3 })),
        note: words(100)
    },
    code: {
        type: 'code',
        file: words(60),
        lines: [1, 2, 3, 4, 5, 6].map((line) => ({
            text: CODE_LINE,
            change: line === 2 ? ('add' as const) : line === 3 ? ('remove' as const) : undefined
        }))
    },
    options: {
        type: 'options',
        items: [1, 2, 3].map((item) => ({ title: words(40), note: words(70), recommended: item === 1 }))
    },
    affects: { type: 'affects', groups: [1, 2, 3].map(() => ({ label: words(20), items: [1, 2, 3, 4].map(() => words(30)) })) },
    unknowns: { type: 'unknowns', items: [1, 2, 3].map(() => words(80)) },
    phases: { type: 'phases', items: [1, 2, 3, 4].map(() => ({ name: words(20), size: words(30) })) }
};

/** A card with every frame field at its longest, holding `blocks` in `layout`. */
function fullCard(layout: Layout, blocks: CardBlock[]): PitchCardInput {
    const rating = (level: 'low' | 'medium' | 'high') => ({ level, note: words(40) });
    return {
        kind: 'process',
        layout,
        title: words(70),
        pitch: words(200),
        where: words(60),
        blocks,
        evidence: { value: figure(8), label: words(80) },
        assessment: {
            impact: rating('high'),
            effort: rating('medium'),
            risk: rating('low'),
            reversible: { yes: false, note: words(40) }
        },
        ask: { type: 'choose', text: words(140) }
    };
}

/** The blocks each layout is tested with for one block type, within what the layout holds. */
function blocksFor(layout: Layout, type: CardBlockType): CardBlock[] {
    const block = fullBlocks[type];
    switch (layout) {
        case 'brief':
            return [block, fullBlocks.unknowns, fullBlocks.stats, fullBlocks.options];
        case 'beforeAfter':
            return type === 'beforeAfter' ? [block] : [fullBlocks.beforeAfter, block];
        case 'scorecard':
            return type === 'stats' ? [block] : [block, fullBlocks.stats];
        case 'banner':
            return [];
    }
}

/** A box's right and bottom edges. */
const right = (node: SatoriNode) => node.left + node.width;
const bottom = (node: SatoriNode) => node.top + node.height;

/**
 * Everything a card lays out that runs past where it should: an element past the card's edges, or an element inside a
 * part of the card that ends outside it. Satori reports elements in document order, so a part's own elements are the
 * run that follows it and starts inside it. Text that cannot wrap, such as a code line, sits in its own span, so a box
 * this wide means text this wide.
 */
function overflows(nodes: readonly SatoriNode[], height: number): string[] {
    const slack = 0.5;
    // An absolutely placed badge, such as a flow step's NEW, may hang a few pixels over its part's edge.
    const hang = 8;
    const name = (node: SatoriNode) => `${node.type}.${String(node.props.className ?? '')}`;
    const problems: string[] = [];
    nodes.forEach((owner, at) => {
        if (owner.left < -slack || right(owner) > CARD_WIDTH + slack || bottom(owner) > height + slack)
            problems.push(`${name(owner)} runs past the card`);
        const id: unknown = owner.props['data-part'];
        if (typeof id !== 'string') return;
        for (const node of nodes.slice(at + 1)) {
            const startsInside =
                node.left >= owner.left - hang &&
                node.left < right(owner) &&
                node.top >= owner.top - hang &&
                node.top < bottom(owner);
            if (!startsInside) break;
            if (right(node) > right(owner) + hang || bottom(node) > bottom(owner) + hang)
                problems.push(`${name(node)} runs out of ${id}`);
        }
    });
    return problems;
}

describe('every layout holds every card block at its limits', () => {
    type Case = { layout: Layout; type: CardBlockType | undefined };
    const cases = LAYOUTS.flatMap((layout): Case[] =>
        layout === 'banner' ? [{ layout, type: undefined }] : CARD_BLOCK_TYPES.map((type) => ({ layout, type }))
    );

    it.each(cases)('$layout with $type at its limits cuts no text off', async ({ layout, type }) => {
        const card = pitchCard.parse(fullCard(layout, type ? blocksFor(layout, type) : []));
        const { nodes, height } = await drawer.layout(card, meta);
        expect(overflows(nodes, height)).toEqual([]);
        // Set PITCH_CARD_OUT to a folder to look at the cards at their limits.
        const out = process.env.PITCH_CARD_OUT;
        if (out) {
            mkdirSync(`${out}/limits`, { recursive: true });
            writeFileSync(`${out}/limits/${layout}-${type ?? 'frame'}.png`, (await drawer.draw(card, meta)).png);
        }
    });

    it('finds text that runs out of its part, so the check above can fail', async () => {
        const card = pitchCard.parse(fullCard('scorecard', [fullBlocks.code]));
        const { nodes, height } = await drawer.layout(card, meta);
        const widened = nodes.map((node) =>
            node.props.className === 'code' ? { ...node, width: node.width + CARD_WIDTH } : node
        );
        expect(overflows(widened, height).length).toBeGreaterThan(0);
    });
});

describe('one card drawn in every layout', () => {
    it('draws in each layout exactly the blocks that layout picks from the shared list', async () => {
        const brief = mockupCard('brief');
        const beforeAfter = (mockupCard('beforeAfter').blocks ?? []).find((block) => block.type === 'beforeAfter');
        const card = pitchCard.parse({
            ...brief,
            blocks: [...(brief.blocks ?? []).slice(0, 3), beforeAfter],
            evidence: { value: '8,506', label: 'lines in app.css' }
        });
        expect(card.blocks).toHaveLength(4);
        for (const layout of LAYOUTS) {
            const { parts } = await drawer.draw({ ...card, layout }, meta);
            const drawn = parts.map((drawnPart) => drawnPart.id).filter((id) => id.startsWith('blocks['));
            const picked = layoutBlocks(card, layout).map(({ index }) => `blocks[${index}]`);
            expect(drawn.sort(), layout).toEqual(picked.sort());
        }
    });
});
