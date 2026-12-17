import { z } from 'zod';
import { blockCatalog } from './blockCatalog.js';
import { type BlockType, blockConfigSchemas, blockTypes, FLOW_MAX_EMPHASIS, REVIEW_BLOCK_TYPES } from './blocks.js';
import { CARD_BLOCK_TYPES, cardBlock, LAYOUTS, pitchCard } from './pitch.js';
import { exampleCard, layoutGuide, pitchCatalog } from './pitchCatalog.js';
import type { SessionKind } from './state.js';

/** Where each generated reference lives, relative to the repo root, and how to write it. */
export const BLOCKS_DOCS: readonly { path: string; render: () => string }[] = [
    { path: 'skills/planroom/references/blocks.md', render: () => renderBlocksDoc('plan') },
    { path: 'skills/planroom-ask/references/blocks.md', render: () => renderBlocksDoc('ask') },
    { path: 'skills/planroom-review/references/blocks.md', render: () => renderBlocksDoc('review') },
    { path: 'skills/planroom-pitch/references/card-blocks.md', render: () => renderCardBlocksDoc() }
];

/** The block types a session kind takes: every type in a review, all but the review-only ones elsewhere. */
export function blockTypesFor(kind: SessionKind): BlockType[] {
    return kind === 'review' ? blockTypes : blockTypes.filter((type) => !REVIEW_BLOCK_TYPES.has(type));
}

/** How blocks are placed: in a write-up section, or on a review's slide. */
function placement(kind: SessionKind): string[] {
    if (kind !== 'review')
        return [
            'Every block is sent as `{ "type": "doc.block.upsert", "block": { "id", "type", "config", "caption"?, "refs"?, "technical"? } }` and placed',
            'in the write-up by a section that lists its id: `{ "type": "doc.section.upsert", "section": { "id", "title", "order", "blocks": [ids] } }`.',
            "Send a block before, or in the same batch as, the section that lists it. A block in a question's `context.blocks` or a `comment.reply`'s `blocks` has no `id`.",
            '',
            "- An entry in a section's `blocks` can be a list of two or three ids instead of one: those blocks sit side by side as columns, and",
            '  stack on a narrow screen. `"blocks": ["how-text", ["how-before", "how-after"], "how-seq"]` puts two diagrams next to each other.'
        ];
    return [
        'Every block is sent as `{ "type": "doc.block.upsert", "block": { "id", "type", "config", "caption"?, "technical"? } }` and placed on a slide',
        'that lists its id: `{ "type": "slide.upsert", "slide": { "id", "chapter", "order", "title", "blocks": [ids] } }`.',
        "Send a block before, or in the same batch as, the slide that lists it. A block in a `comment.reply`'s `blocks` has no `id`.",
        '',
        "- An entry in a slide's `blocks` can be a list of two or three ids instead of one: those blocks sit side by side as columns, and",
        '  stack on a narrow screen. `"blocks": ["how-text", ["how-before", "how-after"]]` puts two diagrams next to each other.',
        '- A block on a published slide can change at any time: re-send it, and its slide shows as changed until the reviewer sees it.',
        "  A your-take card that changes asks the reviewer again. A block on an earlier round's slide is fixed: re-sending it is refused."
    ];
}

/** A schema as compact JSON Schema of what the agent sends, without the `$schema` key. */
function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
    const { $schema: _ignored, ...json } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<
        string,
        unknown
    >;
    return json;
}

/** A block type's config schema as compact JSON Schema. */
function schemaOf(type: (typeof blockTypes)[number]): string {
    return JSON.stringify(jsonSchemaOf(blockConfigSchemas[type]));
}

/**
 * Which diagram fits which shape of content, so a flow is not the default. Flow comes last: it is for a graph with
 * real branches and joins, once no other shape fits.
 */
const DIAGRAM_PICKER = [
    '## Pick a diagram by its shape',
    '',
    'Look at the shape of what you are showing, then take the first row that fits. Use `flow` only when nothing above it does.',
    '',
    '| The content is | Use |',
    '| --- | --- |',
    '| Checks run in order, where the first match decides (guard clauses, if / else-if, which status shows) | `rules` |',
    '| One straight chain of steps, where the data after each step matters | `pipeline` |',
    '| One thing, what uses it and what it uses (imports, callers, a shared helper) | `hub` |',
    '| What a person sees and clicks, screen by screen | `journey` |',
    '| Who calls whom, in order | `sequence` |',
    '| Components inside boundaries | `architecture` |',
    '| States something moves between | `state` |',
    '| A path where the order the code runs in is the point | `stepThrough` |',
    '| Before and after | `compare` |',
    '| A graph with real branches and joins | `flow` |',
    '',
    `- Never draw a \`flow\` of one or two boxes: write a \`text\` or \`callout\` block instead. Highlight at most ${FLOW_MAX_EMPHASIS} boxes with`,
    '  `emphasis`, the part the decision hinges on. `planroom_emit` refuses a batch that breaks either rule.',
    ''
];

/**
 * The block catalog as the agent reads it: what each type is for, a config that
 * renders, and the exact config schema, all generated from the same zod schemas the
 * server validates with, so the reference cannot drift from the contract.
 */
export function renderBlocksDoc(kind: SessionKind): string {
    const types = blockTypesFor(kind);
    const lines = [
        '<!-- Generated by `pnpm generate:blocks-doc` from src/shared/blocks.ts and blockCatalog.ts. Do not edit by hand. -->',
        '',
        '# Planroom block catalog',
        '',
        ...placement(kind),
        ...(kind === 'review' ? [] : ['- `refs` are the question ids the block came from (`["Q-12"]`); the page links them.']),
        '- `technical: true` folds the block behind a "Technical detail" toggle, its caption as the label: for code, schemas and internals',
        '  a non-technical reader can skip. Explain the point in plain words in a block that is not folded.',
        `- Text in any config is shown as text. Never send HTML: it is displayed literally${kind === 'review' ? ', except in an `html` block' : ''}.`,
        '- Diagrams take nodes and edges only; the page lays them out. Chart colours come from the page, never from you.',
        '- A config that fails its schema is still stored and shown as an error card, and `planroom_emit` lists it in `blockProblems`',
        "  with each field path. Fix it in place: re-send a write-up block with the same `id`, a question's context with `question.upsert`,",
        '  and a reply\'s blocks with `{ "type": "comment.edit", "messageId": "C-1.2", "blocks": [...] }`, the message id `blockProblems` names.',
        '',
        ...DIAGRAM_PICKER,
        '## Contents',
        '',
        ...types.map((type) => `- [\`${type}\`](#${type.toLowerCase()}): ${blockCatalog[type].title}`),
        ''
    ];
    for (const type of types) {
        const entry = blockCatalog[type];
        lines.push(`## ${type}`, '', `**${entry.title}.** ${entry.use}`, '');
        if (entry.notes?.length) lines.push(...entry.notes.map((note) => `- ${note}`), '');
        lines.push(
            'Example config:',
            '',
            '```json',
            JSON.stringify(entry.example, null, 2),
            '```',
            '',
            'Config schema:',
            '',
            '```json',
            schemaOf(type),
            '```',
            ''
        );
    }
    return `${lines.join('\n').trimEnd()}\n`;
}

/** A card block type's schema as compact JSON Schema. */
function cardSchemaOf(type: (typeof CARD_BLOCK_TYPES)[number]): string {
    const option = cardBlock.options.find((block) => block.shape.type.value === type);
    if (!option) throw new Error(`no card block schema for ${type}`);
    return JSON.stringify(jsonSchemaOf(option));
}

/** The card's frame as compact JSON Schema: every field but the blocks, which have their own sections. */
function frameSchema(): string {
    const json = jsonSchemaOf(pitchCard);
    const { blocks: _blocks, ...properties } = json.properties as Record<string, unknown>;
    return JSON.stringify({ ...json, properties });
}

/**
 * The pitch card reference as the agent reads it: the frame, when to pick each layout, a whole card, and each card
 * block with an example and its exact schema, generated from the schemas the server validates cards with.
 */
export function renderCardBlocksDoc(): string {
    const lines = [
        '<!-- Generated by `pnpm generate:blocks-doc` from src/shared/pitch.ts and pitchCatalog.ts. Do not edit by hand. -->',
        '',
        '# Pitch card blocks',
        '',
        'A card is sent whole: as the `card` of `planroom_pitch`, or later as `{ "type": "card.upsert", "card": { ... } }`.',
        'Every card has one frame: `kind`, `title`, `pitch`, `assessment` and `ask`, plus `where` and `evidence` when they help.',
        'Its middle holds up to four card blocks from this page. Write-up blocks are refused by type.',
        '',
        '- Every text field has a length limit, in the schemas below. A card over a limit is refused with the field and its',
        '  limit named: shorten the text. A drawn card never cuts text off.',
        "- Every layout shows blocks from the card's one list, as the Holds column says, so switching layouts never drops a",
        '  block. A card is refused only in a layout that lacks what it needs, such as a before and after or an evidence',
        '  number. Other layouts the card cannot fill are greyed out on the page with the same words, and the user can ask',
        '  you to fill one.',
        '- Text is plain text. Markdown and HTML are shown literally.',
        '',
        '## Layouts',
        '',
        '| Layout | Pick it | Holds |',
        '| --- | --- | --- |',
        ...LAYOUTS.map((name) => `| \`${name}\` | ${layoutGuide[name].pick} | ${layoutGuide[name].holds} |`),
        '',
        'The kind of change never picks the layout: pick the one that makes the case fastest.',
        '',
        '## A whole card',
        '',
        '```json',
        JSON.stringify(exampleCard, null, 2),
        '```',
        '',
        'Frame schema, every field but `blocks`:',
        '',
        '```json',
        frameSchema(),
        '```',
        '',
        '## Contents',
        '',
        ...CARD_BLOCK_TYPES.map((type) => `- [\`${type}\`](#${type.toLowerCase()}): ${pitchCatalog[type].title}`),
        ''
    ];
    for (const type of CARD_BLOCK_TYPES) {
        const entry = pitchCatalog[type];
        lines.push(`## ${type}`, '', `**${entry.title}.** ${entry.use}`, '');
        if (entry.notes?.length) lines.push(...entry.notes.map((note) => `- ${note}`), '');
        lines.push(
            'Example block:',
            '',
            '```json',
            JSON.stringify(entry.example, null, 2),
            '```',
            '',
            'Block schema:',
            '',
            '```json',
            cardSchemaOf(type),
            '```',
            ''
        );
    }
    return `${lines.join('\n').trimEnd()}\n`;
}
