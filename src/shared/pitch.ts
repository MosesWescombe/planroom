import { z } from 'zod';

/**
 * The pitch card: one picture that pitches one change to a busy reader, so a senior can decide fast whether to look
 * into it. Every card shares one frame (kind, title, pitch, assessment and ask), holds up to four card blocks, and is
 * drawn in one of four layouts. Too-long text is refused here, never cut off when drawn.
 */

/** The kinds of change a card pitches. The kind sets the card's colour edge and icon, never its layout. */
export const PITCH_KINDS = ['feature', 'refactor', 'tooling', 'fix', 'process'] as const;
export const pitchKind = z.enum(PITCH_KINDS);
export type PitchKind = z.infer<typeof pitchKind>;

/** The four layouts. `brief` is the default. */
export const LAYOUTS = ['brief', 'beforeAfter', 'scorecard', 'banner'] as const;
export const layout = z.enum(LAYOUTS);
export type Layout = z.infer<typeof layout>;

/** The card blocks, a set of their own: the write-up's blocks are built for a scrolling page, not a fixed box. */
export const CARD_BLOCK_TYPES = [
    'stats',
    'beforeAfter',
    'delta',
    'flow',
    'code',
    'options',
    'affects',
    'unknowns',
    'phases'
] as const;
export type CardBlockType = (typeof CARD_BLOCK_TYPES)[number];

/** The most blocks a card holds. */
export const MAX_CARD_BLOCKS = 4;

// ponytail: one limit per field, whatever the layout. Ceiling: a layout with less room than another may still need
// shorter text. Upgrade: add per-layout limits to layoutFit once the drawing tests show where each layout runs out.
/**
 * A line of card text of at most `max` characters, trimmed. Over the limit, the card is refused with the field and its
 * limit named, so the agent shortens it: a drawn card never cuts text off.
 */
function text(max: number) {
    return z
        .string({ error: (issue) => (issue.input === undefined ? 'required' : undefined) })
        .trim()
        .min(1, { error: 'must not be empty' })
        .max(max, {
            error: (issue) =>
                `is ${typeof issue.input === 'string' ? issue.input.length : 'over'} characters, over its limit of ${max}: shorten it`
        });
}

/** The error for a part of the frame the card cannot do without, naming it in plain words when it is missing. */
function missing(what: string) {
    return (issue: { input?: unknown }) => (issue.input === undefined ? `a card needs ${what}` : undefined);
}

/** One side of a before and after: a label, the steps or points, and what it costs or gives. */
const side = z.object({
    /** The side's heading, e.g. "Today · by hand"; the layouts say "Today" and "Proposed" without one. */
    label: text(30).optional(),
    points: z.array(text(80)).min(1).max(4),
    /** The headline result of the side, e.g. `{ value: "~20 min", note: "No record of who deployed which tag" }`. */
    outcome: z.object({ value: text(10), note: text(50) }).optional()
});

/** One side of a delta row: a number for the bar's length and the text shown beside it, e.g. 20 and "20 min". */
const amount = z.object({ amount: z.number().min(0), text: text(10) });

/** One to three headline numbers. */
export const statsBlock = z.object({
    type: z.literal('stats'),
    items: z
        .array(z.object({ value: text(8), label: text(50) }))
        .min(1)
        .max(3)
});

/** Today against the change, side by side. */
export const beforeAfterBlock = z.object({ type: z.literal('beforeAfter'), before: side, after: side });

/** A number that moves: each row a bar for today and one for the change. */
export const deltaBlock = z.object({
    type: z.literal('delta'),
    rows: z
        .array(z.object({ name: text(50), before: amount, after: amount }))
        .min(1)
        .max(2)
});

/** Where the change sits: a chain of steps, the new ones marked. */
export const flowBlock = z.object({
    type: z.literal('flow'),
    steps: z
        .array(z.object({ label: text(20), new: z.boolean().optional() }))
        .min(2)
        .max(5),
    note: text(100).optional()
});

/** The change in a few lines of code. Lines keep their spaces and may be blank. */
export const codeBlock = z.object({
    type: z.literal('code'),
    file: text(60).optional(),
    lines: z
        .array(z.object({ text: z.string().max(70), change: z.enum(['add', 'remove']).optional() }))
        .min(1)
        .max(6)
});

/** Two or three ways to do it, at most one recommended. */
export const optionsBlock = z.object({
    type: z.literal('options'),
    items: z
        .array(z.object({ title: text(40), note: text(70), recommended: z.boolean().optional() }))
        .min(2)
        .max(3)
        .refine((items) => items.filter((item) => item.recommended).length <= 1, {
            message: 'recommend at most one option'
        })
});

/** What the change touches: named groups of repos, services, teams or people. */
export const affectsBlock = z.object({
    type: z.literal('affects'),
    groups: z
        .array(z.object({ label: text(20), items: z.array(text(30)).min(1).max(4) }))
        .min(1)
        .max(3)
});

/** What a spike would answer: the questions nobody can answer yet. */
export const unknownsBlock = z.object({ type: z.literal('unknowns'), items: z.array(text(80)).min(1).max(3) });

/** The rough order and size of the work. */
export const phasesBlock = z.object({
    type: z.literal('phases'),
    items: z
        .array(z.object({ name: text(20), size: text(30) }))
        .min(2)
        .max(4)
});

/** One card block. A type outside the card set is refused by name. */
export const cardBlock = z.discriminatedUnion(
    'type',
    [statsBlock, beforeAfterBlock, deltaBlock, flowBlock, codeBlock, optionsBlock, affectsBlock, unknownsBlock, phasesBlock],
    {
        error: (issue) => {
            const type = (issue.input as { type?: unknown } | undefined)?.type;
            return typeof type === 'string'
                ? `${type} is not a card block; a card takes ${CARD_BLOCK_TYPES.join(', ')}`
                : undefined;
        }
    }
);
export type CardBlock = z.infer<typeof cardBlock>;

/** Impact, effort or risk: a level and a few words on why. */
const rating = z.object({ level: z.enum(['low', 'medium', 'high']), note: text(40) });

/** The decision a card asks for: approve a spike, choose between options, note it, or say yes or no. */
export const ASK_TYPES = ['spike', 'choose', 'fyi', 'yesno'] as const;

/** The card's fields before the layout rules are checked. */
const cardFields = z.object({
    kind: z.enum(PITCH_KINDS, { error: missing('a kind: feature, refactor, tooling, fix or process') }),
    layout: layout.default('brief'),
    title: text(70),
    /** One sentence on what changes and why it matters. */
    pitch: text(200),
    /** Where the change lives, shown small at the top, e.g. "planroom · src/ui". */
    where: text(60).optional(),
    blocks: z
        .array(cardBlock)
        .max(MAX_CARD_BLOCKS, { error: `holds at most ${MAX_CARD_BLOCKS} blocks` })
        .default([]),
    /** One number that makes the case, shown large on a scorecard, e.g. 3 incidents this year. */
    evidence: z.object({ value: text(8), label: text(80) }).optional(),
    assessment: z.object(
        {
            impact: rating,
            effort: rating,
            risk: rating,
            /** Whether the change can be undone, and how. */
            reversible: z.object({ yes: z.boolean(), note: text(40) }).optional()
        },
        { error: missing('an assessment of impact, effort and risk') }
    ),
    ask: z.object({ type: z.enum(ASK_TYPES), text: text(140) }, { error: missing('an ask, the one decision it asks for') })
});

/** What a layout needs from a card, or `ok`. */
export type LayoutFit = { ok: true } | { ok: false; needs: string };

/** A block with its place in `card.blocks`, which a part id such as `blocks[1]` names. */
export interface PlacedBlock {
    block: CardBlock;
    index: number;
}

/**
 * The blocks `layout` shows, in the order it draws them, all from the card's one list: the brief shows them all, the
 * before and after its first before and after block then the first other block, the scorecard the first two, and the
 * banner none. Every layout reads the same list, so switching layouts never drops a block.
 */
export function layoutBlocks(card: Pick<PitchCard, 'blocks'>, layout: Layout): PlacedBlock[] {
    const placed = card.blocks.map((block, index) => ({ block, index }));
    switch (layout) {
        case 'brief':
            return placed;
        case 'beforeAfter': {
            const main = placed.find(({ block }) => block.type === 'beforeAfter');
            const other = placed.find((entry) => entry !== main);
            return [main, other].filter((entry): entry is PlacedBlock => entry !== undefined);
        }
        case 'scorecard':
            return placed.slice(0, 2);
        case 'banner':
            return [];
    }
}

/**
 * Whether `card` has what `layout` needs, or what is missing in plain words, such as "needs a before and after". A
 * layout needs only what it cannot draw without: extra blocks are left out by `layoutBlocks`, not refused. The page
 * greys out a layout that fails, and a card is refused in a layout it cannot fill: a half-filled layout would mislead
 * about the real result.
 */
export function layoutFit(card: Pick<PitchCard, 'blocks' | 'evidence'>, layout: Layout): LayoutFit {
    const count = card.blocks.length;
    const needs = (what: string): LayoutFit => ({ ok: false, needs: what });
    switch (layout) {
        case 'brief':
            return count >= 2 ? { ok: true } : needs(count === 0 ? 'needs two to four blocks' : 'needs one more block');
        case 'beforeAfter':
            return card.blocks.some((block) => block.type === 'beforeAfter') ? { ok: true } : needs('needs a before and after');
        case 'scorecard':
            if (!card.evidence) return needs('needs one evidence number');
            return count > 0 ? { ok: true } : needs('needs at least one block');
        case 'banner':
            return { ok: true };
    }
}

/** A pitch card, refused when its own layout cannot hold it. */
export const pitchCard = cardFields.superRefine((card, context) => {
    const fit = layoutFit(card, card.layout);
    if (!fit.ok) context.addIssue({ code: 'custom', path: ['blocks'], message: `the ${card.layout} layout ${fit.needs}` });
});
export type PitchCard = z.infer<typeof pitchCard>;
export type PitchCardInput = z.input<typeof pitchCard>;

/** Every layout's fit for a card, in layout order: what the page's layout buttons show. */
export function layoutFits(card: Pick<PitchCard, 'blocks' | 'evidence'>): Record<Layout, LayoutFit> {
    return Object.fromEntries(LAYOUTS.map((name) => [name, layoutFit(card, name)])) as Record<Layout, LayoutFit>;
}

/** The plan or ask a card sums up, when the user ticked "Also make a pitch card" as it closed. */
export const pitchSource = z.object({ kind: z.enum(['plan', 'ask']), id: z.string().min(1).max(200) });
export type PitchSource = z.infer<typeof pitchSource>;

/** What a pitch session keeps: the card as it stands, its version, and the plan or ask it came from. */
export const pitchRecord = z.object({
    card: pitchCard,
    /** Bumped each time the card changes, by the agent or by the user picking another layout. */
    version: z.number().int().min(1),
    from: pitchSource.optional()
});
export type PitchRecord = z.infer<typeof pitchRecord>;

/** A box on a drawn card, as fractions of the card's width and height. */
export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** A part of a drawn card a pin can name: its card field (`ask`, `blocks[1]`), its words and where it is. */
export interface CardPart {
    id: string;
    label: string;
    box: Box;
}

/**
 * The part under a point on the card, given as fractions of its width and height: the smallest part whose box holds
 * the point, or none on empty space such as the margin.
 */
export function partAt(parts: readonly CardPart[], point: { x: number; y: number }): CardPart | undefined {
    const under = parts.filter(
        ({ box }) => point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height
    );
    return under.sort((a, b) => a.box.width * a.box.height - b.box.width * b.box.height)[0];
}
