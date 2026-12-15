import type { CatalogEntry } from './blockCatalog.js';
import type { CardBlockType, Layout, PitchCardInput } from './pitch.js';

/**
 * The card block catalog: what each card block is for and a block that draws, taken from the block sheet in
 * `docs/pitch-cards/`. Every example must parse as a card block.
 */
export const pitchCatalog: Record<CardBlockType, CatalogEntry> = {
    stats: {
        title: 'Stats',
        use: 'One to three headline numbers that make the case on sight.',
        notes: ['`value` is short (8 characters), e.g. "8,506" or "~20 min"; `label` says what it counts.'],
        example: {
            type: 'stats',
            items: [
                { value: '8,506', label: 'lines in one global stylesheet' },
                { value: '56', label: 'components share it' },
                { value: '0', label: 'new dependencies (Vite has CSS modules)' }
            ]
        }
    },
    beforeAfter: {
        title: 'Before and after',
        use: 'Today against the change: how people work now and how they would. The beforeAfter layout is built around one.',
        notes: [
            'Each side has up to four `points`: steps in order in the beforeAfter layout, bullets in the brief.',
            '`label` heads a side, e.g. "Today · by hand"; without one the card says "Today" and "Proposed".',
            "`outcome` is the side's headline result: a short `value` and a `note` on what it means."
        ],
        example: {
            type: 'beforeAfter',
            before: {
                label: 'Today · by hand',
                points: [
                    'SSH to the swarm manager',
                    'Pull the stack file from iot-platform-config',
                    'Run docker stack deploy by hand',
                    'Tell the team in Slack'
                ],
                outcome: { value: '~20 min', note: 'No record of who deployed which tag' }
            },
            after: {
                label: 'Proposed · Jenkins',
                points: ['Pick bespoke in manualDeploymentPipeline', 'Jenkins deploys the tag pinned in the stack file'],
                outcome: { value: '~3 min', note: 'Every deploy logged, same as app and web' }
            }
        }
    },
    delta: {
        title: 'Delta',
        use: 'A number that moves: a bar for today and a bar for the change, one or two rows.',
        notes: ['`amount` sets the bar length within its row; `text` is shown beside the bar.'],
        example: {
            type: 'delta',
            rows: [
                {
                    name: 'Time to deploy the bespoke stack',
                    before: { amount: 20, text: '20 min' },
                    after: { amount: 3, text: '3 min' }
                },
                { name: 'Manual steps', before: { amount: 4, text: '4' }, after: { amount: 1, text: '1' } }
            ]
        }
    },
    flow: {
        title: 'Flow',
        use: 'Where the change sits: a chain of two to five steps, the new ones marked.',
        notes: ['`note` says in one line what happens at the new step.'],
        example: {
            type: 'flow',
            steps: [{ label: 'Client' }, { label: 'Gateway' }, { label: 'Limiter', new: true }, { label: 'Handler' }],
            note: 'Over-limit calls stop at the limiter with 429.'
        }
    },
    code: {
        title: 'Code',
        use: 'The change in a few lines, when the code says it faster than words.',
        notes: [
            'Up to six lines of 70 characters. Lines keep their spaces and may be blank.',
            '`change` marks a line `add` or `remove`; leave it out for context.'
        ],
        example: {
            type: 'code',
            file: 'src/server/app.ts',
            lines: [
                { text: 'app.use(auth);' },
                { text: "app.use(rateLimit({ by: 'apiKey' }));", change: 'add' },
                { text: 'app.use(legacyThrottle);', change: 'remove' },
                { text: 'app.use(routes);' }
            ]
        }
    },
    options: {
        title: 'Options',
        use: 'Two or three ways to do it, at most one recommended. Pair it with a `choose` ask.',
        example: {
            type: 'options',
            items: [
                { title: 'Token bucket in Redis', note: 'Shared across instances. Needs Redis.', recommended: true },
                { title: 'Gateway plugin', note: "No code, but it can't read plan limits." },
                { title: 'Do nothing', note: 'On-call keeps handling floods by hand.' }
            ]
        }
    },
    affects: {
        title: 'Affects',
        use: 'What the change touches, or who it helps: one to three named groups of short items.',
        example: {
            type: 'affects',
            groups: [
                { label: 'Repos', items: ['scopious-platform', 'iot-platform-config'] },
                { label: 'Services', items: ['gateway', 'billing'] },
                { label: 'Teams', items: ['Platform', 'Support'] }
            ]
        }
    },
    unknowns: {
        title: 'Unknowns',
        use: 'What nobody can answer yet, and a spike would. It sits beside a `spike` ask.',
        example: {
            type: 'unknowns',
            items: ['How much traffic does each key send today?', 'Can Redis take one more call per request?']
        }
    },
    phases: {
        title: 'Phases',
        use: 'The rough order and size of the work, two to four phases.',
        example: {
            type: 'phases',
            items: [
                { name: 'Spike', size: '2 days' },
                { name: 'Build', size: '1 week' },
                { name: 'Roll out', size: '2 weeks, shadow first' }
            ]
        }
    }
};

/** When to pick each layout and what it holds, as the agent reads it. */
export const layoutGuide: Record<Layout, { pick: string; holds: string }> = {
    brief: {
        pick: 'The default. When the case needs evidence and open questions: most refactors, risky changes, and anything a spike must size first.',
        holds: 'All the blocks, two to four, stacked. Unknowns sit beside the ask.'
    },
    beforeAfter: {
        pick: 'When the change is to how people work: tooling, deploys and process. The two sides make the case on their own.',
        holds: 'The first `beforeAfter` block, then the first other block.'
    },
    scorecard: {
        pick: 'When the question is value against cost: feature requests and new capabilities. The decision panel sits beside the pitch.',
        holds: 'The first one or two blocks, and one `evidence` number.'
    },
    banner: {
        pick: 'For a heads-up or an `fyi` ask, or a one-line summary at the top of a ticket.',
        holds: 'No blocks: the frame on one strip.'
    }
};

/** A whole card, the brief from the mockups, as the reference shows it. */
export const exampleCard: PitchCardInput = {
    kind: 'refactor',
    layout: 'brief',
    title: 'Split the 8,500-line app.css into per-component styles',
    pitch: "Every screen's styles live in one global file. Moving each component's rules next to it makes UI changes safer.",
    where: 'planroom · src/ui',
    blocks: [
        {
            type: 'stats',
            items: [
                { value: '8,506', label: 'lines in one global stylesheet' },
                { value: '56', label: 'components share it' }
            ]
        },
        {
            type: 'beforeAfter',
            before: {
                label: 'The problem today',
                points: ['A class rename in one screen can restyle another, and nothing flags it.']
            },
            after: { label: "What we'd change", points: ['Give each component a colocated *.module.css file.'] }
        },
        { type: 'unknowns', items: ['How many rules are shared across folders?'] }
    ],
    assessment: {
        impact: { level: 'medium', note: 'Faster, safer UI work' },
        effort: { level: 'medium', note: 'About 6 small PRs' },
        risk: { level: 'low', note: 'One folder at a time' },
        reversible: { yes: true, note: 'Each PR reverts on its own' }
    },
    ask: { type: 'spike', text: 'Approve a 1-day spike that moves the review/ folder, to size the rest of the work.' }
};
